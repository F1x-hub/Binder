import { doc, writeBatch, type Firestore } from 'firebase/firestore';
import { cardCacheKey } from '@/lib/catalog';
import { versionKey } from '@/lib/card-version';
import type { Variant } from '@/lib/collection';
import { cacheGet, cachePut, cached } from '@/lib/kv-cache';
import type { TcgdexLanguage } from '@/lib/languages';
import { limiter } from '@/lib/limiter';
import { priceDoc } from '@/lib/price-docs';
import {
  mapLimit,
  priceFromCard,
  refreshTcgdexPrices,
  serverManaged,
  utcDay,
  priceDocId,
  priceKey,
  versionPrice,
  type CardPrice,
  type CardRef,
  type StoredPrice,
} from '@/lib/price-refresh';
import { tcgdexApi } from '@/lib/tcgdex';

// Чистая часть (форма документов, разбор ответа TCGdex) лежит в price-refresh.ts: её же
// использует ежедневная задача scripts/refresh-prices.ts. Здесь — то, что делает браузер.
export { isMarketPrice, mapLimit, priceDocId, priceFromCard, priceKey, utcDay } from '@/lib/price-refresh';
export type { CardPrice, CardRef, StoredPrice } from '@/lib/price-refresh';

/**
 * Правила не пускают запись цен (их пишет только ежедневная задача): после первого отказа
 * браузер больше не пробует писать и не тратит запросы JustTCG клуба (src/lib/jp-prices.ts).
 */
let readOnly = false;

export function pricesReadOnly(): boolean {
  return readOnly;
}

/** Запись в общий кэш — не обязательная часть показа цены. Отказ правил — не ошибка, а режим «только чтение». */
export async function commitPrices(batch: ReturnType<typeof writeBatch>, what: string): Promise<void> {
  if (readOnly) return;
  await batch.commit().catch((error: unknown) => {
    if ((error as { code?: unknown } | null)?.code === 'permission-denied') readOnly = true;
    else console.warn(`[binder] ${what} не сохранены`, error);
  });
}

type LocalPrices = { day: string; cards: Record<string, CardPrice> };

/** Обращений к базам карт за раз на всю страницу: цены нужны сразу во многих сетах. */
const inTurn = limiter(6);

/**
 * Цены карт одного сета. Порядок самый экономный:
 * 1) кэш этого браузера на сегодня — без запросов вообще;
 * 2) общий кэш клуба prices/{setId} в Firestore — одно чтение на сет;
 * 3) у TCGdex только то, что сегодня ещё никто не освежал, и сразу запись в общий кэш
 *    и в историю prices/{setId}/months/{yyyy-mm}, из которой потом строятся графики.
 * Документ, который освежает ежедневная задача (поле server), браузер только читает:
 * у TCGdex спрашиваются лишь карты, которых в нём ещё нет (добавлены после задачи), и без записи.
 * ask ложно — третьего шага нет: карт, о которых общий кэш не знает, нет и в ответе.
 */
async function setPrices(
  db: Firestore,
  lang: TcgdexLanguage,
  setId: string,
  cardIds: string[],
  today: string,
  ask: boolean,
): Promise<Map<string, CardPrice>> {
  const result = new Map<string, CardPrice>();
  const docId = priceDocId(lang, setId);
  const localKey = `prices:${docId}`;
  const local = await cacheGet<LocalPrices>(localKey, Number.POSITIVE_INFINITY);
  if (local?.day === today && cardIds.every((id) => id in local.cards)) {
    for (const id of cardIds) result.set(id, local.cards[id]!);
    return result;
  }

  const sharedRef = doc(db, 'prices', docId);
  const data = await priceDoc(db, docId);
  const shared = (data?.cards ?? {}) as Record<string, StoredPrice>;
  const byServer = serverManaged(data, today);
  const stale: string[] = [];
  for (const id of cardIds) {
    const stored = shared[id];
    if (stored) result.set(id, { u: stored.u, e: stored.e });
    if (byServer ? !stored : stored?.d !== today) stale.push(id);
  }

  if (!ask) for (const id of stale) result.delete(id);
  if (ask && stale.length > 0) {
    const fresh = await inTurn(() => refreshTcgdexPrices(lang, stale, today));
    for (const [id, card] of fresh.details) void cachePut(cardCacheKey(id, lang), card);
    for (const [id, price] of fresh.prices) result.set(id, price);
    if (!byServer && Object.keys(fresh.updates).length > 0) {
      const batch = writeBatch(db);
      batch.set(sharedRef, { cards: fresh.updates }, { merge: true });
      batch.set(doc(db, 'prices', docId, 'months', today.slice(0, 7)), fresh.history, { merge: true });
      await commitPrices(batch, 'цены');
    }
  }

  const cards: Record<string, CardPrice> = { ...(local?.day === today ? local.cards : {}) };
  for (const [id, price] of result) cards[id] = price;
  // Пока задача сегодня не приходила, цены вчерашние: не запоминаем их как сегодняшние
  if (!byServer || data?.server === today) void cachePut<LocalPrices>(localKey, { day: today, cards });
  return result;
}

