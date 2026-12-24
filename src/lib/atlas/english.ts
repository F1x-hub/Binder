import type { Atlas, AtlasCard, AtlasCardInput, AtlasSet, AtlasSetInput } from '@/lib/atlas/format';
import { fillFromTwin } from '@/lib/atlas/input';
import { openAtlas } from '@/lib/atlas/load';
import { englishByContent, fitsName, sourcesOf } from '@/lib/atlas/sources';
import type { TcgdexLanguage } from '@/lib/languages';
import { normalizeNumber, simplify } from '@/lib/matching';

/** Английские имена новым картам: каталоги Азии их не знают, а в Binder английское имя — главное. */

/** Карты сета по номеру: одна карта у разных баз записана под разными ID. */
export const placesOf = (atlas: Atlas, sets: ReadonlyArray<AtlasSet | null>) =>
  new Map(sets.flatMap((set) => (set ? atlas.cardsOf(set) : [])).map((card) => [normalizeNumber(card.number), card]));

/** Уточнение в скобках: «Boss's Orders (Giovanni)». */
const withoutNote = (name: string): string => name.replace(/\s*[(（][^)）]*[)）]\s*$/, '');

/**
 * Как это имя переведено у других карт списка. Если точно такого нет — у того же имени с другими знаками
 * («Energi Dasar {Api}») или с другим уточнением: «Perintah Bos (Corvin)» — тоже «Boss's Orders».
 */
export function translator(atlas: Atlas): (name: string) => string | null {
  const { names, namesEnglish, english } = atlas.data.dict;
  const known = new Map(names.map((name, at) => [name, english[namesEnglish[at]! - 1] ?? null]));
  let alike: Map<string, string | null> | null = null;
  // «ex» и «EX» — разные механики: «레지스틸 ex» — не «Registeel EX»
  const keyOf = (value: string) => simplify(value) && `${simplify(value)}${/EX\s*$/.test(value) ? '|EX' : ''}`;
  return (name) => {
    const exact = known.get(name.trim());
    if (exact) return exact;
    if (!alike) {
      alike = new Map();
      for (const [printed, value] of known) {
        if (!value) continue;
        const base = withoutNote(printed);
        for (const [key, same] of [[keyOf(printed), value], ...(base === printed ? [] : [[keyOf(base), withoutNote(value)]])] as Array<[string, string]>) {
          if (key) alike.set(key, alike.has(key) && alike.get(key) !== same ? null : same);
        }
      }
    }
    return alike.get(keyOf(name)) ?? alike.get(keyOf(withoutNote(name))) ?? null;
  };
}

/** Тренеры и энергии без номера: пара — карта того же вида и художника, если неназванная с обеих сторон осталась одна. */
function nameTrainers(cards: readonly AtlasCardInput[], twins: readonly AtlasCard[]): void {
  // Инструмент у старых корейских карт записан предметом
  const key = ({ kind, illustrator }: Pick<AtlasCardInput, 'kind' | 'illustrator'>) => (illustrator ? `${kind === 'Tool' ? 'Item' : kind}|${simplify(illustrator)}` : '');
  const taken = new Set(cards.map((card) => card.english));
  const free = Map.groupBy(twins.filter((card) => !card.hp && card.english && !taken.has(card.english)), key);
  for (const [own, same] of Map.groupBy(cards.filter((card) => !card.hp && !card.english), key)) {
    const names = new Set(free.get(own)?.map((card) => card.english));
    if (own && names.size === 1 && new Set(same.map((card) => card.name)).size === 1) for (const card of same) card.english = [...names][0]!;
  }
}

/** Знаки «☆», «◇» и «δ» simplify отбрасывает, а «Pikachu» и «Pikachu ☆» — разные карты. */
const signed = (name: string): string => simplify(name) + (name.match(/[☆◇δ]/g) ?? []).join('');

/** Издания, чьи карты повторяют японские. */
export const NAMED_BY_JAPANESE: ReadonlySet<TcgdexLanguage> = new Set(['ko', 'zh-tw', 'id', 'th']);

const agree = (a: string | null, b: string | null) => !a || !b || simplify(a) === simplify(b);

/**
 * Та же ли карта под тем же номером. Без HP это тренер или энергия: их сверяют вид карты и художник, а в корейских сетах
 * номер не говорит ничего — тренеры там стоят по своему алфавиту.
 */
function isTwin(lang: TcgdexLanguage, card: AtlasCardInput, twin: AtlasCard): boolean {
  if (card.hp || twin.hp) return card.hp === twin.hp;
  return lang !== 'ko' && agree(card.kind, twin.kind) && agree(card.illustrator, twin.illustrator);
}

/**
 * Имена, виды и атаки азиатским картам по японским: у того же сета те же номера и HP, у остальных — те же приметы. Последним
 * — само напечатанное имя: индонезийские карты местами подписаны по-английски («Dawn», «PokéPad»).
 */
export async function nameByJapanese(lang: TcgdexLanguage, sets: readonly AtlasSetInput[]): Promise<void> {
  const ja = await openAtlas('ja');
  if (ja) nameFrom(ja, lang, sets);
}

export function nameFrom(ja: Atlas, lang: TcgdexLanguage, sets: readonly AtlasSetInput[]): void {
  const spoken = lang === 'id' ? new Map(ja.data.dict.english.map((name) => [signed(name), name])) : null;
  for (const set of sets) {
    const code = set.id.toLowerCase();
    const own = ja.sets.find((item) => item.id.toLowerCase() === code || item.limitless?.toLowerCase() === code);
    const sources = sourcesOf(ja, set.cards);
    for (const twinSet of new Set([...(own ? [own] : []), ...sources])) {
      const places = placesOf(ja, [twinSet]);
      const pairs = set.cards.flatMap((card) => {
        const twin = places.get(normalizeNumber(card.number));
        return twin ? [{ card, twin, same: isTwin(lang, card, twin) }] : [];
      });
      const pokemon = pairs.filter(({ card, twin }) => card.hp && twin.hp);
      // Один код бывает у разных сетов: «SCD» на Тайване — не японский «SCd»
      if (pokemon.length < 3 || pokemon.filter(({ same }) => same).length < pokemon.length * 0.85) continue;
      for (const { card, twin, same } of pairs) if (same) fillFromTwin(card, twin);
      break;
    }
    for (const card of set.cards) {
      const found = card.english ? null : englishByContent(ja, card);
      if (found && fitsName(card, found)) card.english = found;
    }
    nameTrainers(set.cards, sources.flatMap((source) => ja.cardsOf(source)));
    if (spoken) for (const card of set.cards) card.english ??= spoken.get(signed(card.name)) ?? null;
  }
}
