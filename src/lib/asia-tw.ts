import { cleanName, kindByName, type CatalogFacts } from '@/lib/atlas/input';
import { cached } from '@/lib/kv-cache';
import type { CardLanguage } from '@/lib/languages';
import { NAME_FLOOR, nameVerdict, sameNumber, searchName, type Candidate, type DetectedCard } from '@/lib/matching';

/**
 * Официальная база карт Pokémon Asia: https://asia.pokemon-card.com/{tw,id,th}/card-search/.
 * Тайвань и Гонконг (традиционные иероглифы) — /tw/, Индонезия — /id/, Таиланд — /th/; разметка
 * у трёх сайтов одна. TCGdex знает эти сеты, но многие пустые, а в остальных скан есть только
 * у первых 20 карт сета (проверено 21 ноября 2026 для zh-tw, 22 ноября — для id и th).
 * Здесь же карты есть в день выхода сета, со сканом во весь размер (PNG 1364×1905, от 1,5 до 4,3 МБ).
 *
 * Сайт на Apache, без Cloudflare и без проверки на бота, но и без CORS: у расширения есть
 * host_permissions на https://asia.pokemon-card.com/* (wxt.config.ts). API нет, читаем HTML:
 * поиск отдаёт ссылки на карты (/tw/card-search/detail/{N}/) и сканы (/tw/card-img/tw{N}.png),
 * страница карты — имя, номер (collectorNumber), сет (ссылка expansionCodes=…), HP, тип, атаки, художника.
 * Коды сетов те же, что у японских карт и в каталогах TCGdex: «SV2a», «M6a».
 */

const SITE = 'https://asia.pokemon-card.com';
const DAY = 24 * 60 * 60 * 1000;

/** Сайт Pokémon Asia: tw — традиционные иероглифы, id — Индонезия, th — Таиланд. */
export type AsiaRegion = 'tw' | 'id' | 'th';

const REGION_LANG = { tw: 'zh-tw', id: 'id', th: 'th' } as const satisfies Record<AsiaRegion, CardLanguage>;

/** Сайт для карты этого языка; у остальных языков его нет. */
export function asiaRegionOf(lang: CardLanguage): AsiaRegion | null {
  if (lang === 'zh-tw') return 'tw';
  return lang === 'id' || lang === 'th' ? lang : null;
}

/** Карта с официального сайта; facts — всё остальное с её страницы в форме карточки каталога. */
export type AsiaCard = {
  detailId: number;
  name: string;
  /** Пусто — номера на карте нет */
  number: string;
  total: string | null;
  /** Остальные номера этой страницы: карту из двух или четырёх частей сайт показывает одной */
  also: string[];
  setCode: string | null;
  setName: string | null;
  image: string;
  facts: CatalogFacts;
};
export type TwCard = AsiaCard;

/** Адрес скана по номеру карты на сайте: 8124 → …/tw/card-img/tw00008124.png. */
export function asiaImage(region: AsiaRegion, detailId: number): string {
  return `${SITE}/${region}/card-img/${region}${String(detailId).padStart(8, '0')}.png`;
}

export function twImage(detailId: number): string {
  return asiaImage('tw', detailId);
}

/** ID карт со страницы поиска, по порядку и без повторов. */
export function detailIdsFrom(html: string, region: AsiaRegion = 'tw'): number[] {
  const link = new RegExp(String.raw`/${region}/card-search/detail/(\d+)/`, 'g');
  return [...new Set([...html.matchAll(link)].map((match) => Number(match[1])))];
}

const decode = (value: string) =>
  value
    // Знаки нулевой ширины сайт местами оставляет в конце имени
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

