import { findTwCard } from '@/lib/asia-tw';
import { listedProduct, type ListedProduct } from '@/lib/atlas/listed';
import { japaneseRefs, mergePrice, recordView, setFacts, type CardView } from '@/lib/card-view';
import { UNLIMITED } from '@/lib/card-version';
import { catalog } from '@/lib/catalog';
import { cnCatalog } from '@/lib/cn-catalog';
import { NO_NUMBER, setKey, type OwnedCard } from '@/lib/collection';
import { binderDb } from '@/lib/db';
import { toUsdRate } from '@/lib/fx';
import { loadJapanesePrices, type JapaneseRef } from '@/lib/jp-prices';
import { cacheGet, cachePut } from '@/lib/kv-cache';
import { limiter } from '@/lib/limiter';
import { englishNameOf, findJapaneseCard } from '@/lib/limitless';
import { nameVerdict } from '@/lib/matching';
import { findPrice, groupPrice, inDollars, priceCardOfView, withFound, type FoundPrice, type PriceCard } from '@/lib/price-finder';
import { loadPrices, loadVersionPrices, needsVersionPrice, priceKey, utcDay, type CardPrice, type CardRef } from '@/lib/prices';
import { liveSetName, needsLiveSetName } from '@/lib/set-names-live';
import { Signal } from '@/lib/signal';
import type { SetDetail } from '@/lib/tcgdex';

/**
 * Что приходит о карте альбома из сети, когда она уже на экране: цена, а у карты, которой нет в списке
 * (src/lib/atlas), — имя, сет и скан. Одно хранилище на вкладку: альбом, главная и колоды не спрашивают
 * об одной карте дважды. Копия лежит в IndexedDB, поэтому в следующий раз цены видны сразу, а свежие
 * приходят следом и меняют только то, что изменилось.
 */

export type LateData = {
  price: CardPrice | null;
  /** Когда нашлась эта цена */
  at: number;
  /** Когда о цене спрашивали последний раз; 0 — ответили ещё не все источники, нет поля — не спрашивали */
  asked?: number;
  facts?: Partial<CardView>;
  factsAt?: number;
};

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
/** Столько цена не спрашивается снова: переход со страницы на страницу обходится без запросов. */
const FRESH = 30 * MINUTE;
/** Цены не ответили (нет связи): снова — через две минуты. */
const RETRY = 2 * MINUTE;
/** Источник мог замолчать: прежняя цена остаётся, пока ей меньше месяца. */
const KEEP = 30 * DAY;
/** Карты, о которых два месяца не спрашивали, из сохранённой копии уходят. */
const FORGET = 60 * DAY;
const FACTS_FOR = 7 * DAY;
/** Скана или сета пока нет: новые сеты появляются в базах за несколько дней. */
const PARTIAL_FACTS_FOR = DAY;
const FACTS_AT_ONCE = 4;
/** Цены разных сетов приходят по одной: экран рисуется заново не чаще, чем раз в 120 мс. */
const PUBLISH_EVERY = 120;
const SAVE_AFTER = 1000;
const STORED = 'card-data:v1';

export type CardDataDeps = {
  /** Цены из общего кэша клуба; ask — а карт, которых в нём нет, спросить у базы по одной */
  prices: (cards: CardRef[], ask: boolean) => Promise<ReadonlyMap<string, CardPrice>>;
  /** Цены издания, узора и реверса из карточек базы, по запросу на карту */
  versions: (cards: CardView[]) => Promise<ReadonlyMap<string, CardPrice>>;
  japanese: (refs: JapaneseRef[]) => Promise<ReadonlyMap<string, number>>;
  /** Долларов в евро; null — курса нет */
  rate: () => Promise<number | null>;
  product: (view: CardView) => Promise<ListedProduct | null>;
  /** Рыночная цена по товару из списка: один запрос на сет */
  group: (card: PriceCard) => Promise<FoundPrice | null>;
  find: (card: PriceCard) => Promise<FoundPrice | null>;
  facts: (card: OwnedCard) => Promise<Partial<CardView> | null>;
  load: () => Promise<Record<string, LateData> | undefined>;
  save: (entries: Record<string, LateData>) => Promise<void>;
};

