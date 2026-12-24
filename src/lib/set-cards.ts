import { albumCard, locate, recordsByCard } from '@/lib/atlas/album';
import { VARIANT_HOLO, VARIANT_NORMAL, VARIANT_REVERSE, type Atlas, type AtlasSet } from '@/lib/atlas/format';
import { cardFacts, listLanguage, listedGroup, setSize } from '@/lib/atlas/listed';
import { atlasNow } from '@/lib/atlas/load';
import { recordView, type CardView } from '@/lib/card-view';
import type { NewCard, OwnedCard, Variant } from '@/lib/collection';
import { CATALOG_LANGUAGES, baseDocId, catalogFor, fromSafeId, isCardLanguage, safeId, type CardLanguage, type TcgdexLanguage } from '@/lib/languages';
import { ownedInSet, secretInSet, type SetCount } from '@/lib/library-filters';

/**
 * Все карты сета из списка расширения (src/lib/atlas): для страницы сета и пустых карманов биндера.
 * Карта, которой в альбоме нет, выглядит как карта альбома (CardView), только копий у неё ноль:
 * обложка, имя, номер и цена показываются теми же компонентами.
 */

/**
 * Адреса сета и карты списка. ID идут через safeId: маршрутизатор раскодирует адрес дважды, и «%» из ID
 * («exu-%3F») сломал бы его.
 */
const address = (page: 'set' | 'catalog', lang: TcgdexLanguage, id: string) => `/${page}/${lang}/${safeId(id)}`;

/** Страница сета. */
export const setHref = (atlas: Atlas, set: AtlasSet) => address('set', atlas.lang, set.id);

/** Страница карты списка, которой в альбоме нет. */
export const listedHref = (lang: TcgdexLanguage, id: string) => address('catalog', lang, id);

/** Ключ из адреса: язык списка и ID сета или карты; null — адрес чужой. */
export function fromAddress(params: { lang?: string; id?: string }): { lang: TcgdexLanguage; id: string } | null {
  const lang = CATALOG_LANGUAGES.find((item) => item === params.lang);
  return lang && params.id ? { lang, id: fromSafeId(params.id) } : null;
}

/**
 * Сет по ключу группы альбома (setKey, «ja:SV2a»); null — сета нет в списке или список ещё не открыт. У карты, которой нет
 * в списке, в ключе код с самой карты («x:id:MA1»): сет с этим кодом там бывает и без неё.
 */
export function listedSet(key: string | null): { atlas: Atlas; set: AtlasSet } | null {
  const [, printed, lang, id = ''] = /^(x:)?([^:]+):(.+)$/.exec(key ?? '') ?? [];
  const catalog = isCardLanguage(lang) ? catalogFor(lang) : null;
  const atlas = catalog?.exact && catalog.tcgdex ? atlasNow(catalog.tcgdex) : null;
  if (!atlas) return null;
  const code = id.toUpperCase();
  const set = atlas.set(id) ?? (printed ? atlas.sets.find((item) => [item.id, item.code, item.limitless].some((own) => own?.toUpperCase() === code)) : null);
  return set ? { atlas, set } : null;
}

/** Карта списка так, как она легла бы в альбом, но без единой копии. */
export function listCard(atlas: Atlas, index: number): CardView {
  const { docId, setId, lang, printed = null } = albumCard(atlas, index, atlas.lang);
  const { id, set } = atlas.card(index);
  const catalog = printed ? null : atlas.lang;
  return {
    ...recordView({ docId, cardId: catalog && id, catalog, setId: catalog ? set.id : setId, lang, count: 0, printed, addedAt: null, updatedAt: null }),
    ...cardFacts(atlas, index),
    ...(catalog ? {} : { group: listedGroup(atlas, set) }),
  };
}

const made = new WeakMap<AtlasSet, readonly CardView[]>();

/** Карты сета по порядку. Собираются один раз: пока список тот же, это те же объекты. */
export function setCards(atlas: Atlas, set: AtlasSet): readonly CardView[] {
  let cards = made.get(set);
  if (!cards) made.set(set, (cards = Array.from({ length: set.to - set.from }, (_, at) => listCard(atlas, set.from + at))));
  return cards;
}

/** Записи альбома, чья карта есть в этом списке, и её место подходит. */
export function ownedInList<T extends OwnedCard>(atlas: Atlas, cards: readonly T[], fits: (index: number) => boolean = () => true): T[] {
  return cards.filter((card) => {
    if (listLanguage(card) !== atlas.lang) return false;
    const index = locate(atlas, card);
    return index >= 0 && fits(index);
  });
}

/** Места карт списка, которые есть в альбоме, по сетам: один проход по альбому на весь каталог. */
export function ownedPlaces(atlas: Atlas, cards: readonly OwnedCard[]): ReadonlyMap<number, number[]> {
  return Map.groupBy(recordsByCard(atlas, ownedInList(atlas, cards)).keys(), (index) => atlas.setIndex[index]!);
}

