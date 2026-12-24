import { SCAN_TCGDEX, type AtlasCardInput, type AtlasSetInput } from '@/lib/atlas/format';

/** Карта и сет до упаковки в список: общее у сборки (scripts/atlas) и у пополнения в браузере (src/lib/atlas/refresh.ts). */

export function emptyCard(fields: Pick<AtlasCardInput, 'id' | 'source' | 'number' | 'name'> & Partial<AtlasCardInput>): AtlasCardInput {
  return {
    total: null, english: null, hp: null, types: [], dexIds: [], category: null, kind: null, rarity: null, illustrator: null,
    attacks: [], attacksEnglish: [], product: null, variants: 0, scans: 0, path: null, printed: null, ...fields,
  };
}

export function emptySet(fields: Pick<AtlasSetInput, 'id' | 'name'> & Partial<AtlasSetInput>): AtlasSetInput {
  return { english: null, total: null, code: null, date: null, serie: null, limitless: null, group: null, partial: null, cards: [], ...fields };
}

/** Цифровой номер — из трёх знаков, как в каталоге; остальные как есть. */
export const pad = (value: string): string => (/^\d+$/.test(value.trim()) ? value.trim().replace(/^0+(?=\d)/, '').padStart(3, '0') : value.trim());

const TYPES: Record<string, string> = {
  grass: 'Grass', fire: 'Fire', water: 'Water', electric: 'Lightning', lightning: 'Lightning', psychic: 'Psychic', fighting: 'Fighting',
  dark: 'Darkness', darkness: 'Darkness', steel: 'Metal', metal: 'Metal', fairy: 'Fairy', dragon: 'Dragon', colorless: 'Colorless', none: 'Colorless', normal: 'Colorless',
};
export const typesOf = (values: readonly string[] | null | undefined): string[] =>
  [...new Set((values ?? []).map((type) => TYPES[type.toLowerCase()]).filter((type): type is string => Boolean(type)))].slice(0, 2);

export const numberOf = (value: unknown): number | null => {
  const number = typeof value === 'string' ? Number(value.replace(/[^\d]/g, '')) : typeof value === 'number' ? value : NaN;
  return Number.isFinite(number) && number > 0 ? number : null;
};

/** Порядок карт в сете: цифры, потом номера с буквами. */
export function byNumber(a: string, b: string): number {
  const [left, right] = [/^\d+/.exec(a)?.[0], /^\d+/.exec(b)?.[0]];
  if (left && right) return Number(left) - Number(right) || a.localeCompare(b, 'en', { numeric: true });
  if (left) return -1;
  if (right) return 1;
  return a.localeCompare(b, 'en', { numeric: true });
}

type Variants = { normal?: boolean; reverse?: boolean; holo?: boolean; firstEdition?: boolean };

export const variantBits = (variants: Variants | null | undefined): number =>
  variants ? (variants.normal ? 1 : 0) + (variants.holo ? 2 : 0) + (variants.reverse ? 4 : 0) + (variants.firstEdition ? 8 : 0) : 0;

/** Сведения о карте в форме карточки TCGdex: такими же их отдают каталоги КНР и Кореи. */
export type CatalogFacts = {
  hp?: number | null;
  types?: string[] | null;
  dexId?: number[] | null;
  category?: AtlasCardInput['category'];
  stage?: string | null;
  trainerType?: string | null;
  energyType?: string | null;
  rarity?: string | null;
  illustrator?: string | null;
  attacks?: Array<{ name?: string | null } | null> | null;
  variants?: Variants | null;
};

/** Одну стадию базы пишут по-разному: «MEGA», «MegaEX», «Mega Evolution»; старых «Baby» и базовые энергии — тоже. */
const KINDS: Record<string, string> = {
  1: 'Stage1', 2: 'Stage2', stage1: 'Stage1', stage2: 'Stage2', baby: 'Basic', fossil: 'Stage1', restored: 'RESTORED', mega: 'MEGA', megaex: 'MEGA', megaevolution: 'MEGA', primal: 'MEGA',
  levelup: 'LEVEL-UP', lvx: 'LEVEL-UP', break: 'BREAK', breakevolution: 'BREAK', legend: 'LEGEND', vmaxg: 'VMAX', vunion: 'V-UNION',
};

/** Вид карты одним словом на все базы. */
export function kindName(category: AtlasCardInput['category'] | undefined, kind: string | null | undefined): string | null {
  if (!kind) return null;
  if (category === 'Energy') return /^(?:basic|normal)/i.test(kind) ? 'Normal' : 'Special';
  return KINDS[kind.toLowerCase().replace(/[^a-z\d]/g, '')] ?? kind;
}

/** Стадия, которая стоит в самом имени: базы её местами не знают или пишут «Basic». */
export function kindByName(name: string | null): string | null {
  const printed = (name ?? '').normalize('NFKC');
  const mark = /(VMAX|VSTAR|V-UNION|BREAK|LEGEND|LV\.X)[\s☆◇δ]*$/.exec(printed)?.[1];
  if (mark) return mark === 'LV.X' ? 'LEVEL-UP' : mark;
  return /^(?:M|Primal) .+EX$/.test(printed) ? 'MEGA' : null;
}

