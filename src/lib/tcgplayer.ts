import { cached } from '@/lib/kv-cache';
import { limiter } from '@/lib/limiter';
import { namesMatch, normalizeNumber, sameNumber } from '@/lib/matching';

/**
 * Японский каталог TCGplayer: 459 сетов от PMCG (1996) до MEGA, вместе с промо всех эпох и
 * стартовыми колодами. Нужен для старых японских карт, у которых нет скана ни в TCGdex, ни
 * в Limitless (Limitless начинается с BW), и для японских промо и колод вне TCGdex.
 *
 * Карты ищет внутренний поиск, которым пользуется сам tcgplayer.com: POST mp-search-api.tcgplayer.com
 * (JSON без CORS, поэтому host_permissions в wxt.config.ts; проверки на бота нет). Это не публичный
 * API, адрес может поменяться без предупреждения — тогда скана просто нет. Тело запроса — ровно как
 * у сайта: другой размер страницы или без listingSearch он отвечает 400 (проверено 22 ноября 2026).
 * Картинка — CDN по ID товара, с CORS *: 500×700 (`_in_1000x1000`) и 200×280 (`_200w`); товара
 * без картинки CDN не отдаёт (403).
 */

const SEARCH = 'https://mp-search-api.tcgplayer.com/v1/search/request';
const CDN = 'https://tcgplayer-cdn.tcgplayer.com/product';
const DAY = 24 * 60 * 60 * 1000;
const PAGE = 50;

/** ID японского сета TCGdex → setName (urlValue) сета TCGplayer. Сеты до BW; таблица из отчёта .output/art-sources. */
export const TCGDEX_JA_TO_TCGPLAYER: Readonly<Record<string, string>> = {
  PMCG1: 'expansion-pack',
  PMCG2: 'pokemon-jungle',
  PMCG3: 'mystery-of-the-fossils',
  PMCG4: 'rocket-gang',
  PMCG5: 'leaders-stadium',
  PMCG6: 'challenge-from-the-darkness',
  neo1: 'gold-silver-to-a-new-world',
  neo2: 'crossing-the-ruins',
  neo3: 'awakening-legends',
  neo4: 'darkness-and-to-light',
  VS1: 'pokemon-vs',
  web1: 'pokemon-web',
  E1: 'base-expansion-pack',
  E2: 'the-town-on-no-map',
  E3: 'wind-from-the-sea',
  E4: 'split-earth',
  E5: 'mysterious-mountains',
  ADV1: 'adv-expansion-pack',
  ADV2: 'miracle-of-the-desert',
  ADV3: 'rulers-of-the-heavens',
  ADV4: 'magma-vs-aqua-two-ambitions',
  ADV5: 'undone-seal',
  PCG1: 'flight-of-legends',
  PCG2: 'clash-of-the-blue-sky',
  PCG3: 'rocket-gang-strikes-back',
  PCG4: 'golden-sky-silvery-ocean',
  PCG5: 'mirage-forest',
  PCG6: 'holon-research-tower',
  PCG7: 'holon-phantom',
  PCG8: 'miracle-crystal',
  PCG9: 'offense-and-defense-of-the-furthest-ends',
  PCG10: 'world-champions-pack',
  L1a: 'l1-heartgold-collection',
  L1b: 'l1-soulsilver-collection',
  L2: 'l2-revival-legends',
  LL: 'll-lost-link',
  L3: 'l3-clash-at-the-summit',
};

/** Японские промо: код, как он напечатан на карте («134/SV-P»), → сет TCGplayer. */
export const TCGPLAYER_JA_PROMOS: Readonly<Record<string, string>> = {
  'PCG-P': 'pcg-p-promotional-cards',
  'ADV-P': 'adv-p-promotional-cards',
  'DP-P': 'dp-p-promotional-cards',
  'DPT-P': 'dpt-p-promotional-cards',
  'L-P': 'l-p-legends-promos',
  'BW-P': 'bw-p-promotional-cards',
  'XY-P': 'xy-p-xy-promos',
  'SM-P': 'sm-p-sun-and-moon-promos',
  'S-P': 's-p-sword-and-shield-promos',
  'SV-P': 'sv-p-promotional-cards',
  'M-P': 'm-p-promotional-cards',
};

