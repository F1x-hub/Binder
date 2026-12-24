import { locate } from '@/lib/atlas/album';
import type { Atlas, AtlasCard, AtlasSet } from '@/lib/atlas/format';
import { atlasNow, openAtlas } from '@/lib/atlas/load';
import { atlasPictures } from '@/lib/atlas/pictures';
import { twinOf } from '@/lib/atlas/twin';
import { energy } from '@/lib/card-facts';
import type { CardView } from '@/lib/card-view';
import type { OwnedCard } from '@/lib/collection';
import { infoFromTcgdex, type DeckCardInfo } from '@/lib/deck-rules';
import { catalogFor, type TcgdexLanguage } from '@/lib/languages';
import { facetFromFacts, type CardFacet } from '@/lib/library-filters';
import type { LimitlessRef } from '@/lib/limitless';
import { normalizeNumber } from '@/lib/matching';

/**
 * Что список карт (src/lib/atlas) знает о карте альбома: имя, сет, сканы, тип, редкость, товар TCGplayer.
 * Всё сразу и без сети; карты, которой в списке нет (сет вышел после сборки), — из сети
 * (src/lib/card-data.ts).
 */

/** Язык списка, где лежит карта альбома; null — язык карты не определён, и своего списка у неё нет. */
export function listLanguage(card: Pick<OwnedCard, 'catalog' | 'lang'>): TcgdexLanguage | null {
  if (card.catalog) return card.catalog;
  const own = catalogFor(card.lang);
  return own.exact ? own.tcgdex : null;
}

/** Карта альбома или её CardView: у той уже известно, какая это карта списка (listed). */
type Listed = Pick<OwnedCard, 'docId' | 'cardId' | 'catalog' | 'lang' | 'printed'> & Pick<CardView, 'listed'>;

/** Место карты альбома в списке; null — список не открыт или карты в нём нет. */
export function placeOf(card: Listed): { atlas: Atlas; index: number } | null {
  const lang = listLanguage(card);
  const atlas = lang && atlasNow(lang);
  if (!atlas) return null;
  const index = card.listed ? atlas.find(card.listed) : locate(atlas, card);
  return index < 0 ? null : { atlas, index };
}

/** Английское имя карты каталога; null — списка или карты в нём нет либо имя неизвестно. */
export async function listedEnglish(lang: TcgdexLanguage, cardId: string): Promise<string | null> {
  const atlas = await openAtlas(lang);
  const index = atlas?.find(cardId) ?? -1;
  return atlas && index >= 0 ? atlas.englishOf(index) : null;
}

const sizes = new WeakMap<AtlasSet, number | null>();

/**
 * Сколько карт в сете: число с карт («…/165»), а если его не печатали (старые японские сеты) — последний номер,
 * когда в списке есть все карты от первой до него. null — у сета такого числа нет (промо, колоды без номеров).
 */
export function setSize(atlas: Atlas, set: AtlasSet): number | null {
  if (set.total && /^\d+$/.test(set.total)) return Number(set.total);
  let size = sizes.get(set);
  if (size === undefined) {
    const numbers = new Set<number>();
    for (let i = set.from; i < set.to; i++) {
      const number = Number(normalizeNumber(atlas.numbers[i]!));
      if (Number.isInteger(number) && number > 0) numbers.add(number);
    }
    size = numbers.size > 0 && Math.max(...numbers) === numbers.size ? numbers.size : null;
    sizes.set(set, size);
  }
  return size;
}

/** Скан Limitless по коду сета: последняя надежда, если ни один адрес из списка не загрузился. */
function limitlessOf(lang: TcgdexLanguage, { set, number }: AtlasCard): LimitlessRef | null {
  if (lang === 'ja' && set.limitless) return { region: 'jp', set: set.limitless, number };
  const code = lang === 'en' ? (set.limitless ?? set.code) : null;
  return code ? { region: 'en', set: code, number } : null;
}

