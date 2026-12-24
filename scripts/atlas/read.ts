import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { AtlasCategory } from '@/lib/atlas/format';
import { withoutKind } from '@/lib/asia-tw';
import { kindByName, kindOf } from '@/lib/atlas/input';
import { productFrom, type Product, type RawProduct } from '@/lib/atlas/product';
import { typenullKind, typenullName, type CedricSet, type TypenullCard } from '@/lib/ko-catalog';
import type { RawCnDataset } from '@/lib/cn-catalog';
import { publishedOf } from '@/lib/tcgcsv';
import { productBaseName } from '@/lib/tcgplayer';
import { mergeSetLists, parseSetList, parseSetRows, setNameOf, type LimitlessSetCard } from '@/lib/limitless-set';

export { byNumber, catalogInput, emptyCard, emptySet, numberOf, pad, typesOf } from '@/lib/atlas/input';
export { rarityOf } from '@/lib/rarity';
export type { Product };

/** Чтение скачанных выгрузок (scripts/atlas/sources.mjs) и общие для всех языков приведения. */

export const source = { root: '.output/atlas-src' };
const path = (name: string) => join(source.root, name);
const json = <T>(name: string): T => JSON.parse(readFileSync(path(name), 'utf8')) as T;

// ---- Общие приведения ----

/**
 * Имя для сверки двух баз: без регистра, пробелов, знаков, скобок и ударений латиницы. «&» — словом: 풍란 (Skyla) и 풍&란 (Tate & Liza) —
 * разные люди. Знаки каны и тайского остаются: ガイ — это Urbain, а カイ — Irida.
 */
export const plain = (value: string | null | undefined): string =>
  (value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .replace(/&/g, 'and')
    .replace(/[^\p{L}\p{M}\p{N}δ☆◇♀♂]/gu, '');

/** Номер для сверки: без нулей впереди и без регистра. */
export const bare = (value: string | null | undefined): string =>
  String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/^0+(?=\d)/, '');

/** Самое частое значение; null — нет ни одного. */
export function mostCommon<T>(values: Iterable<T | null | undefined>): T | null {
  const counts = new Map<T, number>();
  for (const value of values) if (value !== null && value !== undefined) counts.set(value, (counts.get(value) ?? 0) + 1);
  let best: T | null = null;
  let seen = 0;
  for (const [value, count] of counts) if (count > seen) [best, seen] = [value, count];
  return best;
}

// ---- TCGdex ----

export type TcgdexCard = {
  id: string;
  localId: string;
  name: string;
  image: string | null;
  hp: number | null;
  types: string[] | null;
  dexId: number[] | null;
  category: AtlasCategory;
  stage: string | null;
  suffix: string | null;
  illustrator: string | null;
  trainerType: string | null;
  energyType: string | null;
  attacks: Array<{ name: string | null }> | null;
  variants?: { normal?: boolean; reverse?: boolean; holo?: boolean; firstEdition?: boolean } | null;
};
export type TcgdexSet = { id: string; name: string; cardCount: { official: number; total: number } };
export type TcgdexSetInfo = { name?: string; releaseDate?: string; serie?: string; serieName?: string; abbreviation?: string; official?: number };

export function readTcgdex(lang: string): { cards: Map<string, TcgdexCard[]>; sets: TcgdexSet[]; info: Record<string, TcgdexSetInfo>; rarity: Map<string, string> } {
  const cards = new Map<string, TcgdexCard[]>();
  for (const card of json<TcgdexCard[]>(`tcgdex/all-${lang}.json`)) {
    card.attacks = (card.attacks ?? []).filter(Boolean);
    const set = card.id.slice(0, card.id.length - card.localId.length - 1);
    const list = cards.get(set) ?? [];
    list.push(card);
    cards.set(set, list);
  }
  const rarity = new Map<string, string>();
  for (const card of json<Array<{ id: string; rarity: string | null }>>(`tcgdex/rarity-${lang}.json`)) {
    if (card.rarity && card.rarity !== 'None') rarity.set(card.id, card.rarity);
  }
  const variants = existsSync(path(`tcgdex/variants-${lang}.json`)) ? json<Array<{ id: string; variants: TcgdexCard['variants'] }>>(`tcgdex/variants-${lang}.json`) : [];
  const byId = new Map(variants.map((card) => [card.id, card.variants]));
  for (const list of cards.values()) for (const card of list) card.variants = byId.get(card.id) ?? null;
  return { cards, sets: json<TcgdexSet[]>(`tcgdex/sets-${lang}.json`), info: json<Record<string, TcgdexSetInfo>>(`tcgdex/set-info-${lang}.json`), rarity };
}