export const kindOf = (card: Pick<CatalogFacts, 'category' | 'stage' | 'trainerType' | 'energyType'>): string | null =>
  kindName(card.category, card.category === 'Trainer' ? card.trainerType : (card.stage ?? card.trainerType ?? card.energyType));

/** «Energy» с видом тренера — тренер: так TCGdex записал «Доспехи Галара». */
export const categoryOf = (card: Pick<CatalogFacts, 'category' | 'trainerType'>): AtlasCardInput['category'] =>
  card.category === 'Energy' && card.trainerType ? 'Trainer' : (card.category ?? null);

/** Товар TCGplayer — не обычная печать карты, а издание, узор, штамп, джамбо. */
export const isVariantName = (product: string): boolean =>
  /\((?:[^)]*(?:1st edition|unlimited|ball|pattern|reverse|stamp|staff|prerelease|jumbo|error|misprint|no rarity|cosmo|holo|mirror|glossy|non-holo|cracked)[^)]*)\)/i.test(product);

/** Общее у изданий на разных языках: английское имя, вид, художник, стадия, английские атаки. */
export function fillFromTwin(card: AtlasCardInput, twin: Omit<AtlasCardInput, 'id' | 'number'>): void {
  card.english ??= twin.english;
  if (card.category === 'Pokemon') card.hp ??= twin.hp;
  if (card.dexIds.length === 0) card.dexIds = twin.dexIds;
  if (card.types.length === 0) card.types = twin.types;
  if (card.attacksEnglish.length === 0) card.attacksEnglish = twin.attacksEnglish;
  card.illustrator ??= twin.illustrator;
  card.category ??= twin.category;
  card.kind ??= twin.kind;
  card.rarity ??= twin.rarity;
  // Мью юбилейного сета: «G/RGB». Корейские базы пишут после дроби число карт сета
  if (/^[RGB]$/.test(card.number) && twin.total === 'RGB') card.total = twin.total;
}

/** Имена, которые TCGplayer и Limitless пишут не так, как на карте. */
export const spelled = (english: string): string => english.replace(/\bHo-oh\b/, 'Ho-Oh').replace(/\bFlabebe\b/, 'Flabébé').replace(/^Ash Greninja\b/, 'Ash-Greninja');

/** Текст базы без невидимых знаков (с ними имя не узнаётся) и двойных пробелов: «Cassiopeia» со знаком нулевой ширины, «驚き！  タイムマシン». */
export const tidy = (text: string): string => text.replace(/[\u200b-\u200d\u2060\ufeff]/g, '').replace(/\s{2,}|\n/g, ' ').trim();

/**
 * Художник, как на карте, латиницей. Японская база ставит рядом японское имя и должность, а в корейской «en» и «st» внутри
 * имени стали «базовой энергией» и «стадионом»: «Kagemaru Him기본 에너지o».
 */
export function artistName(name: string | null | undefined): string | null {
  const words = (name ?? '').replace(/기본 (?:포켓몬 )?에너지/g, 'en').replace(/스타디움/g, 'st').replace(/\/?(?:Illus\. & )?Direc\. /g, ', ');
  const parts = words.split(/\s*[,+\n]\s*/).map((part) => tidy(part).replace(/\s+/g, ' ')).filter((part) => part && !/^n\/a$/i.test(part));
  if (parts.join() === '313') return '0313';
  const latin = parts.filter((part) => /[a-z]/i.test(part));
  return (latin.length > 0 ? latin : parts).join(', ').replace(/^(\p{Lu}\p{Ll}+), (\p{Lu}\p{Ll}+)$/u, '$1 $2') || null;
}

/**
 * Имя с прописной буквы: сайт и TCGdex местами пишут «combusken» и «rエネルギー». И с пробелом перед GX, если всё имя — латиницей:
 * индонезийский сайт пишет «LurantisGX», «Raichu & Alolan Raichu-GX» и «Venusaur & Snivy GX».
 */
export const cleanName = (name: string): string => tidy(name).replace(/^[a-z]/, (letter) => letter.toUpperCase()).replace(/^([\p{Script=Latin}\P{L}]*[^\s-])-?(?=GX$)/u, '$1 ');

/** Карта каталога: ID тот же, что в каталоге приложения. */
export function catalogInput(card: { id: string; localId: string; name: string; image?: string | null } & CatalogFacts, more: Partial<AtlasCardInput> = {}): AtlasCardInput {
  const category = categoryOf(card);
  return emptyCard({
    id: card.id, source: 'catalog', number: card.localId, name: cleanName(card.name), hp: card.hp ?? null, types: [...new Set(card.types)], dexIds: category && category !== 'Pokemon' ? [] : (card.dexId ?? []), category, kind: kindOf({ ...card, category }),
    rarity: card.rarity && card.rarity !== 'None' ? card.rarity : null, illustrator: artistName(card.illustrator), attacks: (card.attacks ?? []).map((attack) => tidy(attack?.name ?? '')).filter(Boolean),
    variants: variantBits(card.variants), scans: card.image ? SCAN_TCGDEX : 0, ...more,
  });
}