/** Товар TCGplayer: только то, что нужно для сверки. */
export type TcgplayerProduct = {
  id: number;
  name: string;
  /** Номер до дроби и после («065/086», «134/SV-P»); у PMCG и neo номеров нет */
  number: string | null;
  total: string | null;
  hp: number | null;
  /** «Fighting», «Trainer - Stadium», «Energy» */
  type: string | null;
  /** Название сета у TCGplayer («Flygon Constructed Starter Deck»), если поиск его отдал */
  setName?: string;
  /** Английские имена атак («Bite», «Sonic Noise»), если поиск их отдал */
  attacks?: string[];
  /** ID сета у TCGplayer: под ним лежат цены в TCGCSV (src/lib/tcgcsv.ts) */
  groupId?: number;
  /** Рыночная цена товара без различия печатей и самое дешёвое предложение, в долларах */
  marketPrice?: number;
  lowestPrice?: number;
  /** «Art Rare», «Common»; «None» не пишется */
  rarity?: string;
};

type RawProduct = {
  productId?: unknown;
  productName?: unknown;
  setName?: unknown;
  sealed?: unknown;
  setId?: unknown;
  marketPrice?: unknown;
  lowestPrice?: unknown;
  rarityName?: unknown;
  customAttributes?: { number?: unknown; hp?: unknown; cardType?: unknown; attack1?: unknown; attack2?: unknown; attack3?: unknown; attack4?: unknown } | null;
};

export function productFrom(raw: RawProduct): TcgplayerProduct | null {
  if (typeof raw.productId !== 'number' || typeof raw.productName !== 'string' || raw.sealed === true) return null;
  const printed = typeof raw.customAttributes?.number === 'string' ? raw.customAttributes.number.trim() : '';
  const [number, total] = printed ? printed.split('/').map((part) => part.trim()) : [];
  const hp = Number(raw.customAttributes?.hp);
  const type = Array.isArray(raw.customAttributes?.cardType) ? raw.customAttributes.cardType.find((item) => typeof item === 'string') : null;
  return {
    id: raw.productId,
    name: raw.productName.trim(),
    number: number || null,
    total: total || null,
    hp: Number.isFinite(hp) && hp > 0 ? hp : null,
    type: typeof type === 'string' ? type : null,
    ...(typeof raw.setName === 'string' && raw.setName.trim() ? { setName: raw.setName.trim() } : {}),
    ...attacksOf(raw.customAttributes),
    ...(typeof raw.setId === 'number' ? { groupId: raw.setId } : {}),
    ...(positive(raw.marketPrice) ? { marketPrice: positive(raw.marketPrice)! } : {}),
    ...(positive(raw.lowestPrice) ? { lowestPrice: positive(raw.lowestPrice)! } : {}),
    ...(typeof raw.rarityName === 'string' && raw.rarityName && raw.rarityName !== 'None' ? { rarity: raw.rarityName } : {}),
  };
}

const positive = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null);

/** Имя атаки из «[Colorless][Colorless] Knock Away (20+)<br> Flip a coin…» → «Knock Away». */
export function attackName(text: string): string | null {
  const name = text
    .split(/<br\s*\/?>/i)[0]!
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\([^)]*\)\s*$/, '')
    .trim();
  // «Attack 1» — заглушка: названия атаки у товара нет
  return name && !/^Attack \d$/.test(name) ? name : null;
}

function attacksOf(attributes: RawProduct['customAttributes']): { attacks?: string[] } {
  const names = [attributes?.attack1, attributes?.attack2, attributes?.attack3, attributes?.attack4]
    .map((value) => (typeof value === 'string' ? attackName(value) : null))
    .filter((name): name is string => Boolean(name));
  return names.length > 0 ? { attacks: names } : {};
}

export function tcgplayerImage(productId: number, size: 'low' | 'high'): string {
  return `${CDN}/${productId}_${size === 'high' ? 'in_1000x1000' : '200w'}.jpg`;
}

type RawPage = { totalResults?: number; results?: RawProduct[]; aggregations?: { setName?: Array<{ urlValue?: unknown; value?: unknown }> } };

/** Каталог TCGplayer: японские карты или английские. */
export type TcgplayerLine = 'pokemon-japan' | 'pokemon';