// ---- type-null: официальные базы Японии, Тайваня, Кореи ----

export type OfficialCard = Omit<TypenullCard, 'hp' | 'attacks'> & {
  path: string;
  jp_id?: number;
  hp?: number | string;
  pokedex_number?: number | string;
  attacks?: Array<{ cost?: string[]; name?: string; damage?: string | { amount?: number | null; suffix?: string } | null; effect?: string | null }>;
  sources?: Array<{ name?: string; link?: string | null }>;
  print_key?: string;
  card_key?: string;
  level?: string;
  tags?: string[];
};

export function readOfficial(lang: 'jp' | 'tc' | 'ko' | 'en'): OfficialCard[] {
  const cards: OfficialCard[] = [];
  const known = new Set<string>();
  // У Кореи следом — карты, прочитанные со страниц официального сайта (korea-site.mjs), пока их нет в самой выгрузке
  for (const line of [`typenull/data_${lang}.ndjson`, ...(lang === 'ko' ? ['korea/site.ndjson'] : [])].flatMap((name) => readFileSync(path(name), 'utf8').split('\n'))) {
    if (!line) continue;
    const tab = line.indexOf('\t');
    const card = { ...(JSON.parse(line.slice(tab + 1)) as OfficialCard), path: JSON.parse(line.slice(0, tab)) as string };
    if (card.ko_id && known.has(card.ko_id)) continue;
    if (card.ko_id) known.add(card.ko_id);
    // Значок «M» у мега-покемонов эпохи XY японская база записывает словом: «megaゲンガーEX»
    // Тайваньская дописывает к имени строку «[극巨化]»
    if (card.name) card.name = withoutKind(typenullName(card.name.replace(/\s*\n\s*\[[^\]]*\]\s*$/, ''))).replace(/^mega(?=\p{Script=Katakana})/u, 'M');
    // Код промо попадает в номер: «127XY-P» — это 127, а «SV-P» — карта без номера. В корейской базе бывает и пробел: «1 84»
    const [, number = '', code] = /^(\d*)([A-Z]+-P)$/.exec(card.number ?? '') ?? [];
    if (code) Object.assign(card, { number, set_total: code });
    else if (lang === 'ko' && card.number) card.number = card.number.replace(/(?<=\d) (?=\d)/g, '');
    cards.push(card);
  }
  return cards;
}

/** Вид карты официальной базы: категория и стадия, вид тренера или энергии. */
export function officialKind(card: OfficialCard): { category: AtlasCategory | null; kind: string | null } {
  const type = (card.card_type ?? '').trim();
  if (/\p{Script=Hangul}/u.test(`${type}${card.stage ?? ''}`)) {
    const kind = typenullKind(card);
    return { category: kind.category ?? null, kind: kindOf(kind) };
  }
  if (/^Pok[eé]mon$/i.test(type)) return { category: 'Pokemon', kind: kindByName(card.name ?? '') ?? stageOf(card.stage) };
  if (/エネルギー|能量|energy/i.test(type)) return { category: 'Energy', kind: /基本|basic/i.test(type) ? 'Normal' : 'Special' };
  if (/サポート|支援者|supporter/i.test(type)) return { category: 'Trainer', kind: 'Supporter' };
  if (/スタジアム|競技場|stadium/i.test(type)) return { category: 'Trainer', kind: 'Stadium' };
  if (/どうぐ|道具|tool/i.test(type)) return { category: 'Trainer', kind: 'Tool' };
  if (/グッズ|物品|item/i.test(type)) return { category: 'Trainer', kind: 'Item' };
  return type ? { category: 'Trainer', kind: null } : { category: null, kind: null };
}

function stageOf(value: string | undefined): string | null {
  const stage = (value ?? '').replace(/\s+/g, '');
  if (!stage) return null;
  if (/^(たね|基礎|Basic)$/i.test(stage)) return 'Basic';
  if (/^(1進化|1階進化|Stage1)$/i.test(stage)) return 'Stage1';
  if (/^(2進化|2階進化|Stage2)$/i.test(stage)) return 'Stage2';
  if (/^M進化$/i.test(stage)) return 'MEGA';
  if (/BREAK/i.test(stage)) return 'BREAK';
  if (/レベルアップ/.test(stage)) return 'LEVEL-UP';
  if (/復元/.test(stage)) return 'RESTORED';
  if (/伝説/.test(stage)) return 'LEGEND';
  if (/V-UNION/i.test(stage)) return 'V-UNION';
  return null;
}