/**
 * Сколько разных карт сета есть в альбоме; если числа карт на них не печатают — из тех, что есть в списке.
 * places — их места в списке, без повторов.
 */
export function setCount(atlas: Atlas, set: AtlasSet, places: readonly number[]): SetCount {
  const cards = places.map((index) => ({ localId: atlas.numbers[index]! }));
  const total = setSize(atlas, set);
  if (total === null) return { owned: cards.length, total: set.to - set.from, secret: 0 };
  return { owned: ownedInSet(cards, total), total, secret: secretInSet(cards, total) };
}

/** Карта, по которой сет узнаётся в списке сетов: покемон с самым большим HP, у которого есть скан; -1 — сканов нет. */
export function coverOf(atlas: Atlas, set: AtlasSet): number {
  const { hp, scans, path } = atlas.data.cards;
  let best = -1;
  for (let i = set.from; i < set.to; i++) {
    if ((scans[i] || path[i]) && (best < 0 || hp[i]! > hp[best]!)) best = i;
  }
  return best;
}

const promoCode = ({ total }: AtlasSet) => (total && /\D/.test(total) ? total.replace(/-P$/i, '').toUpperCase() : null);

/**
 * Другие наборы с тем же промо-кодом. У карт для КНР одна нумерация «…/30th-P» идёт через семь наборов: рядом с картой 028
 * человек ищет 027 и 030, а они лежат в других.
 */
export function sameNumbering(atlas: Atlas, set: AtlasSet): AtlasSet[] {
  const code = promoCode(set);
  return code ? atlas.sets.filter((other) => other !== set && promoCode(other) === code) : [];
}

/**
 * Запись, с которой работают «+» и «−» у карты списка: на выбранном языке, а из 1-го издания и Unlimited — та, что лежит
 * под обычным ID. records — все записи этой карты.
 */
export function recordFor<T extends Pick<OwnedCard, 'docId' | 'lang'>>(records: readonly T[], lang: CardLanguage): T | null {
  const own = records.filter((record) => record.lang === lang);
  return own.find((record) => record.docId === baseDocId(record.docId)) ?? own[0] ?? null;
}

/** Печать новой копии, когда человек её не выбирал: какая у карты и бывает. Обычная — без поля. */
export function usualVariant(bits: number): Variant | null {
  if (bits & VARIANT_NORMAL) return null;
  return bits & VARIANT_HOLO ? 'holo' : bits & VARIANT_REVERSE ? 'reverse' : null;
}

/** Карта списка как новая карта альбома. */
export function newListCard(atlas: Atlas, index: number, lang: CardLanguage): NewCard {
  const variant = usualVariant(atlas.data.cards.variants[index]!);
  return { ...albumCard(atlas, index, lang), ...(variant ? { variant } : {}) };
}

/** Сеты списка по годам, новые первыми; year null — дата выхода неизвестна. */
export function setsByYear(atlas: Atlas): Array<{ year: string | null; sets: AtlasSet[] }> {
  // «Blister Exclusives» и другие сборники TCGplayer пополняются весь год, и дата у них самая свежая: они после настоящих сетов
  const mixed = (set: AtlasSet) => Number(atlas.sourceOf(set.from) === 'tcgplayer');
  const sets = [...atlas.sets].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || a.index - b.index);
  return [...Map.groupBy(sets, (set) => set.date?.slice(0, 4) ?? null)].map(([year, group]) => ({ year, sets: group.sort((a, b) => mixed(a) - mixed(b)) }));
}

/** Язык списка, карт из которого в альбоме больше всего. */
export function usualList(album: readonly OwnedCard[]): TcgdexLanguage {
  const [top] = [...Map.groupBy(album, listLanguage)].filter(([lang]) => lang).sort((a, b) => b[1].length - a[1].length);
  return top?.[0] ?? 'en';
}

/** Издания, которые лежат в английском списке: сеты и номера у них те же. */
export const ENGLISH_LIST_LANGUAGES = ['en', 'fr', 'de', 'it', 'es', 'pt', 'ru'] as const satisfies readonly CardLanguage[];

/**
 * На каком языке у человека карты этого списка: чаще всего встречается в сете, а если из него ещё ничего нет — во всём
 * альбоме. Выбирать есть из чего только в английском списке: у остальных язык один.
 */
export function usualLanguage(atlas: Atlas, inSet: readonly OwnedCard[], album: readonly OwnedCard[]): CardLanguage {
  if (atlas.lang !== 'en') return atlas.lang;
  for (const cards of [inSet, album]) {
    const known = cards.filter((card) => listLanguage(card) === 'en' && card.lang !== 'other');
    const [top] = [...Map.groupBy(known, (card) => card.lang)].sort((a, b) => b[1].length - a[1].length);
    if (top) return top[0];
  }
  return 'en';
}