async function request(query: string, setName: string | null, from: number, size: number, line: TcgplayerLine = 'pokemon-japan'): Promise<RawPage | undefined> {
  const body = {
    algorithm: 'sales_synonym_v2',
    from,
    size,
    filters: { term: { productLineName: [line], ...(setName ? { setName: [setName] } : {}) }, range: {}, match: {} },
    listingSearch: {
      context: { cart: {} },
      filters: { term: { sellerStatus: 'Live', channelId: 0 }, range: { quantity: { gte: 1 } }, exclude: { channelExclusion: 0 } },
    },
    context: { cart: {}, shippingCountry: 'US', userProfile: {} },
    settings: { useFuzzySearch: false, didYouMean: {} },
    sort: {},
  };
  const response = await fetch(`${SEARCH}?q=${encodeURIComponent(query)}&isList=false`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`TCGplayer ответил ${response.status}`);
  const json = (await response.json()) as { results?: RawPage[] };
  return json.results?.[0];
}

async function searchPage(query: string, setName: string | null, from: number, line?: TcgplayerLine): Promise<{ total: number; products: TcgplayerProduct[] }> {
  const page = await request(query, setName, from, PAGE, line);
  return {
    total: typeof page?.totalResults === 'number' ? page.totalResults : 0,
    products: (page?.results ?? []).map(productFrom).filter((item): item is TcgplayerProduct => item !== null),
  };
}

/** Дальше выдача не читается: у самого частого имени, Pikachu, 827 английских товаров (23 декабря 2026). */
const MOST = 1500;
const slot = limiter(6);

/**
 * Все товары выдачи: первая страница говорит, сколько их, остальные читаются разом. Одного начала мало: порядок —
 * по продажам, он меняется, и карта, которую не покупают, стоит последней. Страница изредка отвечает 500, поэтому
 * каждая спрашивается до двух раз.
 */
async function allProducts(query: string, setName: string | null, line?: TcgplayerLine): Promise<TcgplayerProduct[]> {
  const read = (from: number) => slot(() => searchPage(query, setName, from, line).catch(() => searchPage(query, setName, from, line)));
  const first = await read(0);
  const rest: number[] = [];
  for (let from = PAGE; from < Math.min(first.total, MOST); from += PAGE) rest.push(from);
  const all = [first, ...(await Promise.all(rest.map(read)))].flatMap(({ products }) => products);
  return [...new Map(all.map((product) => [product.id, product])).values()];
}

/** Все карты сета TCGplayer, кэш на 30 дней (сеты до BW не меняются). */
export function tcgplayerSet(setName: string): Promise<TcgplayerProduct[]> {
  // «set3»: в кэше прежних версий у товаров нет атак и ID сета (по нему берутся цены)
  return cached(`tcgplayer:set3:${setName}`, 30 * DAY, () => allProducts('', setName));
}

/** Японские сеты TCGplayer: urlValue и название («SM12a: TAG TEAM GX: Tag All Stars»). Один запрос, кэш на неделю. */
export function tcgplayerJaSets(): Promise<Array<{ url: string; name: string }>> {
  return cached('tcgplayer:sets', 7 * DAY, async () =>
    ((await request('', null, 0, 1))?.aggregations?.setName ?? []).flatMap((entry) =>
      typeof entry.urlValue === 'string' && typeof entry.value === 'string' ? [{ url: entry.urlValue, name: entry.value }] : [],
    ),
  );
}

/** Сет TCGplayer по коду японского сета: у сетов с BW название начинается с кода («S8b: VMAX Climax»). */
export function setUrlByCode(sets: ReadonlyArray<{ url: string; name: string }>, code: string): string | null {
  const prefix = `${code.trim()}: `;
  return sets.find((set) => set.name.startsWith(prefix))?.url ?? null;
}

/**
 * Сеты TCGplayer, в которых может лежать карта с этим кодом, когда точного кода у них нет: половины
 * сетов BW и XY («BW1a» → «BW1: Black Collection» и «BW1: White Collection», «XY8b» → «XY8-Bb», «XY8-Br»),
 * корейские коды («bw1w», «sm3n», «sm5plus»). Какая половина верная, решает имя карты.
 */