/** Урон атак строкой: «10,30» — примета карты, общая у изданий на разных языках. */
export const damagesOf = (card: OfficialCard): string =>
  (card.attacks ?? []).map((attack) => String(typeof attack.damage === 'object' && attack.damage ? (attack.damage.amount ?? '') : (attack.damage ?? '')).replace(/[^\d]/g, '')).join(',');

// ---- TCGCSV ----

export type Group = { id: number; name: string; abbreviation: string; published: string | null; products: Product[] };

/** Годы групп, у которых TCGCSV даты не знает. */
const GROUP_YEARS: Record<number, string> = { 2776: '2021', 24202: '2003', 24205: '2004', 24206: '1998', 24207: '1998', 24208: '1999' };

/** SV7a Paradise Dragona. */
const SHIFTED_ATTACKS = 23604;
/**
 * В этой группе у товара стоят атаки следующего по номеру. Товар 040 магазин уже поправил, поэтому карте 041 взять их негде.
 * Атаки карты 001 стоят у 064: следующая, секретная 065, — та же карта. У остальных секретных атаки берутся у обычных по имени.
 */
function unshiftAttacks(products: readonly Product[]): void {
  const written = new Map(products.map((product) => [Number(product.number), product.attacks]));
  const usual = new Map<string, string[]>();
  for (const product of [...products].sort((a, b) => Number(a.number) - Number(b.number))) {
    const number = Number(product.number);
    const name = plain(productBaseName(product.name));
    const own = !product.hp || number === 41 ? [] : (written.get(number === 1 ? 64 : number - 1) ?? []);
    product.attacks = usual.get(name) ?? own;
    usual.set(name, product.attacks);
  }
}

/** Ошибки магазина, проверенные по картинкам карт и по таким же картам других сетов. */
const TRUE_FACTS: Record<number, Partial<Product>> = {
  // Dialga LV.X, Wobbuffet, Radiant Hisuian Sneasler, M Mawile EX, Galarian Obstagoon, Oranguru, Hitmonchan
  609145: { hp: 110 }, 613531: { hp: 80 }, 520719: { hp: 130 }, 147233: { hp: 190 }, 209082: { hp: 160 }, 131303: { hp: 120 }, 180263: { hp: 70 },
  // Combee, Kricketot, M Charizard EX
  153090: { types: ['Grass'] }, 153096: { types: ['Grass'] }, 211421: { types: ['Dragon'] },
  // Mewtwo & Mew GX: атака у них записана не так, как у остальных
  574532: { attacks: ['Miraculous Duo GX'] }, 574600: { attacks: ['Miraculous Duo GX'] }, 574601: { attacks: ['Miraculous Duo GX'] }, 574611: { attacks: ['Miraculous Duo GX'] },
  572706: { attacks: ['Miraculous Duo GX'] }, 572875: { attacks: ['Miraculous Duo GX'] },
  // Kabutops ex, Trevenant & Dusknoir GX, Kricketune V, Single Strike и Rapid Strike Urshifu V
  612869: { stage: 'Stage 2' }, 198533: { stage: 'Basic' }, 475973: { stage: 'Basic' }, 476040: { stage: 'Basic' }, 476042: { stage: 'Basic' },
};

/** Карты групп TCGplayer. */
export function readGroups(category: 85 | 3): Group[] {
  type RawGroup = { groupId: number; name: string; abbreviation: string | null; publishedOn: string; products: RawProduct[] };
  const groups = json<RawGroup[]>(`tcgcsv/${category}.json`).map((group) => ({
    id: group.groupId,
    name: group.name.trim(),
    abbreviation: (group.abbreviation ?? '').trim(),
    published: publishedOf(group.publishedOn) ?? GROUP_YEARS[group.groupId] ?? null,
    products: (group.products ?? []).flatMap((raw) => productFrom(raw) ?? []).map((product) => ({ ...product, ...TRUE_FACTS[product.id] })),
  }));
  unshiftAttacks(groups.find((group) => group.id === SHIFTED_ATTACKS)?.products ?? []);
  return groups;
}

// ---- Китай, Корея, Limitless, имена видов ----

export const readCn = (): RawCnDataset => json<RawCnDataset>('cn/infos.json');