/** Запись альбома или её CardView */
type Recorded = OwnedCard & Pick<CardView, 'addedAs'>;

const keys = new WeakMap<Recorded, string>();

/**
 * От чего зависит цена: карта, печать и версия, а у карты вне базы — и напечатанное имя (по нему она ищется).
 * У записи альбома и у её CardView ключ один: спрашивается цена по второй, а на экран берётся по первой.
 */
function keyOf(card: Recorded): string {
  let key = keys.get(card);
  if (key === undefined) {
    const printed = card.printed ?? card.addedAs;
    key = [card.docId, card.variant ?? '', card.version ?? '', printed?.name ?? '', printed?.englishName ?? ''].join('|');
    keys.set(card, key);
  }
  return key;
}

const samePrice = (a: CardPrice | null, b: CardPrice | null) =>
  a === b || (a !== null && b !== null && a.u === b.u && a.e === b.e && a.from?.kind === b.from?.kind && a.from?.note === b.from?.note);

export function createCardData(deps: CardDataDeps, now: () => number = Date.now) {
  const entries = new Map<string, LateData>();
  /** Цена спрашивается прямо сейчас */
  const asking = new Set<string>();
  const searching = new Set<string>();
  const loadingFacts = new Set<string>();
  const signal = new Signal();
  const inFacts = limiter(FACTS_AT_ONCE);
  let restoring: Promise<void> | null = null;
  let restored = false;
  let publishing: ReturnType<typeof setTimeout> | null = null;
  let saving: ReturnType<typeof setTimeout> | null = null;

  function publish() {
    publishing ??= setTimeout(() => {
      publishing = null;
      signal.changed();
    }, PUBLISH_EVERY);
    saving ??= setTimeout(() => {
      saving = null;
      void save();
    }, SAVE_AFTER);
  }

  /** Поп-ап и вкладка пишут одну запись: из двух сведений о карте остаётся то, что свежее. */
  async function save() {
    const kept = { ...(await deps.load().catch(() => undefined)) };
    for (const [key, entry] of entries) if ((kept[key]?.asked ?? 0) <= (entry.asked ?? 0)) kept[key] = entry;
    const old = now() - FORGET;
    for (const [key, entry] of Object.entries(kept)) if (Math.max(entry.asked ?? 0, entry.at, entry.factsAt ?? 0) < old) delete kept[key];
    await deps.save(kept).catch(() => undefined);
  }

  function settle(key: string, found: CardPrice | null, asked: number) {
    const price = found?.u == null && found?.e == null ? null : found;
    const known = entries.get(key);
    const same = known && samePrice(known.price, price);
    const keep = same || (price === null && known?.price && now() - known.at < KEEP);
    entries.set(key, { ...known, price: keep ? known!.price : price, at: price ? now() : (known?.at ?? 0), asked });
    publish();
  }

  const isDue = (key: string) => {
    if (asking.has(key)) return false;
    const asked = entries.get(key)?.asked ?? 0;
    return now() - asked >= FRESH || utcDay(new Date(asked)) !== utcDay(new Date(now()));
  };

  async function priceSet(views: CardView[], euro: Promise<number | null>) {
    let failed = false;
    const none = () => {
      failed = true;
      return new Map<string, CardPrice>();
    };
    const refOf = (view: CardView): CardRef | null =>
      view.cardId && view.catalog && !view.approximate ? { cardId: view.cardId, setId: view.setId, lang: view.catalog } : null;
    const plain = views.flatMap((view) => (needsVersionPrice(view) ? [] : (refOf(view) ?? [])));
    const shared = plain.length > 0 ? deps.prices(plain, false).catch(none) : null;
    const japanese = japaneseRefs(views);
    const dollars = japanese.length > 0 ? deps.japanese(japanese).catch(() => null) : null;
    const asked = () => now() - (failed ? FRESH - RETRY : 0);
    const wanted = async (view: CardView) => priceCardOfView(view, await deps.product(view).catch(() => null));

    /** Цена карты из каталога: у 1-го издания, узора и реверса — своя. */
    async function catalogPrice(view: CardView, ref: CardRef): Promise<CardPrice | null> {
      const special = needsVersionPrice(view);
      const known = special ? undefined : (await shared)?.get(priceKey(ref.lang, ref.cardId));
      if (known) return known;
      // Общий кэш клуба не знает ни версий, ни карт, добавленных сегодня. Цены всего сета TCGplayer —
      // один запрос, поэтому карточку в базе спрашиваем, только если там пусто
      if (view.lang === 'en' || view.lang === 'ja') {
        const found = await deps.group(await wanted(view)).catch(() => null);
        if (found) return withFound(null, found);
      }
      if (special) {
        const own = (await deps.versions([view]).catch(none)).get(view.docId);
        // Своей цены нет: у реверса и Unlimited видна общая, а у 1-го издания и узоров она была бы чужой
        if (own || (view.version && view.version !== UNLIMITED)) return own ?? null;
      }
      // Базы сейчас не отвечают: спросим через две минуты
      if (failed) return null;
      return (await deps.prices([ref], true).catch(none)).get(priceKey(ref.lang, ref.cardId)) ?? null;
    }

    // Каждая карта ждёт только то, что нужно ей: доллары одной не стоят из-за курса евро или версии другой
    await Promise.all(
      views.map(async (view) => {
        const key = keyOf(view);
        const ref = refOf(view);
        const own = ref && (await catalogPrice(view, ref));
        const price = own?.u == null ? mergePrice(own, (await dollars)?.get(view.docId) ?? null) : own;
        if (price?.u != null) return settle(key, price, asked());
        // Долларов нет: ищем дальше, а пока видна прежняя цена или евро
        searching.add(key);
        if (!entries.get(key)?.price) settle(key, price?.e == null ? null : inDollars(price, await euro), 0);
        const card = await wanted(view);
        const found = (await deps.group(card).catch(() => null)) ?? (await deps.find(card).catch(() => null));
        const rate = price?.e == null ? null : await euro;
        searching.delete(key);
        settle(key, withFound(price, found, view.approximate, rate), asked());
      }),
    );
  }

  return {
    subscribe: signal.subscribe,
    version: signal.now,
    /** Сохранённая копия прочитана: дальше всё известное есть сразу */
    ready: () => restored,

    restore(): Promise<void> {
      restoring ??= deps
        .load()
        .catch(() => undefined)
        .then((saved) => {
          for (const [key, entry] of Object.entries(saved ?? {})) if (!entries.has(key)) entries.set(key, entry);
          restored = true;
          signal.changed();
        });
      return restoring;
    },

    get: (card: OwnedCard): LateData | undefined => entries.get(keyOf(card)),
    /** Цены ещё не спрашивали или ответили не все источники: «не нашлось» говорить рано */
    isSearching: (card: OwnedCard): boolean => searching.has(keyOf(card)) || !entries.get(keyOf(card))?.asked,

    /** Спросить цены карт, о которых давно не спрашивали. */
    async refresh(views: readonly CardView[]): Promise<void> {
      const due = new Map<string, CardView>();
      for (const view of views) if (isDue(keyOf(view))) due.set(keyOf(view), view);
      if (due.size === 0) return;
      for (const key of due.keys()) asking.add(key);
      const euro = deps.rate().catch(() => null);
      const sets = Map.groupBy(due.values(), setKey);
      await Promise.all(
        [...sets.values()].map((group) =>
          priceSet(group, euro).finally(() => {
            for (const view of group) asking.delete(keyOf(view));
          }),
        ),
      );
    },

    /** Узнать в сети то, чего нет в списке: для карт, которых в нём не нашлось. */
    async loadFacts(cards: readonly OwnedCard[]): Promise<void> {
      await Promise.all(
        cards.map(async (card) => {
          const key = keyOf(card);
          const known = entries.get(key);
          const age = known?.facts?.image && known.facts.setEnglish !== null ? FACTS_FOR : PARTIAL_FACTS_FOR;
          if (loadingFacts.has(key) || (known?.factsAt && now() - known.factsAt < age)) return;
          loadingFacts.add(key);
          const facts = await inFacts(() => deps.facts(card)).catch(() => null);
          loadingFacts.delete(key);
          if (!facts) return;
          entries.set(key, { price: null, at: 0, ...entries.get(key), facts, factsAt: now() });
          publish();
        }),
      );
    },
  };
}

