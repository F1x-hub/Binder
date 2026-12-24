import { energy, type CardFacts } from '@/lib/card-facts';
import type { CardView } from '@/lib/card-view';
import { CONDITIONS, setKey, type Condition, type Variant } from '@/lib/collection';
import { pluralWord, rarityLabel, type WordForms } from '@/lib/format';
import { CARD_LANGUAGES, CATALOG_LANGUAGES, LANGUAGE_LABELS, type CardLanguage } from '@/lib/languages';
import { normalizeNumber } from '@/lib/matching';
import type { CardPrice } from '@/lib/prices';
import { setNames, setSearchNames, type SetNames } from '@/lib/set-names';
import { isCyrillic, isHeardIn } from '@/lib/sounds';

/**
 * Фильтры, сортировка и раскладка альбома по карманам биндера. Без интерфейса и без сети:
 * на входе карты альбома (CardView) и то, что о них известно из карточек базы (CardFacet).
 */

/** Поля карты альбома, которые нужны фильтрам. CardView подходит целиком. */
export type AlbumCard = Pick<
  CardView,
  | 'docId' | 'cardId' | 'catalog' | 'setId' | 'lang' | 'count' | 'variant' | 'version' | 'condition' | 'printed' | 'addedAt'
  | 'name' | 'englishName' | 'localId' | 'setName' | 'setEnglish' | 'printedTotal' | 'releaseDate' | 'price' | 'listed' | 'group'
>;

/**
 * Тип и редкость карты. Их нет в сете TCGdex, только в полной карточке, поэтому они
 * подгружаются отдельно (src/lib/useCardFacets.ts). types — ключи энергий («fire»),
 * у тренеров и энергий вместо типа — «trainer» и «energy».
 */
export type CardFacet = { types: string[]; rarity: string | null };

export const TRAINER_TYPE = 'trainer';
export const ENERGY_TYPE = 'energy';

export function facetFromFacts(facts: Pick<CardFacts, 'category' | 'types' | 'rarity'>): CardFacet {
  const types =
    facts.category === 'trainer' ? [TRAINER_TYPE] : facts.category === 'energy' ? [ENERGY_TYPE] : facts.types.map((type) => type.type);
  const rarity = rarityLabel(facts.rarity ?? undefined);
  return { types: [...new Set(types)], rarity: rarity && rarity.toLowerCase() !== 'none' ? rarity : null };
}

export type PriceFilter = 'any' | 'priced' | 'unpriced';

export type LibraryFilters = {
  /** Поиск по имени: английскому, напечатанному, а цифрами — по номеру */
  query: string;
  /** setKey группы альбома */
  set: string | null;
  lang: CardLanguage | null;
  /** Ключ энергии или TRAINER_TYPE / ENERGY_TYPE */
  type: string | null;
  rarity: string | null;
  /** Печать: обычная, голо, реверс. Карта без поля — обычная */
  finish: Variant | null;
  /** Карта без поля — Near Mint */
  condition: Condition | null;
  price: PriceFilter;
};

export const NO_FILTERS: LibraryFilters = {
  query: '',
  set: null,
  lang: null,
  type: null,
  rarity: null,
  finish: null,
  condition: null,
  price: 'any',
};

export type LibrarySort = 'number' | 'price-desc' | 'price-asc' | 'added-desc' | 'added-asc';

export const SORT_LABELS: Record<LibrarySort, string> = {
  number: 'По номеру',
  'price-desc': 'Сначала дорогие',
  'price-asc': 'Сначала дешёвые',
  'added-desc': 'Сначала новые',
  'added-asc': 'Сначала старые',
};

/** Сколько фильтров включено; ignoreSet — не считать сет (для разворота сета с пустыми карманами). */
export function activeFilterCount(filters: LibraryFilters, { ignoreSet = false } = {}): number {
  return [
    filters.query.trim() !== '',
    !ignoreSet && filters.set !== null,
    filters.lang !== null,
    filters.type !== null,
    filters.rarity !== null,
    filters.finish !== null,
    filters.condition !== null,
    filters.price !== 'any',
  ].filter(Boolean).length;
}