export const readCedric = (): CedricSet[] => readdirSync(path('cedric')).filter((name) => name.endsWith('.json')).map((name) => json<CedricSet>(`cedric/${name}`));

/** Сет открытого каталога корейских карт (digital-card-binder): номера, имена и фото, в том числе карт, которых нет на официальном сайте. */
export type KoreaSet = { code: string; name: string; date: string | null; total: string | null; cards: Array<{ number: string; name: string; image: string }> };

/** Номера S8a-P, которые каталог перепутал: на картах они японские. */
const SWAPPED: Record<string, string> = { '001': '002', '002': '001', '007': '008', '008': '007' };

export function readKorea(): KoreaSet[] {
  type Raw = { code: string; title: string; name?: string; displayName?: string; release?: string; koRelease?: string; cards: Array<{ code: string; name: string; image: string }> };
  return ['series', 'series-legacy'].flatMap((name) => json<Raw[]>(`korea/${name}.json`)).map((set) => {
    // «adv1_050/055», «mg-bm_017», «adv1_ENERGY-GRASS»
    const parts = set.cards.map(({ code }) => /_([^/]+)(?:\/(.*))?$/.exec(code)!);
    return {
      code: set.code, name: set.displayName ?? set.name ?? set.title, date: set.koRelease || set.release || null, total: parts[0]?.[2] ?? null,
      cards: set.cards.map(({ name, image }, at) => {
        const number = parts[at]![1]!;
        return { number: (set.code === 'S8a-P' && SWAPPED[number]) || number, name: typenullName(name), image: new URL(image, 'https://digital-card-binder.github.io').href };
      }),
    };
  });
}

export type LimitlessSet = { code: string; name: string; english: string | null; date: string | null; cards: LimitlessSetCard[] };

const decode = (text: string) =>
  text.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

export function readLimitless(): LimitlessSet[] {
  const page = (name: string) => (existsSync(path(`limitless/${name}`)) ? readFileSync(path(`limitless/${name}`), 'utf8') : '');
  const index = new Map(parseSetRows(page('sets-jp.html')).map((set) => [set.code, set]));
  return readdirSync(path('limitless'))
    .filter((name) => name.endsWith('.ja.html'))
    .map((file) => {
      const code = file.slice(0, -'.ja.html'.length);
      const original = page(file);
      const { english = null, date = null } = index.get(code) ?? {};
      return { code, name: setNameOf(original) ?? code, english, date, cards: mergeSetLists(parseSetList(original, code), parseSetList(page(`${code}.en.html`), code)) };
    })
    .filter((set) => set.cards.length > 0);
}

/** Английская карта Limitless: имя и адрес её скана, как в списке сета. */
export type LimitlessScan = { number: string; name: string; url: string };

export function readLimitlessEnglish(): Array<{ code: string; scans: LimitlessScan[] }> {
  return readdirSync(path('limitless-en'))
    .filter((file) => file !== 'sets.html')
    .map((file) => ({
      code: file.slice(0, -'.html'.length),
      scans: readFileSync(path(`limitless-en/${file}`), 'utf8')
        .split(/<tr[\s>]/i)
        .flatMap((row): LimitlessScan[] => {
          const url = /^\s*data-hover="([^"]+)"/.exec(row)?.[1];
          const [number, name] = [...row.matchAll(/<a href="\/cards\/[A-Z0-9]+\/[^"]+">([^<]+)<\/a>/g)].map((match) => decode(match[1]!));
          return url && number && name ? [{ number, name, url }] : [];
        }),
    }));
}

/** Имена видов по номеру в покедексе. Языки: 1 и 11 — кана, 3 — корейский, 4 и 12 — китайский, 9 — английский. */
export function readSpecies(): { english: Map<number, string>; byLanguage: (ids: readonly number[]) => Array<{ dex: number; name: string }> } {
  // «Farfetch’d»: на картах и в остальных базах апостроф прямой
  const rows = readFileSync(path('species/pokemon_species_names.csv'), 'utf8').replaceAll('’', "'").split(/\r?\n/).slice(1).map((line) => line.split(','));
  const english = new Map<number, string>();
  for (const [dex, language, name] of rows) if (language === '9' && name) english.set(Number(dex), name);
  return {
    english,
    byLanguage: (ids) =>
      rows
        .filter(([, language, name]) => name && ids.includes(Number(language)))
        .map(([dex, , name]) => ({ dex: Number(dex), name: name!.normalize('NFKC') }))
        .sort((a, b) => b.name.length - a.name.length || a.dex - b.dex),
  };
}