export function setUrlsLike(sets: ReadonlyArray<{ url: string; name: string }>, code: string): string[] {
  const plain = code.trim().replace(/plus$/i, '+').toUpperCase();
  const codeOf = (name: string) => (name.includes(': ') ? name.slice(0, name.indexOf(': ')).toUpperCase() : '');
  const exact = sets.filter((set) => codeOf(set.name) === plain);
  if (exact.length > 0) return exact.map((set) => set.url);
  const base = /^(BW|XY|DP|PT|L|SM|S|SV|CP)\d+/.exec(plain)?.[0];
  if (!base) return [];
  // XY1 у TCGplayer — «XY-Bx» и «XY-By»
  const stem = base === 'XY1' ? 'XY' : base;
  return sets.filter((set) => codeOf(set.name) === base || codeOf(set.name).startsWith(`${stem}-B`)).map((set) => set.url);
}

/**
 * Все товары с этим английским именем во всём каталоге, кэш на неделю. Нужен сканеру (src/lib/catalog.ts,
 * tcgplayerCandidates) и ценам: у Flygon товаров больше сотни, и промо ADV-P 033 на первой странице нет.
 * Имя с номером («Eevee 337/414») поиск понимает не всегда. «findall4»: под «findall3» лежат первые 200 товаров.
 */
export function tcgplayerSearchAll(query: string, line: TcgplayerLine = 'pokemon-japan'): Promise<TcgplayerProduct[]> {
  return cached(`tcgplayer:findall4:${line === 'pokemon' ? 'en:' : ''}${query.toLowerCase()}`, 7 * DAY, () => allProducts(query, null, line));
}

/** Поиск по английскому имени во всём японском каталоге: первая страница, кэш на неделю. */
export function tcgplayerSearch(query: string): Promise<TcgplayerProduct[]> {
  return cached(`tcgplayer:find2:${query.toLowerCase()}`, 7 * DAY, async () => (await searchPage(query, null, 0)).products);
}

/**
 * Есть ли у товара картинка: CDN отвечает 403, если нет. Проверка — GET маленькой картинки (около
 * 12 КБ; её же потом показывает сетка, из кэша браузера): на HEAD CDN не отдаёт CORS, и в браузере
 * такой запрос падает (в Node CORS нет, поэтому живой тест этого не видит; найдено на стенде
 * 22 ноября 2026). Кэш на 30 дней.
 */
export function tcgplayerHasImage(productId: number): Promise<boolean> {
  return cached(`tcgplayer:image:${productId}`, 30 * DAY, async () => {
    const response = await fetch(tcgplayerImage(productId, 'low'));
    return response.ok;
  });
}

type RawDetails = RawProduct & { skus?: Array<{ variant?: unknown }> };

/** Карточка товара по ID: тот же внутренний адрес сайта, что и поиск. */
function rawDetails(productId: number): Promise<RawDetails> {
  return cached(`tcgplayer:details:${productId}`, 7 * DAY, async () => {
    const response = await fetch(`https://mp-search-api.tcgplayer.com/v2/product/${productId}/details`);
    if (!response.ok) throw new Error(`TCGplayer ответил ${response.status}`);
    const { skus, productId: id, productName, setName, sealed, setId, marketPrice, lowestPrice, rarityName, customAttributes } =
      (await response.json()) as RawDetails;
    return { skus: skus?.map(({ variant }) => ({ variant })), productId: id, productName, setName, sealed, setId, marketPrice, lowestPrice, rarityName, customAttributes };
  });
}

/** Товар по ID, если поиск его не отдавал. */
export async function tcgplayerDetails(productId: number): Promise<TcgplayerProduct | null> {
  return productFrom(await rawDetails(productId));
}

/**
 * Печати товара: «1st Edition Holofoil», «Unlimited Holofoil». По ним видно, бывает ли у карты первое
 * издание (у промо — нет).
 */
export async function tcgplayerPrintings(productId: number): Promise<string[]> {
  const { skus } = await rawDetails(productId);
  return [...new Set((skus ?? []).flatMap((sku) => (typeof sku.variant === 'string' ? [sku.variant] : [])))];
}

/** Имя товара без хвоста с номером и пометок в скобках: «Vibrava - 010/019» → «Vibrava», «Flygon ex (Delta Species)» → «Flygon ex». */
export function productBaseName(name: string): string {
  return name
    .replace(/\s+-\s+[\w/-]+$/u, '')
    .replace(/\s*\([^)]*\)/gu, '')
    .trim();
}