/* ---------- Карта, которой нет в списке ---------- */

/**
 * Скан Limitless для японской карты вне TCGdex показывается, только если под этим кодом сета
 * и номером в Limitless лежит карта с тем же именем. Карту могли добавить как есть с неверно
 * прочитанным кодом сета, и тогда по коду и номеру нашёлся бы скан чужой карты.
 */
async function verifiedLimitless({ printed, lang }: OwnedCard): Promise<CardView['limitless']> {
  if (!printed || lang !== 'ja' || !printed.setCode || printed.number === NO_NUMBER) return null;
  const found = await findJapaneseCard(printed.setCode, printed.number);
  if (!found) return null;
  const verdict = nameVerdict(
    { name: printed.name, englishName: printed.englishName, language: 'ja' },
    { name: found.name, lang: 'ja', englishName: found.englishName },
  );
  return verdict !== null && verdict >= 0.8 ? { region: 'jp', set: found.set, number: found.number } : null;
}

/** Скан тайваньской карты с официального сайта Pokémon Asia. Имя сверяется (findTwCard). */
async function taiwaneseScan(view: CardView): Promise<string | undefined> {
  const setCode = view.printed ? view.printed.setCode : view.setId;
  if (view.image || view.lang !== 'zh-tw' || !view.localId || !setCode) return view.image;
  return (await findTwCard({ name: view.name, number: view.localId, setCode }))?.image;
}