/** Карта, у которой своя цена: первое издание, Unlimited, узор, штамп или реверс. */
export function needsVersionPrice(card: { version?: string | null; variant?: Variant; catalog: TcgdexLanguage | null }): boolean {
  // У китайского и корейского каталогов цены не из TCGdex, версий у них нет
  if (card.catalog !== 'en' && card.catalog !== 'ja') return false;
  return Boolean(card.version) || card.variant === 'reverse';
}

/** Цена Cardmarket в евро из карточки базы: у издания, узора и реверса — своя. */
export function euroOf(
  detail: Parameters<typeof priceFromCard>[0] & Parameters<typeof versionPrice>[0],
  card: Parameters<typeof needsVersionPrice>[0],
): number | null {
  if (!needsVersionPrice(card)) return priceFromCard(detail).e;
  return versionPrice(detail, { variant: card.variant ?? 'normal', version: card.version ?? null }).e;
}

/**
 * Цены версий по ID документа альбома: прямо из карточки TCGdex, раз в день на карту. В общий кэш
 * клуба они не идут: версии есть у немногих карт, а форма документов prices/… не меняется.
 * Цены версии нет — нет и ключа в ответе.
 */
export async function loadVersionPrices(
  cards: Array<{ docId: string; cardId: string | null; catalog: TcgdexLanguage | null; variant?: Variant; version?: string | null }>,
): Promise<Map<string, CardPrice>> {
  const today = utcDay();
  const entries = await mapLimit(cards, 4, async (card) => {
    if (!card.cardId || !card.catalog) return null;
    const { cardId, catalog } = card;
    const price = await cached(`vprice:${catalog}:${cardId}:${versionKey(card.variant, card.version)}:${today}`, 36 * 60 * 60 * 1000, async () =>
      versionPrice(await inTurn(() => tcgdexApi.card(cardId, catalog)), { variant: card.variant ?? 'normal', version: card.version ?? null }),
    ).catch(() => null);
    return price && (price.u !== null || price.e !== null) ? ([card.docId, price] as const) : null;
  });
  return new Map(entries.filter((entry) => entry !== null));
}

/**
 * Цены для набора карт, по сетам параллельно. Ключи ответа — priceKey(каталог, ID карты).
 * ask: false — только то, что известно в общем кэше клуба, без запросов по карте к TCGdex.
 */
export async function loadPrices(db: Firestore, cards: CardRef[], { ask = true } = {}): Promise<Map<string, CardPrice>> {
  const today = utcDay();
  const bySet = new Map<string, { lang: TcgdexLanguage; setId: string; ids: Set<string> }>();
  for (const { cardId, setId, lang } of cards) {
    const key = `${lang}|${setId}`;
    const group = bySet.get(key) ?? { lang, setId, ids: new Set<string>() };
    group.ids.add(cardId);
    bySet.set(key, group);
  }
  const parts = await Promise.all(
    [...bySet.values()].map(async ({ lang, setId, ids }) => {
      const prices = await setPrices(db, lang, setId, [...ids], today, ask);
      return [...prices].map(([id, price]) => [priceKey(lang, id), price] as const);
    }),
  );
  return new Map(parts.flat());
}