/** Поля карты списка для показа: годятся и карте альбома, и карте на странице сета. */
export function cardFacts(atlas: Atlas, index: number) {
  const card = atlas.card(index);
  const { set } = card;
  const [image, ...pictures] = atlasPictures(card, atlas.lang);
  return {
    name: card.name,
    englishName: card.english && card.english !== card.name ? card.english : null,
    localId: card.number,
    ...(image ? { image, pictures } : {}),
    setName: set.name,
    setEnglish: set.english,
    printedTotal: setSize(atlas, set),
    total: card.total,
    releaseDate: set.date,
    limitless: limitlessOf(atlas.lang, card),
    listed: card.id,
  };
}

/** Группа альбома (setKey) карты, которая есть в списке, но не в каталоге. */
export const listedGroup = (atlas: Atlas, set: AtlasSet) => `${atlas.lang}:${set.id}`;

/** Всё, что список знает о карте альбома; null — её там нет. */
export function listedFacts(card: OwnedCard): Partial<CardView> | null {
  const found = placeOf(card);
  if (!found) return null;
  const { atlas, index } = found;
  const facts = cardFacts(atlas, index);
  const { printed } = card;
  if (!printed) return facts;
  // Европейская карта: напечатанное имя главнее английского из списка
  const names = card.lang === atlas.lang ? {} : { name: printed.name, englishName: facts.name === printed.name ? null : facts.name };
  const { source, set, id } = atlas.card(index);
  // Добавлена как напечатана, а теперь есть в каталоге: дальше она — обычная карта каталога, только ID записи прежний
  if (source === 'catalog') return { ...facts, ...names, cardId: id, catalog: atlas.lang, setId: set.id, printed: null, addedAs: printed };
  return { ...facts, ...names, group: listedGroup(atlas, set) };
}

const facets = new WeakMap<Atlas, Map<number, CardFacet>>();

/** Тип и редкость карты для фильтров альбома; null — карты нет в списке. */
export function listedFacet(card: Listed): CardFacet | null {
  const found = placeOf(card);
  if (!found) return null;
  const { atlas, index } = found;
  const known = facets.get(atlas) ?? new Map<number, CardFacet>();
  facets.set(atlas, known);
  let facet = known.get(index);
  if (!facet) {
    const { category, types, rarity } = atlas.card(index);
    facet = facetFromFacts({ category: category === null ? null : (category.toLowerCase() as 'pokemon'), types: types.map(energy), rarity });
    known.set(index, facet);
  }
  return facet;
}

/** Знак регуляции G появился на картах 2023 года: по нему отличают ACE SPEC от старых печатей с тем же именем. */
const MODERN = '2023';

/** Что о карте нужно для проверки колоды; name — имя для правила четырёх копий. null — карты нет в списке. */
export function listedDeckInfo(card: Listed, name: string): DeckCardInfo | null {
  const found = placeOf(card);
  if (!found) return null;
  const { category, kind, rarity, set, name: printed } = found.atlas.card(found.index);
  if (!category) return null;
  return infoFromTcgdex(name, {
    name: printed,
    category,
    stage: kind,
    ...(kind ? { energyType: kind === 'Basic' ? 'Normal' : kind } : {}),
    rarity,
    set: { id: set.id },
    regulationMark: set.date && set.date >= MODERN ? 'G' : null,
  });
}

/** Товар TCGplayer: ID, группа (цены всего сета — один запрос) и каталог (3 — английский, 85 — японский). */
export type ListedProduct = { productId: number; groupId: number | null; category: 3 | 85 };

/** Товар карты списка, а у азиатских изданий, кроме японского, — её японской пары. */
export async function productOf(atlas: Atlas, index: number): Promise<ListedProduct | null> {
  const listed = (list: Atlas, at: number): ListedProduct | null => {
    const productId = list.productOf(at);
    if (productId === null) return null;
    return { productId, groupId: list.sets[list.setIndex[at]!]!.group, category: list.lang === 'en' ? 3 : 85 };
  };
  if (atlas.lang === 'en' || atlas.lang === 'ja') return listed(atlas, index);
  const ja = await openAtlas('ja');
  const twin = ja ? twinOf(atlas, index, ja) : -1;
  return ja && twin >= 0 ? listed(ja, twin) : null;
}

export async function listedProduct(card: Listed): Promise<ListedProduct | null> {
  const found = placeOf(card);
  return found ? productOf(found.atlas, found.index) : null;
}