/** Английское имя: у японских и корейских карт — из перевода Limitless, у карт для КНР — из PikaQian. */
async function englishName(view: CardView): Promise<string | null> {
  if (view.englishName || !view.cardId || !view.localId) return view.englishName;
  if (view.catalog === 'zh-cn') return cnCatalog.englishName(view.cardId);
  return view.catalog === 'ja' || view.catalog === 'ko' ? englishNameOf(view.setId, view.localId) : null;
}

const sets = new Map<string, Promise<SetDetail>>();

/** Сет каталога, один запрос на все его карты. */
function setOf(card: OwnedCard): Promise<SetDetail> {
  const key = setKey(card);
  let task = sets.get(key);
  if (!task) {
    task = catalog.set(card.setId, card.catalog!);
    sets.set(key, task);
    task.catch(() => sets.delete(key));
  }
  return task;
}

async function networkFacts(card: OwnedCard): Promise<Partial<CardView>> {
  const facts = card.catalog && card.cardId ? setFacts(card, await setOf(card)) : { limitless: await verifiedLimitless(card).catch(() => null) };
  const view = { ...recordView(card), ...facts };
  const [english, image, setEnglish] = await Promise.all([
    englishName(view).catch(() => null),
    taiwaneseScan(view).catch(() => undefined),
    needsLiveSetName(view) ? liveSetName(view).catch(() => null) : null,
  ]);
  return { ...facts, englishName: english, ...(image ? { image } : {}), setEnglish };
}

export const cardData = createCardData({
  prices: (cards, ask) => loadPrices(binderDb(), cards, { ask }),
  versions: loadVersionPrices,
  japanese: (refs) => loadJapanesePrices(binderDb(), refs),
  rate: () => toUsdRate('EUR'),
  product: listedProduct,
  group: groupPrice,
  find: findPrice,
  facts: networkFacts,
  load: () => cacheGet<Record<string, LateData>>(STORED, Number.POSITIVE_INFINITY),
  save: (entries) => cachePut(STORED, entries),
});
