import type { Atlas, AtlasCardInput, AtlasSet } from '@/lib/atlas/format';
import { simplify } from '@/lib/matching';

/**
 * Из каких японских сетов собран сет азиатского издания: индонезийский MA3 — это M2a, а SV9s — SV9 и SV9a. Номера у таких
 * карт свои, а вид, HP, тип и художник у изданий одной карты общие.
 */
type Content = Pick<AtlasCardInput, 'dexIds' | 'hp' | 'types' | 'illustrator'>;

const contentOf = ({ dexIds, hp, types, illustrator }: Content): string | null =>
  hp && dexIds.length > 0 && illustrator ? [dexIds.join('+'), hp, types[0] ?? '', simplify(illustrator)].join('|') : null;

type Contents = {
  /** Английское имя по приметам карты; null — под ними есть карты с разными именами */
  english: Map<string, string | null>;
  /** В каких сетах есть карта с такими приметами и сколько в сете разных */
  sets: Map<string, Set<AtlasSet>>;
  sizes: Map<AtlasSet, number>;
};
const contents = new WeakMap<Atlas, Contents>();

function contentsOf(ja: Atlas): Contents {
  let known = contents.get(ja);
  if (known) return known;
  known = { english: new Map(), sets: new Map(), sizes: new Map() };
  for (const set of ja.sets) {
    for (const card of ja.cardsOf(set)) {
      const key = card.english && contentOf(card);
      if (!key) continue;
      known.english.set(key, known.english.has(key) && known.english.get(key) !== card.english ? null : card.english);
      const sets = known.sets.get(key) ?? new Set();
      if (!sets.has(set)) known.sizes.set(set, (known.sizes.get(set) ?? 0) + 1);
      known.sets.set(key, sets.add(set));
    }
  }
  contents.set(ja, known);
  return known;
}

/** Английское имя японской карты с теми же приметами; null — такой нет или имена у таких карт разные. */
export const englishByContent = (ja: Atlas, card: Content): string | null => contentsOf(ja).english.get(contentOf(card) ?? '') ?? null;

/** Механика в имени: ex, V, LV.X, знаки ☆ и ◇. Хозяин покемона в скобках («Dudunsparce <Dafin> ex») не мешает. */
const MARKS = /(?<![a-z])(?:ex|EX|GX|V|VMAX|VSTAR|V-UNION|BREAK|LEGEND|LV\.X)(?=[\s☆◇δ]*$)|[☆◇]/g;
const marksOf = (name: string): string => (name.normalize('NFKC').replace(/★/g, '☆').replace(/\s*<[^>]*>/g, '').trim().match(MARKS) ?? []).sort().join();

/**
 * Годится ли карте английское имя, найденное по приметам: у Пикачу и Пикачу ☆ бывают одни и те же вид, HP и художник.
 * Нет стадии — на сайте стоит «прочее», и в имени пропущена сама механика: «Palkia» — это Palkia LV.X.
 */
export const fitsName = ({ name, kind }: Pick<AtlasCardInput, 'name' | 'kind'>, english: string): boolean =>
  marksOf(name) === marksOf(english) || (kind === null && /(?:LV\.X|LEGEND|BREAK)$/.test(english));

/** Разные карты среди этих и японские сеты, где такие же есть: у какого больше, тот первый. */
function metIn(ja: Atlas, cards: readonly Content[]): { own: Set<string>; met: Array<[AtlasSet, number]> } {
  const own = new Set(cards.map(contentOf).filter((key) => key !== null));
  const met = new Map<AtlasSet, number>();
  for (const key of own) for (const set of contentsOf(ja).sets.get(key) ?? []) met.set(set, (met.get(set) ?? 0) + 1);
  return { own, met: [...met].sort((a, b) => b[1] - a[1]) };
}

/** Японский сет, в котором больше всего таких же карт; null — нет ни одной. */
export const closestOf = (ja: Atlas, cards: readonly Content[]): AtlasSet | null => metIn(ja, cards).met[0]?.[0] ?? null;

/** Японские сеты, почти все покемоны которых есть среди этих карт, если других покемонов среди них почти нет. */
export function sourcesOf(ja: Atlas, cards: readonly Content[]): AtlasSet[] {
  const { sets, sizes } = contentsOf(ja);
  const { own, met } = metIn(ja, cards);
  const sources = met.filter(([source, count]) => count >= Math.max(5, sizes.get(source)! * 0.7)).map(([source]) => source);
  const covered = [...own].filter((key) => sources.some((source) => sets.get(key)?.has(source))).length;
  return covered >= own.size * 0.85 ? sources : [];
}