const words = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Есть ли в имени товара это слово целиком (вид покемона: «Bulbasaur» в «Dark Bulbasaur»). */
export function nameHasSpecies(productName: string, species: string): boolean {
  const name = ` ${words(productName)} `;
  const wanted = words(species);
  return wanted.length >= 3 && name.includes(` ${wanted} `);
}

/** Что известно о карте TCGdex, чтобы узнать её среди товаров. */
export type ProductWanted = {
  number: string;
  /** Число карт сета, как напечатано после дроби; null — неизвестно */
  total: string | null;
  hp: number | null;
  /** «Pokemon», «Trainer», «Energy» из карточки TCGdex */
  category: string | null;
  /** Английские имена, если есть: имя TCGdex латиницей, перевод, вид покемона по номеру в покедексе */
  englishNames: string[];
  /**
   * Номера двух баз совпадают: сеты до BW из таблицы (знаменатели всех 27 нумерованных сетов сверены).
   * Только тогда тренеру и энергии хватает номера и вида карты; в новых сетах номера секретных
   * карт бывают сдвинуты, и там нужно английское имя.
   */
  trustNumbers?: boolean;
};

export function nameAgrees(product: TcgplayerProduct, names: readonly string[]): boolean {
  const base = productBaseName(product.name);
  return names.some((name) => nameHasSpecies(product.name, name) || namesMatch(base, name) >= 0.8);
}

/**
 * Товары, которые и есть эта карта. Сет уже выбран по таблице; номер и знаменатель должны
 * совпасть (у PMCG и neo номеров нет ни у кого — тогда только имя и HP). Номера без второй
 * приметы мало: у секретных карт номера баз бывают сдвинуты (S8: у TCGdex 128 — энергия огня,
 * у TCGplayer 129). Вторая примета: HP у покемона, вид карты у тренера и энергии или английское имя.
 * Имена TCGdex у старых японских карт — машинный перевод («蝶», «フォークナーのpidgeot»), поэтому
 * HP надёжнее имени.
 */
/**
 * С номерами ли сет: у PMCG и neo номеров нет, но среди товаров бывает одиночка с номером
 * (у neo4 — промо «229»), поэтому решает большинство.
 */
export function isNumberedSet(products: readonly TcgplayerProduct[]): boolean {
  return products.filter((product) => product.number !== null).length * 2 > products.length;
}

export function matchingProducts(products: readonly TcgplayerProduct[], wanted: ProductWanted): TcgplayerProduct[] {
  const numbered = isNumberedSet(products);
  const pool = numbered
    ? products.filter(
        (product) =>
          product.number !== null &&
          sameNumber(product.number, wanted.number) &&
          (!wanted.total || !product.total || normalizeNumber(product.total) === normalizeNumber(wanted.total)),
      )
    : products.filter((product) => product.number === null);
  const category = wanted.category?.toLowerCase() ?? null;
  return pool.filter((product) => {
    if (wanted.hp !== null) {
      if (product.hp !== wanted.hp) return false;
      // Без номера одного HP мало: покемонов с HP 40 в сете много
      return numbered || nameAgrees(product, wanted.englishNames);
    }
    if (wanted.trustNumbers && numbered && category && category !== 'pokemon' && product.type?.toLowerCase().startsWith(category)) return true;
    return nameAgrees(product, wanted.englishNames);
  });
}

/**
 * Карта вне TCGdex (стартовая колода, промо, добавлена как есть): номер и знаменатель как напечатаны
 * («011/019», «134/SV-P») и английское имя, с которого начинается имя товара.
 */
export function matchingPrinted(products: readonly TcgplayerProduct[], wanted: { number: string; total: string; englishName: string }): TcgplayerProduct[] {
  return products.filter(
    (product) =>
      product.number !== null &&
      product.total !== null &&
      sameNumber(product.number, wanted.number) &&
      normalizeNumber(product.total).toUpperCase() === normalizeNumber(wanted.total).toUpperCase() &&
      namesMatch(productBaseName(product.name), wanted.englishName) >= 0.8,
  );
}

/** Первый из подходящих товаров, у которого есть картинка (у первого и обычного издания она одна). */
export async function firstWithImage(products: readonly TcgplayerProduct[]): Promise<TcgplayerProduct | null> {
  for (const product of products.slice(0, 4)) {
    if (await tcgplayerHasImage(product.id).catch(() => false)) return product;
  }
  return null;
}