/** Вид карты без HP — заголовок над её текстом, на трёх языках сайта. Инструмент раньше предмета: «Item Pokémon Tool». */
const KINDS: ReadonlyArray<[RegExp, Pick<CatalogFacts, 'category' | 'trainerType' | 'energyType'>]> = [
  [/Tool|ติดโปเกมอน|道具/i, { category: 'Trainer', trainerType: 'Tool' }],
  [/Supporter|ซัพพอร์ต|支援者/i, { category: 'Trainer', trainerType: 'Supporter' }],
  [/Stadium|สเตเดียม|競技場/i, { category: 'Trainer', trainerType: 'Stadium' }],
  [/Item|ไอเท็ม|物品/i, { category: 'Trainer', trainerType: 'Item' }],
  [/Dasar|พื้นฐาน|基本/i, { category: 'Energy', energyType: 'Normal' }],
  [/Energi|พลังงาน|能量/i, { category: 'Energy', energyType: 'Special' }],
];
const STAGES: ReadonlyArray<[RegExp, string]> = [
  [/^(?:basic|พื้นฐาน|基礎)$/i, 'Basic'],
  [/1/, 'Stage1'],
  [/2/, 'Stage2'],
];
/** Правила карты и способности сайт перечисляет вместе с атаками: «[Peraturan V]», «Peraturan TAG TEAM», «[Ability] Top Entry», «Terastal». */
const RULE = /^(?:\[|\{|Peraturan |กฎ(?:ไอเท็ม|ซัพพอร์ต|สเตเดียม|V)|(?:Terastal|เทรัสตัล|太晶)$)/;
const text = (html: string | undefined): string => decode((html ?? '').replace(/<[^>]+>/g, ' '));

/** Вид карты, который сайт и TCGdex местами дописывают к имени: «มาสเตอร์บอล [ไอเท็ม]», «Bola Nest [Item]». У базовой энергии в скобках её тип, он остаётся. */
export const withoutKind = (name: string): string =>
  name.replace(/\s*\[(?:ไอเท็ม(?:ติดโปเกมอน)?|ซัพพอร์ต|สเตเดียม|พลังงานพิเศษ|Item|Supporter|Stadium|Pokémon Tool|Energi Spesial|支援者|進化前分岐.)\]$/, '');

/** Имя сета без слов «Booster Pack» и «擴充包»: само имя сайт пишет в кавычках. */
export const quotedName = (label: string): string => /[「“”"]([^」“”"]+)[」”"]/.exec(label)?.[1]?.trim() ?? label;

/** Карта со страницы карты; null — страница не той формы. */
export function asiaCardFrom(region: AsiaRegion, detailId: number, html: string): AsiaCard | null {
  const heading = /class="pageHeader cardDetail">([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? '';
  const marker = /<span class="evolveMarker">([\s\S]*?)<\/span>/.exec(heading);
  const name = cleanName(withoutKind(text(heading.replace(marker?.[0] ?? '', ''))));
  if (!name) return null;
  // «168/174,169/174» и «137/S-P 138/S-P» — карта из частей; у промо без номера напечатан только код: «SV-P»
  const [[number = '', total = ''] = [], ...more] = text(/class="collectorNumber">([^<]*)</.exec(html)?.[1])
    .split(/\s*,\s*|\s+(?=\S+\/)/)
    .filter(Boolean)
    .map((part) => (/^[A-Z]+-P$/.test(part) ? ['', part] : part.split('/').map((side) => side.trim())));
  const hp = Number(text(/class="number">([^<]*)</.exec(html)?.[1])) || null;
  const type = /\/energy\/([A-Za-z]+)\.png/.exec(/class="mainInfomation">([\s\S]*?)<\/p>/.exec(html)?.[1] ?? '')?.[1];
  const species = /<h3>No\.(\d+)/.exec(html)?.[1];
  const kind = text(/<h3 class="commonHeader">([\s\S]*?)<\/h3>/.exec(html)?.[1]);
  const [, setCode, setName] = /expansionCodes=([A-Za-z0-9._-]+)[^>]*>([^<]*)/.exec(html) ?? [];
  return {
    detailId,
    name,
    number,
    total: total || null,
    also: more.map(([value = '']) => value),
    setCode: setCode ?? null,
    setName: quotedName(text(setName)) || null,
    // У AS4D сканы лежат в .jpg, у нескольких карт — под номером чужой страницы
    image: /class="cardImage">\s*<img src="(https:[^"]+)"/.exec(html)?.[1] ?? asiaImage(region, detailId),
    facts: {
      ...(hp ? { category: 'Pokemon', stage: kindByName(name) ?? STAGES.find(([words]) => words.test(text(marker?.[1])))?.[1] ?? null } : KINDS.find(([words]) => words.test(kind))?.[1]),
      hp,
      types: type ? [type] : [],
      dexId: species ? [Number(species)] : [],
      illustrator: text(/illustratorName=[^"]*">([^<]*)</.exec(html)?.[1]).replace(/^n\/a$/i, '') || null,
      attacks: [...html.matchAll(/class="skillName">([^<]*)</g)].map((match) => ({ name: text(match[1]).replace(/\s*\{GX\}$/, ' GX') })).filter(({ name }) => name && !RULE.test(name)),
    },
  };
}

export type AsiaSet = { code: string; name: string };

/** Сеты из формы поиска, новые первыми. */
export function asiaSetsFrom(html: string): AsiaSet[] {
  return [...html.matchAll(/class="expansionCode" value="([^"]*)"[^>]*>\s*<label[^>]*>\s*([^<]*)/g)].map(([, code, label]) => ({ code: code!, name: quotedName(decode(label!)) }));
}

/** Страница выдачи: сколько карт нашлось, сколько страниц и какие карты на этой (до двадцати), по порядку номеров. */
export type AsiaPage = { cards: number; pages: number; ids: number[] };

export function asiaPageFrom(html: string, region: AsiaRegion): AsiaPage {
  const count = (name: string) => Number(new RegExp(String.raw`class="${name}">[^<\d]*(\d+)`).exec(html)?.[1] ?? 0);
  return { cards: count('resultNumber'), pages: count('resultTotalPages'), ids: detailIdsFrom(html, region) };
}

/**
 * Сайт отвечает 403 примерно минуту, если страниц просят больше сотни в минуту (замер 22 декабря 2026). Поэтому сразу уходит
 * не больше тридцати запросов, а дальше — по одному в 1,2 секунды: одной карте этого хватает, а целый сет читается минуты три.
 */
const BURST = 30;
export const ASIA_STEP = 1200;
/** Столько сайт не трогаем, если он всё-таки закрылся. */
export const ASIA_REST = 60_000;
let turn = 0;
let closedUntil = 0;

/** Сайт просит подождать: слишком много запросов. */
export class AsiaBusy extends Error {}

async function page(path: string): Promise<string> {
  const now = Date.now();
  turn = Math.max(turn, now - BURST * ASIA_STEP) + ASIA_STEP;
  if (turn > now) await new Promise((resolve) => setTimeout(resolve, turn - now));
  if (Date.now() < closedUntil) throw new AsiaBusy('asia.pokemon-card.com просит паузу');
  const response = await fetch(`${SITE}${path}`);
  if (response.status === 403) {
    closedUntil = Date.now() + ASIA_REST;
    throw new AsiaBusy('asia.pokemon-card.com ответил 403');
  }
  if (!response.ok) throw new Error(`asia.pokemon-card.com ответил ${response.status}`);
  return response.text();
}

/** Все сеты сайта, одним запросом. */
export async function asiaSets(region: AsiaRegion): Promise<AsiaSet[]> {
  const sets = asiaSetsFrom(await page(`/${region}/card-search/`));
  if (sets.length === 0) throw new Error('asia.pokemon-card.com: на странице поиска нет сетов');
  return sets;
}

/** Поиск сайта: часть имени, сеты (сразу несколько) и HP. */
export type AsiaQuery = { keyword?: string; codes?: readonly string[]; hp?: number | null };

export async function asiaPage(region: AsiaRegion, { keyword, codes = [], hp }: AsiaQuery, pageNo = 1): Promise<AsiaPage> {
  const query = new URLSearchParams({
    ...(keyword ? { keyword } : {}),
    ...(codes.length > 0 ? { expansionCodes: codes.join(',') } : {}),
    // В форме сайта HP от 30 до 300, дальше — «без границы»
    ...(hp ? { hpLowerLimit: hp < 30 ? 'none' : String(Math.min(hp, 300)), hpUpperLimit: hp > 300 ? 'none' : String(Math.max(hp, 30)) } : {}),
    ...(pageNo > 1 ? { pageNo: String(pageNo) } : {}),
  });
  return asiaPageFrom(await page(`/${region}/card-search/list/?${query.toString()}`), region);
}

/** Карта по номеру на сайте. */
export async function readAsiaCard(region: AsiaRegion, detailId: number): Promise<AsiaCard | null> {
  return asiaCardFrom(region, detailId, await page(`/${region}/card-search/detail/${detailId}/`));
}

/** То же, с кэшем на 30 дней: карты на сайте не меняются. */
export function asiaCard(region: AsiaRegion, detailId: number): Promise<AsiaCard | null> {
  return cached(`asia:${region}:card:v3:${detailId}`, 30 * DAY, () => readAsiaCard(region, detailId));
}

export function twCard(detailId: number): Promise<TwCard | null> {
  return asiaCard('tw', detailId);
}

/**
 * Поиск по имени, а если известен код сета — внутри сета. Первая страница выдачи — до 20 карт:
 * имя вместе с сетом почти всегда даёт одну-три карты. Кэш на неделю: новые сеты приходят редко.
 */
export function searchAsia(region: AsiaRegion, keyword: string, setCode: string | null): Promise<number[]> {
  const query = new URLSearchParams({ keyword });
  if (setCode) query.set('expansionCodes', setCode);
  return cached(`asia:${region}:search:${setCode ?? ''}:${keyword}`, 7 * DAY, async () =>
    detailIdsFrom(await page(`/${region}/card-search/list/?${query.toString()}`), region),
  );
}

export function searchTw(keyword: string, setCode: string | null): Promise<number[]> {
  return searchAsia('tw', keyword, setCode);
}

/** Номер карты, который искали: у карты из двух частей страница одна, а номера два. */
const numberAs = ({ number, also }: AsiaCard, wanted: string): string | undefined => [number, ...also].find((own) => sameNumber(own, wanted));

/**
 * Карта под этим кодом сета, номером и именем. Имя должно совпасть: при неверно прочитанном
 * коде сета под тем же номером нашлась бы чужая карта.
 */
export async function findAsiaCard(
  region: AsiaRegion,
  wanted: { name: string; number: string; setCode: string | null },
): Promise<AsiaCard | null> {
  const keyword = searchName(wanted.name);
  if (keyword.length < 1) return null;
  const lang = REGION_LANG[region];
  // В обычном сете карт с одним именем единицы, у промо больше: смотрятся все. Без кода сета — первые шесть
  const ids = await searchAsia(region, keyword, wanted.setCode);
  for (const id of wanted.setCode ? ids : ids.slice(0, 6)) {
    const card = await asiaCard(region, id).catch(() => null);
    if (!card || numberAs(card, wanted.number) === undefined) continue;
    if (wanted.setCode && card.setCode && card.setCode.toUpperCase() !== wanted.setCode.toUpperCase()) continue;
    const verdict = nameVerdict({ name: wanted.name, englishName: null, language: lang }, { name: card.name, lang });
    if (verdict !== null && verdict >= 0.8) return card;
  }
  return null;
}

export function findTwCard(wanted: { name: string; number: string; setCode: string | null }): Promise<TwCard | null> {
  return findAsiaCard('tw', wanted);
}

/**
 * Тайваньская карта, которой нет в TCGdex, как кандидат сканера: по коду сета и номеру,
 * а без кода — по имени и номеру во всей базе. Номер совпадает по построению, решает имя.
 * В альбом такая карта идёт как есть, с именем и кодом сета с сайта (src/scan/useScan.ts).
 */
export async function searchTwCandidates(detected: DetectedCard): Promise<Candidate[]> {
  const keyword = searchName(detected.name);
  const number = detected.number;
  if (!keyword || !number) return [];
  const codes = [...new Set([detected.setCode?.trim() || null, null])];
  for (const code of codes) {
    const ids = await searchTw(keyword, code);
    const found: Candidate[] = [];
    for (const id of ids.slice(0, 6)) {
      const card = await twCard(id).catch(() => null);
      const localId = card ? numberAs(card, number) : undefined;
      if (!card || localId === undefined) continue;
      const verdict = nameVerdict(detected, { name: card.name, lang: 'zh-tw' });
      if (verdict === null || verdict < NAME_FLOOR) continue;
      const setCode = card.setCode ?? code ?? '';
      const sameTotal = Boolean(detected.total && card.total && sameNumber(detected.total, card.total));
      const sameCode = Boolean(detected.setCode && setCode && detected.setCode.trim().toUpperCase() === setCode.toUpperCase());
      found.push({
        cardId: `tw:${card.detailId}`,
        setId: setCode,
        name: card.name,
        localId,
        image: card.image,
        setName: setCode || 'Без сета',
        printedTotal: card.total && /^\d+$/.test(card.total) ? Number(card.total) : null,
        setCode: setCode || null,
        releaseDate: null,
        lang: 'zh-tw',
        approximate: false,
        source: 'asia',
        score: Math.round((0.6 * verdict + (sameTotal ? 0.3 : 0) + (sameCode ? 0.1 : 0)) * 1000) / 1000,
      });
    }
    if (found.length > 0) return found;
  }
  return [];
}
