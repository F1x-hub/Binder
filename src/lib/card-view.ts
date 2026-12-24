import { NO_NUMBER, setKey, type OwnedCard, type PrintedCard } from '@/lib/collection';
import { catalogFor } from '@/lib/languages';
import { findJapaneseCard, tcgdexJaLimitless, type LimitlessRef } from '@/lib/limitless';
import type { CardPrice, JapaneseRef } from '@/lib/price-refresh';
import type { SetDetail } from '@/lib/tcgdex';

/** Карта альбома вместе с тем, что о ней знает список карт, её ценой и обложкой из фото. */
export type CardView = OwnedCard & {
  name: string;
  /** Английское имя, если карта не на английском */
  englishName: string | null;
  localId: string;
  image?: string;
  /** Другие адреса скана: если первый не загрузится */
  pictures?: string[];
  /** Обложка из фото этого браузера: показывается, если у карты нет скана в базе */
  thumb: string | null;
  /** Имя сета в каталоге, на его языке; показывать — через setNames (src/lib/set-names.ts) */
  setName: string;
  /** Английское имя сета, если в таблице имён его ещё нет */
  setEnglish?: string | null;
  printedTotal: number | null;
  /** Что напечатано после дроби, если это не число сета: «30th-P» */
  total?: string | null;
  releaseDate: string | null;
  price: CardPrice | null;
  /** Цены нет, но ответили ещё не все источники */
  pricing?: boolean;
  /** Не та же карта, а похожая из английской базы: язык карты не определён */
  approximate: boolean;
  /** Где взять скан в Limitless TCG, если в других местах его нет */
  limitless: LimitlessRef | null;
  /** ID карты в списке карт расширения (src/lib/atlas): о ней всё известно без сети */
  listed?: string;
  /** Группа альбома карты, которой нет в каталоге, но есть в списке: «ja:tp24175» */
  group?: string;
  /** Карта теперь в каталоге (printed пуст), а в альбом добавлена как напечатана: вот так */
  addedAs?: PrintedCard;
};

const numeric = (total: string | null | undefined) => (total && /^\d+$/.test(total) ? Number(total) : null);

/** Что о карте говорит сама запись альбома: этим карта показывается, если её нет ни в списке, ни в базе. */
export function recordView(card: OwnedCard): CardView {
  const { printed, cardId } = card;
  const common = { ...card, thumb: null, releaseDate: null, price: null, limitless: null };
  if (printed || !cardId) {
    return {
      ...common,
      name: printed?.name ?? card.docId,
      englishName: printed?.englishName && printed.englishName !== printed.name ? printed.englishName : null,
      // Номер не прочитан при скане (NO_NUMBER): номера нет, а не «?»
      localId: printed && printed.number !== NO_NUMBER ? printed.number : '',
      setName: printed?.setCode ?? 'Без сета',
      printedTotal: numeric(printed?.total),
      total: printed?.total ?? null,
      approximate: false,
    };
  }
  return {
    ...common,
    name: cardId,
    englishName: null,
    localId: cardId.startsWith(`${card.setId}-`) ? cardId.slice(card.setId.length + 1) : '',
    setName: card.setId,
    printedTotal: null,
    approximate: !catalogFor(card.lang).exact,
  };
}

/** Что о карте каталога говорит её сет: для карт новых сетов, которых ещё нет в списке. */
export function setFacts(card: OwnedCard, set: SetDetail): Partial<CardView> {
  const brief = set.cards.find((item) => item.id === card.cardId);
  const localId = brief?.localId ?? '';
  // Код Limitless — по таблице: у промо и части сетов BW/XY он не равен ID сета TCGdex
  const code = !localId ? null : card.catalog === 'ja' ? tcgdexJaLimitless(card.setId, set.name) : card.catalog === 'en' ? set.abbreviation?.official : null;
  return {
    ...(brief ? { name: brief.name, localId } : {}),
    ...(brief?.image ? { image: brief.image } : {}),
    setName: set.name,
    printedTotal: set.cardCount.official,
    releaseDate: set.releaseDate ?? null,
    limitless: code ? { region: card.catalog === 'ja' ? 'jp' : 'en', set: code, number: localId } : null,
  };
}

/**
 * Японские карты, которым нужна цена в долларах из JustTCG: карты японского каталога TCGdex
 * (код сета и номер точные) и карты вне базы с кодом сета и английским именем (их имя сверяется:
 * код сета мог быть прочитан неверно).
 */
export function japaneseRefs(views: readonly CardView[]): JapaneseRef[] {
  return views.flatMap((view): JapaneseRef[] => {
    const printing = view.variant ?? 'normal';
    const version = view.version ? { version: view.version } : {};
    // Корейская карта из японского каталога — похожая: японская цена была бы чужой
    if (view.catalog === 'ja' && view.localId && !view.approximate) {
      return [
        {
          key: view.docId,
          setCode: view.setId,
          number: view.localId,
          total: view.printedTotal ? String(view.printedTotal) : null,
          englishName: view.englishName,
          ...(view.englishName
            ? {}
            : { resolveEnglishName: () => findJapaneseCard(view.setId, view.localId).then((card) => card?.englishName ?? null) }),
          printing,
          ...version,
          verifyName: false,
        },
      ];
    }
    const { printed } = view;
    if (printed && view.lang === 'ja' && printed.setCode && printed.englishName && printed.number !== NO_NUMBER) {
      const { setCode, number, total, englishName } = printed;
      return [{ key: view.docId, setCode, number, total, englishName, printing, ...version, verifyName: true }];
    }
    return [];
  });
}

/** Цена TCGdex и доллары JustTCG вместе: доллары JustTCG там, где TCGdex знает только евро. */
export function mergePrice(tcgdex: CardPrice | null, dollars: number | null): CardPrice | null {
  if (!tcgdex && dollars === null) return null;
  return { u: tcgdex?.u ?? dollars, e: tcgdex?.e ?? null };
}

const cents = (value: number) => Math.round(value * 100) / 100;

/**
 * Итоги альбома: копии, сеты и стоимость в долларах. euro — по картам, у которых есть только цена
 * Cardmarket, а курса нет: обычно 0, евро пересчитаны в доллары (inDollars).
 */
export function collectionTotals(cards: ReadonlyArray<Pick<CardView, 'catalog' | 'setId' | 'lang' | 'group' | 'count' | 'price'>>) {
  let copies = 0;
  let value = 0;
  let euro = 0;
  for (const card of cards) {
    copies += card.count;
    if (card.price?.u != null) value += card.price.u * card.count;
    else if (card.price?.e != null) euro += card.price.e * card.count;
  }
  return { copies, sets: new Set(cards.map(setKey)).size, value: cents(value), euro: cents(euro) };
}

/** Новые сверху; у только что добавленных время ещё не пришло с сервера — они самые новые. */
export function newestFirst<T extends Pick<OwnedCard, 'addedAt'>>(cards: readonly T[]): T[] {
  const time = (card: T) => card.addedAt?.toMillis() ?? Number.MAX_SAFE_INTEGER;
  return [...cards].sort((a, b) => time(b) - time(a));
}