/** Строка для поиска: без регистра, диакритики («Pokémon» = «pokemon») и полуширинной каны. */
export function searchKey(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const NUMBER_TERM = /^#?(\w{1,8})(?:\/\w{1,8})?$/;
/** Слово из одних цифр («151», «#25», «3/21») — это номер карты, а не имя сета. */
const DIGITS_TERM = /^#?\d+(?:\/\d+)?$/;

/** Слова запроса: без регистра и диакритики. */
export function queryTerms(query: string): string[] {
  return searchKey(query).split(' ').filter(Boolean);
}

/** То, что у карты считается один раз, а нужно в каждом сравнении: поиск идёт на каждую букву, сортировка сравнивает карты тысячами. */
function once<T>(make: (card: AlbumCard) => T): (card: AlbumCard) => T {
  const known = new WeakMap<AlbumCard, T>();
  return (card) => {
    let value = known.get(card);
    if (value === undefined) known.set(card, (value = make(card)));
    return value;
  };
}

/** Имена карты для поиска: показанное, английское и напечатанное. */
export const cardNames = once((card) =>
  [...new Set([card.name, card.englishName, card.printed?.name, card.printed?.englishName])]
    .filter((name): name is string => Boolean(name))
    .map(searchKey),
);

const setWords = once((card) => setSearchNames(card).map(searchKey).join(' | '));

/**
 * Каждое слово запроса должно найтись в одном из имён карты (русское — на слух: «пикачу») или в сете (английское имя,
 * оригинальное или код: «Mirage Forest», «まぼろしの森», «SV2a», «MBG»). Слово с цифрами («125», «#125», «125/197») ещё и
 * сверяется с номером карты; слово из одних цифр в сете не ищется, иначе «151» нашло бы
 * весь сет «151», а не карту № 151.
 */
export function matchesQuery(card: AlbumCard, query: string): boolean {
  const terms = queryTerms(query);
  if (terms.length === 0) return true;
  const names = cardNames(card);
  const number = card.localId ? normalizeNumber(card.localId) : null;
  return terms.every((term) => {
    if (names.some((name) => name.includes(term) || (isCyrillic(term) && isHeardIn(term, name)))) return true;
    const numeric = /\d/.test(term) ? NUMBER_TERM.exec(term) : null;
    if (numeric && number && normalizeNumber(numeric[1]!) === number) return true;
    return !DIGITS_TERM.test(term) && setWords(card).includes(term);
  });
}

export function hasPrice(price: CardPrice | null | undefined): boolean {
  return price?.u != null || price?.e != null;
}

export function matchesFilters(card: AlbumCard, facet: CardFacet | undefined, filters: LibraryFilters): boolean {
  if (filters.set !== null && setKey(card) !== filters.set) return false;
  if (filters.lang !== null && card.lang !== filters.lang) return false;
  if (filters.finish !== null && (card.variant ?? 'normal') !== filters.finish) return false;
  if (filters.condition !== null && (card.condition ?? 'NM') !== filters.condition) return false;
  if (filters.price === 'priced' && !hasPrice(card.price)) return false;
  if (filters.price === 'unpriced' && hasPrice(card.price)) return false;
  // Пока тип и редкость не известны, карта под эти фильтры не подходит
  if (filters.type !== null && !facet?.types.includes(filters.type)) return false;
  if (filters.rarity !== null && facet?.rarity !== filters.rarity) return false;
  return matchesQuery(card, filters.query);
}

export function filterCards<T extends AlbumCard>(
  cards: readonly T[],
  facets: ReadonlyMap<string, CardFacet>,
  filters: LibraryFilters,
): readonly T[] {
  // Без фильтров — тот же массив: он уже отсортирован для пунктов фильтра и прогресса сетов
  if (activeFilterCount(filters) === 0) return cards;
  return cards.filter((card) => matchesFilters(card, facets.get(card.docId), filters));
}

const collator = new Intl.Collator('en', { numeric: true });
const byText = (a: string, b: string) => (a === b ? 0 : collator.compare(a, b));

const LANGUAGE_ORDER = new Map(CARD_LANGUAGES.map((lang, index) => [lang, index]));

/** Место карты в биндере: сет, номер в нём и язык. */
const position = once((card) => {
  const text = normalizeNumber(card.localId);
  return { date: card.releaseDate ?? '', key: setKey(card), text, number: Number(text), lang: LANGUAGE_ORDER.get(card.lang) ?? 0 };
});

/**
 * Порядок биндера: сеты от новых к старым (карты вне базы, без даты выхода, — в конце), внутри — номер (числа
 * по значению, «9» раньше «10», остальное, «TG05», «SWSH050», по тексту) и язык (английская копия раньше французской).
 */
export function albumOrder(a: AlbumCard, b: AlbumCard): number {
  const left = position(a);
  const right = position(b);
  if (left.date !== right.date) return left.date > right.date ? -1 : 1;
  const sets = left.key === right.key ? 0 : byText(a.setName, b.setName) || byText(left.key, right.key);
  if (sets !== 0) return sets;
  const numbers = left.number - right.number;
  return (Number.isNaN(numbers) ? byText(left.text, right.text) : numbers) || left.lang - right.lang || byText(a.docId, b.docId);
}

const sortedLists = new WeakMap<readonly AlbumCard[], readonly AlbumCard[]>();

/** Карты в порядке биндера. Один и тот же список сортируется один раз, сколько бы мест его ни спросило. */
function inOrder<T extends AlbumCard>(cards: readonly T[]): readonly T[] {
  let sorted = sortedLists.get(cards);
  if (!sorted) sortedLists.set(cards, (sorted = [...cards].sort(albumOrder)));
  return sorted as readonly T[];
}

/**
 * Цена для сортировки. Евро остаются, только если нет курса (обычно они пересчитаны в доллары):
 * сначала карты с ценой TCGplayer, потом с ценой только Cardmarket, карты без цены — всегда в конце.
 */
function priceRank(price: CardPrice | null): { tier: number; value: number } {
  if (price?.u != null) return { tier: 0, value: price.u };
  if (price?.e != null) return { tier: 1, value: price.e };
  return { tier: 2, value: 0 };
}

/** Время добавления; только что добавленные ещё без времени с сервера — они самые новые. */
function addedTime(card: AlbumCard): number {
  return card.addedAt?.toMillis() ?? Number.MAX_SAFE_INTEGER;
}

/** Карты в выбранном порядке; с одинаковой ценой или временем — в порядке биндера. */
export function sortCards<T extends AlbumCard>(cards: readonly T[], sort: LibrarySort): readonly T[] {
  const sorted = inOrder(cards);
  switch (sort) {
    case 'number':
      return sorted;
    case 'price-desc':
    case 'price-asc': {
      const sign = sort === 'price-desc' ? -1 : 1;
      return [...sorted].sort((a, b) => {
        const left = priceRank(a.price);
        const right = priceRank(b.price);
        return left.tier - right.tier || sign * (left.value - right.value);
      });
    }
    case 'added-desc':
      return [...sorted].sort((a, b) => addedTime(b) - addedTime(a));
    case 'added-asc':
      return [...sorted].sort((a, b) => addedTime(a) - addedTime(b));
  }
}

export type SetGroup<T extends AlbumCard> = {
  key: string;
  /** Имя сета: английское главным, оригинальное вторым */
  set: SetNames;
  /** Пояснение к группе карт, о которых известно только напечатанное */
  note: string | null;
  printedTotal: number | null;
  cards: T[];
};

/** «JP», «CN»: каталог карты, если он не английский; у карты вне базы — её язык. */
export function editionLabel(card: Pick<AlbumCard, 'catalog' | 'lang'>): string | null {
  const lang = card.catalog ?? card.lang;
  return lang === 'en' || lang === 'other' ? null : LANGUAGE_LABELS[lang].short;
}

/** Карты нет ни в каталоге, ни в списке карт расширения: известно только то, что на ней напечатано. */
export const isUnknown = (card: Pick<AlbumCard, 'catalog' | 'listed'>) => card.catalog === null && !card.listed;

/** Группы по сетам в порядке первого появления карт: на входе уже отсортированные карты. */
export function groupBySet<T extends AlbumCard>(cards: readonly T[]): SetGroup<T>[] {
  const groups = new Map<string, SetGroup<T>>();
  for (const card of cards) {
    const key = setKey(card);
    const group = groups.get(key) ?? {
      key,
      set: setNames(card),
      note: isUnknown(card) ? `${LANGUAGE_LABELS[card.lang].card.toLowerCase()}, нет ни в одной базе` : null,
      printedTotal: card.printedTotal,
      cards: [],
    };
    group.cards.push(card);
    groups.set(key, group);
  }
  return [...groups.values()];
}

type Numbered = Pick<AlbumCard, 'localId'>;

/** Сколько разных карт сета есть: номера от 1 до официального числа карт, без секретных. */
export function ownedInSet(cards: readonly Numbered[], total: number): number {
  const numbers = new Set<number>();
  for (const card of cards) {
    const number = Number(normalizeNumber(card.localId));
    if (Number.isInteger(number) && number >= 1 && number <= total) numbers.add(number);
  }
  return numbers.size;
}

/**
 * Сколько разных секретных карт сета есть: номер больше официального числа карт (149/128)
 * или не число («TG05»). В «N из M» они не входят — их показывают отдельно, «+N секретных».
 */
export function secretInSet(cards: readonly Numbered[], total: number): number {
  const ids = new Set<string>();
  for (const card of cards) {
    if (!card.localId) continue;
    const number = Number(normalizeNumber(card.localId));
    if (!(Number.isInteger(number) && number >= 1 && number <= total)) ids.add(card.localId.toUpperCase());
  }
  return ids.size;
}

/** Сколько разных карт сета есть в альбоме: owned — из total, secret — сверх него. */
export type SetCount = { owned: number; total: number; secret: number };

const OF_CARDS: WordForms = ['карты', 'карт', 'карт'];
const SECRET_FORMS: WordForms = ['секретная', 'секретных', 'секретных'];

/** «0 из 128 карт · +2 секретных»: подпись сета на его странице, в развороте и сетке. */
export function setCountText({ owned, total, secret }: SetCount): string {
  return `${owned} из ${total} ${pluralWord(total, OF_CARDS)}` + (secret > 0 ? ` · +${secret} ${pluralWord(secret, SECRET_FORMS)}` : '');
}

/** Она же по картам альбома, у чьего сета число карт известно. */
export function setCountLabel(cards: readonly Numbered[], total: number): string {
  return setCountText({ owned: ownedInSet(cards, total), total, secret: secretInSet(cards, total) });
}

export type SetProgress = {
  key: string;
  set: SetNames;
  /** «JP» у неанглийского каталога: английские имена у изданий одного сета одинаковые */
  edition: string | null;
  owned: number;
  secret: number;
  total: number;
};

/** Прогресс сетов для боковой панели: только сеты, у которых известно число карт. */
export function setProgress(cards: readonly AlbumCard[]): SetProgress[] {
  return groupBySet(sortCards(cards, 'number')).flatMap((group) =>
    group.printedTotal
      ? [
          {
            key: group.key,
            set: group.set,
            edition: editionLabel(group.cards[0]!),
            owned: ownedInSet(group.cards, group.printedTotal),
            secret: secretInSet(group.cards, group.printedTotal),
            total: group.printedTotal,
          },
        ]
      : [],
  );
}

/** Самые дорогие карты: доллары TCGplayer, потом евро Cardmarket. */
export function mostValuable<T extends AlbumCard>(cards: readonly T[], limit: number): T[] {
  return sortCards(
    cards.filter((card) => hasPrice(card.price)),
    'price-desc',
  ).slice(0, limit);
}

/* ---------- Варианты для выпадающих списков ---------- */

/** hint — второе имя (оригинальное имя сета), в подсказке пункта. */
export type FilterOption<T extends string> = { value: T; label: string; hint?: string };

/** Язык во множественном числе, как пункт фильтра. */
export const LANGUAGE_FILTER_LABELS: Record<CardLanguage, string> = {
  en: 'Английские',
  fr: 'Французские',
  de: 'Немецкие',
  it: 'Итальянские',
  es: 'Испанские',
  pt: 'Португальские',
  ru: 'Русские',
  ja: 'Японские',
  'zh-tw': 'Китайские, традиционные',
  'zh-cn': 'Китайские, упрощённые',
  ko: 'Корейские',
  id: 'Индонезийские',
  th: 'Тайские',
  other: 'Язык не определён',
};

/** Языки списков карт — пункты выпадающего списка. */
export const LIST_LANGUAGES = CATALOG_LANGUAGES.map((value) => ({ value, label: LANGUAGE_FILTER_LABELS[value] }));

export const FINISH_LABELS: Record<Variant, string> = { normal: 'Обычные', holo: 'Голо', reverse: 'Реверс' };

const TYPE_ORDER = [
  'grass',
  'fire',
  'water',
  'lightning',
  'psychic',
  'fighting',
  'darkness',
  'metal',
  'fairy',
  'dragon',
  'colorless',
  TRAINER_TYPE,
  ENERGY_TYPE,
];

export function typeLabel(type: string): string {
  if (type === TRAINER_TYPE) return 'Тренер';
  if (type === ENERGY_TYPE) return 'Энергия';
  return energy(type).label;
}

/** Редкости от простых к редким; незнакомые — после, по алфавиту. */
const RARITY_ORDER = [
  'common',
  'uncommon',
  'rare',
  'rare holo',
  'holo rare',
  'trainer rare',
  'prism rare',
  'amazing rare',
  'radiant rare',
  'rare shining',
  'pikachu rare',
  'classic collection',
  'double rare',
  'triple rare',
  'ace spec rare',
  'rgb rare',
  'illustration rare',
  'art rare',
  'character rare',
  'shiny rare',
  'ultra rare',
  'super rare',
  'character super rare',
  'special illustration rare',
  'special art rare',
  'shiny ultra rare',
  'shiny super rare',
  'hyper rare',
  'black white rare',
  'mega attack rare',
  'futuristic rare',
  'mega ultra rare',
  'mega hyper rare',
  'promo',
];

function ordered(values: Iterable<string>, order: readonly string[]): string[] {
  const rank = (value: string) => {
    const index = order.indexOf(value.toLowerCase());
    return index === -1 ? order.length : index;
  };
  return [...new Set(values)].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

export type FilterChoices = {
  sets: FilterOption<string>[];
  langs: FilterOption<CardLanguage>[];
  types: FilterOption<string>[];
  rarities: FilterOption<string>[];
  finishes: FilterOption<Variant>[];
  conditions: FilterOption<Condition>[];
  /** Сколько карт с ценой и без: если всё по одну сторону, фильтр цены не нужен */
  priced: number;
  unpriced: number;
};

/** Что вообще есть в альбоме: из этого строятся пункты фильтров. */
export function filterChoices(cards: readonly AlbumCard[], facets: ReadonlyMap<string, CardFacet>): FilterChoices {
  const sets = groupBySet(sortCards(cards, 'number')).map((group) => {
    const card = group.cards[0]!;
    const edition = editionLabel(card);
    const suffix = isUnknown(card) ? ' (вне базы)' : edition ? ` · ${edition}` : '';
    return {
      value: group.key,
      label: `${group.set.primary}${suffix}`,
      ...(group.set.secondary ? { hint: group.set.secondary } : {}),
    };
  });
  const langs = CARD_LANGUAGES.filter((lang) => cards.some((card) => card.lang === lang)).map((lang) => ({
    value: lang,
    label: LANGUAGE_FILTER_LABELS[lang],
  }));
  const known = cards.map((card) => facets.get(card.docId)).filter((facet): facet is CardFacet => Boolean(facet));
  const types = ordered(
    known.flatMap((facet) => facet.types),
    TYPE_ORDER,
  ).map((type) => ({ value: type, label: typeLabel(type) }));
  const rarities = ordered(
    known.flatMap((facet) => (facet.rarity ? [facet.rarity] : [])),
    RARITY_ORDER,
  ).map((rarity) => ({ value: rarity, label: rarity }));
  const finishes = (['normal', 'holo', 'reverse'] as const)
    .filter((finish) => cards.some((card) => (card.variant ?? 'normal') === finish))
    .map((finish) => ({ value: finish, label: FINISH_LABELS[finish] }));
  const conditions = CONDITIONS.filter((condition) => cards.some((card) => (card.condition ?? 'NM') === condition)).map(
    (condition) => ({ value: condition, label: condition }),
  );
  const priced = cards.filter((card) => hasPrice(card.price)).length;
  return { sets, langs, types, rarities, finishes, conditions, priced, unpriced: cards.length - priced };
}

/* ---------- Карманы биндера ---------- */

/** Страница биндера — девять карманов, 3 × 3; разворот — две страницы. */
export const POCKETS_PER_PAGE = 9;
export const PAGES_PER_SPREAD = 2;

export type Pocket<T> =
  | { kind: 'card'; key: string; card: T }
  /** Карта сета, которой нет в альбоме: её скан без цвета, а нет скана — пустой карман с номером */
  | { kind: 'missing'; key: string; card: T }
  /** Пустой карман в конце последней страницы */
  | { kind: 'blank'; key: string };

export function cardPockets<T extends Pick<AlbumCard, 'docId'>>(cards: readonly T[]): Pocket<T>[] {
  return cards.map((card) => ({ kind: 'card', key: card.docId, card }));
}

/**
 * Разворот сета как в настоящем биндере: все карты сета (checklist, src/lib/set-cards.ts) по порядку, у недостающих —
 * пустой карман. Копии одной карты (английская и французская, 1-е издание и Unlimited) лежат рядом. Карты альбома,
 * которых в списке сета нет, — в конце.
 */
export function checklistPockets<T extends AlbumCard>(cards: readonly T[], checklist: readonly T[]): Pocket<T>[] {
  const owned = Map.groupBy(inOrder(cards), (card) => card.listed);
  const pockets = checklist.flatMap((card): Pocket<T>[] => {
    const copies = owned.get(card.listed);
    owned.delete(card.listed);
    return copies ? cardPockets(copies) : [{ kind: 'missing', key: `missing:${card.listed}`, card }];
  });
  return [...pockets, ...cardPockets([...owned.values()].flat())];
}

export function pageCount(pockets: number): number {
  return Math.max(1, Math.ceil(pockets / POCKETS_PER_PAGE));
}

export function spreadCount(pockets: number): number {
  return Math.ceil(pageCount(pockets) / PAGES_PER_SPREAD);
}

export type Spread<T> = {
  pages: Pocket<T>[][];
  /** Номера страниц разворота, с единицы; у последнего разворота страница может быть одна */
  first: number;
  last: number;
  totalPages: number;
};

/** Разворот номер index (с нуля): две страницы по девять карманов, недостающие — пустые. */
export function spreadAt<T>(pockets: readonly Pocket<T>[], index: number): Spread<T> {
  const totalPages = pageCount(pockets.length);
  const spread = Math.min(Math.max(0, index), spreadCount(pockets.length) - 1);
  const pages = Array.from({ length: PAGES_PER_SPREAD }, (_, side) => {
    const page = spread * PAGES_PER_SPREAD + side;
    const start = page * POCKETS_PER_PAGE;
    const filled = pockets.slice(start, start + POCKETS_PER_PAGE);
    const blanks = Array.from(
      { length: POCKETS_PER_PAGE - filled.length },
      (_, slot): Pocket<T> => ({ kind: 'blank', key: `blank:${page}:${slot}` }),
    );
    return [...filled, ...blanks];
  });
  const first = spread * PAGES_PER_SPREAD + 1;
  return { pages, first, last: Math.min(first + PAGES_PER_SPREAD - 1, totalPages), totalPages };
}

export function spreadLabel({ first, last, totalPages }: Pick<Spread<unknown>, 'first' | 'last' | 'totalPages'>): string {
  return first === last ? `Страница ${first} из ${totalPages}` : `Страницы ${first}–${last} из ${totalPages}`;
}

/* ---------- Сохранённое состояние альбома ---------- */

export type LibraryView = 'binder' | 'grid' | 'list';

export type LibraryState = { view: LibraryView; filters: LibraryFilters; sort: LibrarySort; spread: number };

export const DEFAULT_LIBRARY_STATE: LibraryState = { view: 'binder', filters: NO_FILTERS, sort: 'number', spread: 0 };

const VIEWS: readonly LibraryView[] = ['binder', 'grid', 'list'];
const SORTS = Object.keys(SORT_LABELS) as LibrarySort[];
const FINISHES: readonly Variant[] = ['normal', 'holo', 'reverse'];
const PRICE_FILTERS: readonly PriceFilter[] = ['any', 'priced', 'unpriced'];

const short = (value: unknown, max: number): string | null =>
  typeof value === 'string' && value.length > 0 && value.length <= max ? value : null;

function pick<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return (allowed as readonly unknown[]).includes(value) ? (value as T) : null;
}

/**
 * Поиск из шапки вкладки: альбом открывается с этим запросом и без остальных фильтров
 * (иначе старый фильтр сета или цены спрятал бы найденное), с первого разворота. Вид и
 * сортировка остаются.
 */
export function withSearch(state: LibraryState, query: string): LibraryState {
  return { ...state, filters: { ...NO_FILTERS, query: query.trim().slice(0, 80) }, spread: 0 };
}

/** Состояние альбома из sessionStorage: всё непонятное заменяется значением по умолчанию. */
export function parseLibraryState(raw: unknown): LibraryState {
  const data = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const filters = (data.filters && typeof data.filters === 'object' ? data.filters : {}) as Record<string, unknown>;
  const spread = typeof data.spread === 'number' && Number.isInteger(data.spread) && data.spread >= 0 ? data.spread : 0;
  return {
    view: pick(data.view, VIEWS) ?? DEFAULT_LIBRARY_STATE.view,
    sort: pick(data.sort, SORTS) ?? DEFAULT_LIBRARY_STATE.sort,
    spread,
    filters: {
      query: typeof filters.query === 'string' ? filters.query.slice(0, 80) : '',
      set: short(filters.set, 120),
      lang: pick(filters.lang, CARD_LANGUAGES),
      type: short(filters.type, 40),
      rarity: short(filters.rarity, 60),
      finish: pick(filters.finish, FINISHES),
      condition: pick(filters.condition, CONDITIONS),
      price: pick(filters.price, PRICE_FILTERS) ?? 'any',
    },
  };
}
