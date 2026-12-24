import { SCAN_LIMITLESS, type AtlasCardInput } from '@/lib/atlas/format';
import { emptyCard, kindName, pad, spelled } from '@/lib/atlas/input';
import { ENERGY_LETTERS } from '@/lib/limitless';
import { nameSimilarity, normalizeNumber } from '@/lib/matching';
import { CatalogError } from '@/lib/tcgdex';

/**
 * Японские сеты Limitless TCG целиком: список сетов (код, дата, сколько карт) и таблица карт сета — номера, имена
 * по-японски и по-английски, вид и редкость. По ним собирается список карт расширения (scripts/atlas) и узнаётся, что
 * вышло после сборки (src/lib/atlas/refresh.ts). Это HTML без CORS, как у поиска Limitless: нужен доступ к
 * limitlesstcg.com (host_permissions в wxt.config.ts). Адрес их страниц может поменяться без предупреждения.
 */
const SITE = 'https://limitlesstcg.com/cards/jp';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const value = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(value) && value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : whole;
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

const clean = (html: string): string => decodeEntities(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const rowsOf = (html: string): string[] => html.split(/<tr[\s>]/i).slice(1);

/** Сет из общего списка. count — сколько в нём карт; null — Limitless ещё не сосчитал (сет только что вышел). */
export type LimitlessSetRow = { code: string; english: string; date: string | null; count: number | null };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function parseSetRows(html: string): LimitlessSetRow[] {
  return rowsOf(html).flatMap((row): LimitlessSetRow[] => {
    const code = /href="\/cards\/jp\/([A-Za-z0-9-]+)"/.exec(row)?.[1];
    const name = /<img[^>]*>\s*([^<]+?)\s*<span class="code[^"]*">/.exec(row)?.[1];
    if (!code || !name) return [];
    const date = /(\d{1,2}) ([A-Z][a-z]{2}) (\d{2})\b/.exec(clean(row));
    const count = /<td class="md-only"><a [^>]*>\s*(\d+)/.exec(row)?.[1];
    return [{
      code,
      english: clean(name),
      date: date ? `20${date[3]}-${String(MONTHS.indexOf(date[2]!) + 1).padStart(2, '0')}-${date[1]!.padStart(2, '0')}` : null,
      count: count ? Number(count) : null,
    }];
  });
}

/** Строка таблицы сета: код в регистре Limitless («SV2a», «MBG»), номер, имя, тип, стадия или вид («Stage 2», «Supporter») и редкость. */
export type LimitlessRow = { set: string; number: string; name: string; type: string | null; stage: string | null; rarity: string | null };
export type LimitlessSetCard = LimitlessRow & { englishName: string | null };

const SYMBOLS: Record<string, string> = { G: 'Grass', R: 'Fire', W: 'Water', L: 'Lightning', P: 'Psychic', F: 'Fighting', D: 'Darkness', M: 'Metal', Y: 'Fairy', N: 'Dragon', C: 'Colorless' };
/** Знаков типа у карты бывает и два: «M» и «F» у «MハガネールEX». */
const SYMBOL = /<span class="ptcg-symbol">([A-Z]*)<\/span>/g;

/**
 * Карты из таблицы сета: в строке несколько ссылок на `/cards/jp/{SET}/{N}`, у первой текст — номер,
 * у следующей — имя. Строки других сетов (на странице их нет, но мало ли) отбрасываются.
 */
export function parseSetList(html: string, setCode: string): LimitlessRow[] {
  const wanted = setCode.toUpperCase();
  const cards = new Map<string, LimitlessRow>();
  for (const row of rowsOf(html)) {
    let set: string | null = null;
    let number: string | null = null;
    let name: string | null = null;
    for (const match of row.matchAll(/<a href="\/cards\/jp\/([A-Za-z0-9-]{1,12})\/([A-Za-z0-9]{1,8})(?:\?[^"]*)?"\s*>([^<]*)<\/a>/g)) {
      const [, linkSet, linkNumber, rawText] = match;
      if (linkSet!.toUpperCase() !== wanted) continue;
      const text = clean(rawText!);
      set ??= linkSet!;
      number ??= linkNumber!;
      if (text && text !== linkNumber && !name) name = text;
    }
    if (!set || !number || !name || cards.has(number)) continue;
    const [kind = '', rarity = ''] = [...row.matchAll(/<td class="md-only">([\s\S]*?)<\/td>/g)].map((match) => match[1]!);
    cards.set(number, { set, number, name, type: SYMBOLS[[...kind.matchAll(SYMBOL)][0]?.[1]?.[0] ?? ''] ?? null, stage: clean(kind.replaceAll(SYMBOL, '')) || null, rarity: clean(rarity.replaceAll(SYMBOL, '')) || null });
  }
  return [...cards.values()];
}

/** «M» эпохи XY у Limitless только в стадии: «ゲンガーEX», Mega Evolution. */
function withMega(card: LimitlessSetCard): LimitlessSetCard {
  if (card.stage !== 'Mega Evolution') return card;
  const { name, englishName } = card;
  if (!/EX$/.test(name)) return { ...card, stage: 'MEGA' };
  return {
    ...card,
    stage: 'MEGA',
    name: /^(?:M|メガ)/.test(name) ? name : `M${name}`,
    englishName: englishName && !/^M(?:ega)? /.test(englishName) ? `M ${englishName}` : englishName,
  };
}

const ENERGY_CODES = new Map(Object.entries(ENERGY_LETTERS).map(([code, letter]) => [letter, code]));

/** Японские и английские имена в один список: английское — из перевода с тем же номером. Энергии — под кодом, как на карте. */
export function mergeSetLists(original: readonly LimitlessRow[], translated: readonly LimitlessRow[]): LimitlessSetCard[] {
  const english = new Map(translated.map((card) => [card.number, card.name]));
  return original
    .map((card) => {
      const name = english.get(card.number) ?? null;
      return withMega({ ...card, number: ENERGY_CODES.get(card.number.toUpperCase()) ?? card.number, englishName: name && name !== card.name ? spelled(name) : null });
    })
    .sort((a, b) => compareNumbers(a.number, b.number));
}

function compareNumbers(a: string, b: string): number {
  const left = Number(a);
  const right = Number(b);
  if (Number.isFinite(left) && Number.isFinite(right)) return left - right;
  return a.localeCompare(b, 'en', { numeric: true });
}

/** Стадия из таблицы («Stage 1», «Supporter», «Basic Energy») в вид карты. */
export function limitlessKind({ type, stage }: Pick<LimitlessRow, 'type' | 'stage'>): Pick<AtlasCardInput, 'category' | 'kind'> {
  const text = stage ?? '';
  if (type) return { category: 'Pokemon', kind: kindName('Pokemon', text) };
  if (/energy/i.test(text)) return { category: 'Energy', kind: /special/i.test(text) ? 'Special' : 'Normal' };
  if (/supporter|item|tool|stadium/i.test(text)) return { category: 'Trainer', kind: /supporter/i.test(text) ? 'Supporter' : /tool/i.test(text) ? 'Tool' : /stadium/i.test(text) ? 'Stadium' : 'Item' };
  return { category: null, kind: null };
}

/** Имя TCGdex бывает машинным и у новых сетов: Limitless пишет, как на карте, но без уточнения в скобках («博士の研究»). */
export const printedName = (known: string, limitless: string): string => (known.startsWith(limitless) || nameSimilarity(known, limitless) >= 0.5 ? known : limitless);

/** Карта, которой нет в TCGdex, для списка карт расширения; code — код её сета в Limitless. */
export function limitlessInput(card: LimitlessSetCard, code: string): AtlasCardInput {
  return emptyCard({
    id: `lt:${code}-${normalizeNumber(card.number)}`, source: 'limitless', number: pad(card.number), name: card.name, english: card.englishName,
    types: card.type ? [card.type] : [], ...limitlessKind(card), rarity: card.rarity, scans: SCAN_LIMITLESS,
  });
}

async function page(path: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${SITE}${path}`);
  } catch {
    throw new CatalogError('unavailable');
  }
  if (response.status === 404) return '';
  if (!response.ok) throw new CatalogError('unavailable');
  return response.text();
}

/** Все японские сеты Limitless, один запрос. Пустой список — страница другой формы, это ошибка. */
export async function limitlessSets(): Promise<LimitlessSetRow[]> {
  const sets = parseSetRows(await page(''));
  if (sets.length === 0) throw new CatalogError('unavailable');
  return sets;
}

/** Японское имя сета с его страницы. */
export function setNameOf(html: string): string | null {
  return clean(/<span class="card-set" data-tooltip="([^"]*)"/.exec(html)?.[1] ?? '') || null;
}

/** Сет целиком, два запроса; null — такого сета нет. */
export async function limitlessSet(code: string): Promise<{ name: string; cards: LimitlessSetCard[] } | null> {
  if (!/^[A-Za-z0-9-]{1,12}$/.test(code)) return null;
  const list = `/${code}?display=list&show=all`;
  const html = await page(list);
  const original = parseSetList(html, code);
  if (original.length === 0) return null;
  // Без перевода список всё равно годится: имена будут японскими
  const translated = await page(`${list}&translate=en`).catch(() => '');
  return { name: setNameOf(html) ?? code, cards: mergeSetLists(original, parseSetList(translated, code)) };
}
