import { viewArt, type ArtCard } from '@/lib/card-art';
import { FIRST, UNLIMITED, detailedVariant, pickPrintingName } from '@/lib/card-version';
import { catalog, speciesName } from '@/lib/catalog';
import { cnCatalog } from '@/lib/cn-catalog';
import type { Variant } from '@/lib/collection';
import { cacheGet, cachePut } from '@/lib/kv-cache';
import { englishNameOf } from '@/lib/limitless';
import { catalogFor } from '@/lib/languages';
import { namesMatch, normalizeNumber } from '@/lib/matching';
import type { CardPrice, PriceOrigin } from '@/lib/price-refresh';
import type { CardView } from '@/lib/card-view';
import { shopPrice } from '@/lib/shop-prices';
import { setIdOf } from '@/lib/tcgdex';
import { mechanicOf, speciesIn } from '@/lib/species-names';
import { groupQuotes, productSales, TCGPLAYER_JAPAN, type PrintingQuote, type SalesLine } from '@/lib/tcgcsv';
import {
  TCGPLAYER_JA_PROMOS,
  nameHasSpecies,
  productBaseName,
  tcgplayerDetails,
  tcgplayerSearchAll,
  type TcgplayerProduct,
} from '@/lib/tcgplayer';
import { tcgplayerMatches } from '@/lib/tcgplayer-match';

/**
 * Цена карты, которой нет у TCGdex и JustTCG: старые японские сеты и колоды, промо, секретные карты,
 * тайваньские, индонезийские и тайские издания, китайские без цены у PikaQian. Источники по порядку, от
 * настоящего рынка к ориентиру; первый ответивший побеждает, и у цены всегда сказано, откуда она:
 *
 * 1. market — рыночная цена TCGplayer этой версии карты (TCGCSV, раз в сутки);
 * 2. sale — продажи TCGplayer этой версии Near Mint за год;
 * 3. condition — продажи этой версии за год в состоянии Lightly Played;
 * 4. shop — цена в японском магазине (Yuyu-tei, Hareruya2; бывает и последняя перед распродажей);
 * 5. asking — за сколько карту предлагают на TCGplayer (дешевле магазина — вместо него); потом — старые продажи и худшие состояния (condition);
 * 6. edition — цена другого издания или печати этой же карты;
 * 7. pair — цена японской карты: у ko, zh-tw, id, th — с тем же сетом и номером, у zh-cn — с тем же рисунком;
 * 8. similar — та же карта (имя, HP, редкость) из другого сета: ориентир.
 *
 * Найденное хранится в браузере сутки, «не нашлось» — тоже. В общий кэш клуба эти цены не идут.
 */
export type PriceKind = PriceOrigin['kind'];

export type FoundPrice = {
  usd: number;
  kind: PriceKind;
  /** Откуда и что за цена, по-русски: «TCGplayer, продажи Lightly Played» */
  note: string;
  /** Товар TCGplayer: по нему страница карточки берёт историю за год */
  productId?: number;
};

export type PriceCard = ArtCard & {
  variant?: Variant;
  version?: string | null;
  /** Товар TCGplayer, если он уже известен (карта найдена в его каталоге или в списке карт) */
  productId?: number;
  /** Группа товара: вместе с ней цена приходит сразу на весь сет, искать товар не нужно */
  groupId?: number | null;
  /** Каталог товара: 3 — английский, 85 — японский */
  category?: 3 | 85;
};

const DAY = 24 * 60 * 60 * 1000;
/** Меняется, когда меняется порядок или источники: вчерашние «не нашлось» тогда не мешают */
const VERSION = 2;
const CONDITIONS = ['Near Mint', 'Lightly Played', 'Moderately Played', 'Heavily Played', 'Damaged'];
const PATTERN = /\((?:[^)]*pattern|[^)]*ball|[^)]*mirror|jumbo)[^)]*\)/i;

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * Сколько раз источник не ответил. Поиск, во время которого это случилось, не запоминается как «не нашлось»:
 * иначе минута без связи оставляла бы карту без цены на весь день.
 */
let failures = 0;
const miss =
  <T>(instead: T) =>
  (): T => {
    failures++;
    return instead;
  };

/** Издание для магазинов и печатей; узоры и штампы — отдельные товары. */
function editionOf(version: string | null | undefined): 'first' | 'unlimited' | null {
  return version === FIRST ? 'first' : version === UNLIMITED ? 'unlimited' : null;
}

/** Товар нужной версии: узор Master Ball — по пометке в имени, обычная карта — без пометок. */
export function productForVersion(products: readonly TcgplayerProduct[], version: string | null | undefined): TcgplayerProduct | null {
  if (version === 'pokeball' || version === 'masterball' || version === 'energy') {
    const word = version === 'pokeball' ? /pok[eé] ?ball/i : version === 'masterball' ? /master ?ball/i : /energy/i;
    return products.find((product) => word.test(product.name)) ?? null;
  }
  return products.find((product) => !PATTERN.test(product.name)) ?? products[0] ?? null;
}

const names = (lines: ReadonlyArray<{ printing: string }>) => lines.map((line) => line.printing);

/** Печать карты среди печатей товара: нужная версия; null — такой версии у товара нет. */
function printingFor(printings: readonly string[], card: Pick<PriceCard, 'variant' | 'version'>): string | null {
  if (printings.length === 0) return null;
  const edition = editionOf(card.version);
  // Без указанного издания у карт с изданиями первым ищется Unlimited (pickPrintingName)
  const version = edition ?? null;
  const exact = pickPrintingName(printings, card.variant ?? 'normal', version);
  if (exact) return exact;
  // Голо и обычную модель на фото путает: печать с тем же изданием, какая есть
  const other: Variant[] = ['normal', 'holo', 'reverse'];
  for (const variant of other) {
    const found = pickPrintingName(printings, variant, version);
    if (found) return found;
  }
  return null;
}

/** Продажи в лучшем из состояний; fresh — только Near Mint и Lightly Played со сделками за последний год. */
function bestCondition(sales: readonly SalesLine[], printing: string, fresh = false): SalesLine | null {
  const lines = sales.filter((line) => line.printing === printing && (!fresh || line.sold > 0));
  return (fresh ? CONDITIONS.slice(0, 2) : CONDITIONS).map((condition) => lines.find((line) => line.condition === condition)).find(Boolean) ?? null;
}

const printingRu = (printing: string) =>
  printing.replace('1st Edition', '1-е издание').replace('Reverse Holofoil', 'реверс').replace('Holofoil', 'голо').replace('Normal', 'обычная');

const quotesOf = async (groupId: number, productId: number, category: number) =>
  (await groupQuotes(groupId, category).catch(miss<Record<number, PrintingQuote[]>>({})))[productId] ?? [];

/** Узоры и штампы — отдельные товары: товар из списка карт им не подходит. */
const isPlainVersion = (version: string | null | undefined) => !version || editionOf(version) !== null;

/** Товар, известный из списка карт вместе с группой: искать его не нужно. */
const listedOf = (card: PriceCard) =>
  card.productId && card.groupId && isPlainVersion(card.version) ? { id: card.productId, groupId: card.groupId } : null;

/**
 * Рыночная цена карты, у которой товар TCGplayer известен из списка карт: цены всего сета приходят одним запросом,
 * поэтому искать её можно сразу у всех карт. null — товара или рыночной цены нет, дальше ищет findPrice.
 * offers — если продаж не было, самое дешёвое предложение: на странице сета карты по одной не ищутся.
 */
export async function groupPrice(card: PriceCard, { offers = false } = {}): Promise<FoundPrice | null> {
  const product = listedOf(card);
  if (!product) return null;
  const quotes = await quotesOf(product.groupId, product.id, card.category ?? TCGPLAYER_JAPAN);
  const quote = quotes.find((item) => item.printing === printingFor(names(quotes), card));
  const found: FoundPrice | null = quote?.market
    ? { usd: quote.market, kind: 'market', note: 'TCGplayer, рыночная цена', productId: product.id }
    : offers
      ? asking(quotes, card, product.id)
      : null;
  return found && forEdition(card, found);
}

/** Товар другого издания той же карты: у корейских и тайваньских — японский, у европейских — английский. */
function forEdition(card: PriceCard, found: FoundPrice): FoundPrice {
  if (card.lang === 'ja' || card.lang === 'en') return found;
  const pair = card.category === 3 || catalogFor(card.lang).tcgdex === 'en' ? 'английской' : 'японской';
  return { ...found, kind: 'pair', note: `цена ${pair} карты (${found.note})` };
}

/** Цена товара TCGplayer для этой версии карты: рынок, продажи; предложения — отдельно, после магазинов. */
async function productPrice(
  product: { id: number; groupId?: number },
  card: PriceCard,
  category = TCGPLAYER_JAPAN,
): Promise<{ found: FoundPrice | null; quotes: PrintingQuote[]; sales: SalesLine[] }> {
  const quotes = product.groupId ? await quotesOf(product.groupId, product.id, category) : [];
  const wantedQuote = quotes.find((quote) => quote.printing === printingFor(names(quotes), card));
  if (wantedQuote?.market) {
    return { found: { usd: wantedQuote.market, kind: 'market', note: 'TCGplayer, рыночная цена', productId: product.id }, quotes, sales: [] };
  }
  const sales = await productSales(product.id).catch(miss([]));
  const printing = printingFor([...new Set([...names(sales), ...names(quotes)])], card);
  const line = printing ? bestCondition(sales, printing, true) : null;
  return { found: line ? fromSales(line, product.id) : null, quotes, sales };
}

function fromSales(line: SalesLine, productId: number): FoundPrice {
  const mint = line.condition === 'Near Mint' && line.sold > 0;
  const old = line.sold > 0 ? '' : ', сделок за год не было';
  return {
    usd: line.points[0]!.price,
    kind: mint ? 'sale' : 'condition',
    note: mint ? 'TCGplayer, по продажам' : `TCGplayer, по продажам в состоянии ${line.condition}${old}`,
    productId,
  };
}

/** Старые продажи и худшие состояния этой версии: когда нет ни рынка, ни магазина, ни предложений. */
function oldSales(sales: readonly SalesLine[], card: PriceCard, productId: number): FoundPrice | null {
  const printing = printingFor([...new Set(names(sales))], card);
  const line = printing ? bestCondition(sales, printing) : null;
  return line ? fromSales(line, productId) : null;
}

/** Цена предложений: карту продают, но покупок не было. */
function asking(quotes: readonly PrintingQuote[], card: PriceCard, productId: number): FoundPrice | null {
  const quote = quotes.find((item) => item.printing === printingFor(names(quotes), card));
  const usd = quote?.low ?? quote?.mid ?? null;
  return usd === null ? null : { usd, kind: 'asking', note: 'TCGplayer, самое дешёвое предложение: продаж не было', productId };
}

/** Любая другая версия этого же товара: издание или печать, у которой цена есть. */
function otherEdition(quotes: readonly PrintingQuote[], sales: readonly SalesLine[], productId: number): FoundPrice | null {
  const quote = quotes.find((item) => item.market) ?? null;
  if (quote) return { usd: quote.market!, kind: 'edition', note: `TCGplayer, цена другой версии: ${printingRu(quote.printing)}`, productId };
  const line = CONDITIONS.map((condition) => sales.find((item) => item.condition === condition)).find(Boolean);
  if (line) return { usd: line.points[0]!.price, kind: 'edition', note: `TCGplayer, другая версия: ${printingRu(line.printing)}, ${line.condition}`, productId };
  const offered = quotes.find((item) => item.low ?? item.mid);
  return offered ? { usd: (offered.low ?? offered.mid)!, kind: 'edition', note: `TCGplayer, предложение другой версии: ${printingRu(offered.printing)}`, productId } : null;
}

const JAPANESE = /[\p{Script=Katakana}\p{Script=Hiragana}\p{Script=Han}]/u;

async function japaneseProduct(card: PriceCard): Promise<TcgplayerProduct | null> {
  const matches = await tcgplayerMatches(card).catch(miss([]));
  if (!card.productId || !isPlainVersion(card.version)) return productForVersion(matches, card.version);
  return matches.find((item) => item.id === card.productId) ?? (await tcgplayerDetails(card.productId).catch(miss(null)));
}

async function japanesePrice(card: PriceCard): Promise<FoundPrice | null> {
  const product = listedOf(card) ?? (await japaneseProduct(card));
  const market = product ? await productPrice(product, card) : null;
  if (market?.found) return market.found;
  const promo = card.set && TCGPLAYER_JA_PROMOS[card.set.toUpperCase()] ? card.set.toUpperCase() : null;
  const total = promo ?? card.total ?? null;
  if (total && JAPANESE.test(card.name)) {
    const shop = await shopPrice({ name: card.name, number: card.number, total, edition: editionOf(card.version), mirror: card.variant === 'reverse' }).catch(miss(null));
    if (shop) {
      const price: FoundPrice = {
        usd: shop.usd,
        kind: 'shop',
        note: `${shop.offer.shop}, ${shop.offer.soldOut ? 'последняя цена, распродано' : 'цена магазина'}`,
        ...(product ? { productId: product.id } : {}),
      };
      // Если эту же версию сейчас продают дешевле, настоящая цена не выше предложения
      const offer = product && market ? asking(market.quotes, card, product.id) : null;
      return offer && offer.usd < price.usd ? offer : price;
    }
  }
  if (!product || !market) return null;
  const found =
    asking(market.quotes, card, product.id) ?? oldSales(market.sales, card, product.id) ?? otherEdition(market.quotes, market.sales, product.id);
  if (found || !('name' in product)) return found;
  const { marketPrice, lowestPrice } = product;
  if (marketPrice) return { usd: round(marketPrice), kind: 'edition', note: 'TCGplayer, по всем версиям карты', productId: product.id };
  return lowestPrice ? { usd: round(lowestPrice), kind: 'asking', note: 'TCGplayer, самое дешёвое предложение', productId: product.id } : null;
}

/** Товар английской карты: ID из TCGdex, иначе по имени и номеру в английском каталоге TCGplayer. */
export async function englishProduct(card: PriceCard): Promise<TcgplayerProduct | null> {
  const detail = card.cardId ? await catalog.card(card.cardId, 'en').catch(miss(null)) : null;
  const own = detail ? detailedVariant(detail, { variant: card.variant ?? 'normal', version: card.version ?? null }) : null;
  const known = own?.thirdParty?.tcgplayer ?? detail?.variants_detailed?.find((item) => item.thirdParty?.tcgplayer)?.thirdParty?.tcgplayer;
  let product: TcgplayerProduct | null = known ? await tcgplayerDetails(known).catch(miss(null)) : null;
  if (!product) {
    const name = card.englishName ?? card.name;
    const number = normalizeNumber(card.number);
    const found = (await tcgplayerSearchAll(name, 'pokemon').catch(miss([]))).filter(
      (item) =>
        item.number !== null &&
        normalizeNumber(item.number) === number &&
        (!card.total || !item.total || normalizeNumber(item.total) === normalizeNumber(card.total)) &&
        namesMatch(productBaseName(item.name), name) >= 0.8,
    );
    product = found[0] ?? null;
  }
  return product;
}

/** Всё, что о цене товара знает TCGplayer: рынок, продажи, предложения, другие версии. */
async function tcgplayerPrice(product: { id: number; groupId?: number }, card: PriceCard, category: 3 | 85): Promise<FoundPrice | null> {
  const { found, quotes, sales } = await productPrice(product, card, category);
  return found ?? asking(quotes, card, product.id) ?? oldSales(sales, card, product.id) ?? otherEdition(quotes, sales, product.id);
}

/** Английская карта (и европейские издания). */
async function englishPrice(card: PriceCard): Promise<FoundPrice | null> {
  const product = listedOf(card) ?? (await englishProduct(card));
  return product && tcgplayerPrice(product, card, 3);
}

/** Редкости китайских карт → названия редкостей TCGplayer у японских. */
const RARITY: Record<string, RegExp> = {
  C: /^common$/i,
  U: /^uncommon$/i,
  R: /^rare$/i,
  RR: /^double rare$/i,
  RRR: /^triple rare$/i,
  AR: /^art rare$/i,
  SR: /^super rare$/i,
  SAR: /^special art rare$/i,
  UR: /^ultra rare$/i,
  HR: /^hyper rare$/i,
};

/**
 * Та же карта из других японских сетов: имя, HP и редкость. Медиана рыночных цен — чтобы одна
 * редкая печать не задрала ориентир. Нужна китайским картам и всему, что не нашлось иначе.
 */
async function similarPrice(card: PriceCard, hp: number | null, rarity: string | null, dexId: number | null = null): Promise<FoundPrice | null> {
  // Имя целиком, если оно известно; иначе вид покемона (по имени на языке карты или по покедексу) и механика
  const species = card.englishName
    ? null
    : ((await speciesIn(card.name, card.lang).catch(() => null)) ?? (dexId ? await speciesName(dexId).catch(() => null) : null) ?? latinName(card.name));
  const query = card.englishName ?? species;
  if (!query) return null;
  const mechanic = mechanicOf(card.name);
  const fits = (item: TcgplayerProduct) =>
    species
      ? nameHasSpecies(item.name, species.replace(/\s+(?:ex|V|VMAX|VSTAR|GX|EX)$/, '')) && mechanicOf(productBaseName(item.name)) === mechanic
      : namesMatch(productBaseName(item.name), query) >= 0.9;
  const named = (await tcgplayerSearchAll(query).catch(miss([]))).filter((item) => fits(item) && !PATTERN.test(item.name) && (item.marketPrice ?? 0) > 0);
  const sameHp = named.filter((item) => hp === null || item.hp === null || item.hp === hp);
  const all = sameHp.length > 0 ? sameHp : named;
  const wanted = rarity ? RARITY[rarity.toUpperCase().replace(/[^A-Z]/g, '')] : undefined;
  const same = wanted ? all.filter((item) => item.rarity && wanted.test(item.rarity)) : [];
  const pool = (same.length > 0 ? same : all).map((item) => item.marketPrice!).sort((a, b) => a - b);
  // Без редкости — нижняя четверть: дорогих особых печатей у популярных карт больше, чем обычных
  const usd = same.length > 0 ? pool[Math.floor(pool.length / 2)] : pool[Math.floor(pool.length / 4)];
  return usd === undefined ? null : { usd: round(usd), kind: 'similar', note: 'ориентир: та же карта из других японских сетов, TCGplayer' };
}

/** Базовая энергия на любом языке → английское имя: видов покемонов в ней нет, а печатей — сотни. */
const ENERGIES: ReadonlyArray<[RegExp, string]> = [
  [/草|풀/, 'Grass Energy'],
  [/火|炎|불꽃/, 'Fire Energy'],
  [/水|물/, 'Water Energy'],
  [/雷|번개/, 'Lightning Energy'],
  [/超|초/, 'Psychic Energy'],
  [/斗|鬥|闘|격투/, 'Fighting Energy'],
  [/恶|惡|悪|악/, 'Darkness Energy'],
  [/钢|鋼|강철/, 'Metal Energy'],
];

export function energyName(name: string): string | null {
  if (!/(?:基本|기본).*(?:能量|エネルギー|에너지)/.test(name)) return null;
  return ENERGIES.find(([mark]) => mark.test(name))?.[1] ?? null;
}

/**
 * Английское имя карты, у которой его нет: энергия — по знаку, тренер — по другим печатям той же карты
 * (у китайских имя знает PikaQian, у корейских и тайваньских — японская пара в Limitless), у тайских —
 * по той же карте индонезийского издания: номера у них одни, а имена английские.
 */
async function englishByPrints(card: PriceCard): Promise<string | null> {
  const energy = energyName(card.name);
  if (energy) return energy;
  if (card.lang === 'th' && card.cardId) {
    const twin = await catalog.card(card.cardId, 'id').catch(() => null);
    if (twin && latinName(twin.name)) return twin.name;
  }
  if (!card.catalog || (card.lang !== 'zh-cn' && card.lang !== 'ko' && card.lang !== 'zh-tw')) return null;
  const all = card.lang === 'zh-cn' ? cnCatalog.byName(card.name) : catalog.prints(card.name, card.catalog);
  const prints = (await all.catch(() => [])).filter((item) => item.name === card.name && item.id !== card.cardId);
  // Промо имени не знает никто: сначала печати из обычных сетов
  const regular = prints.filter((item) => !/^(?:PROMO|MISSION)/i.test(item.id));
  for (const print of [...regular, ...prints].slice(0, 12)) {
    const name = await (card.lang === 'zh-cn' ? cnCatalog.englishName(print.id) : englishNameOf(setIdOf(print), print.localId)).catch(() => null);
    if (name) return name;
  }
  return null;
}

/** Имя латиницей: у индонезийских карт имена английские. */
function latinName(name: string): string | null {
  return /^[\x20-\x7eé’'.♀♂-]+$/.test(name) && /[A-Za-z]{3}/.test(name) ? name : null;
}

async function search(card: PriceCard): Promise<FoundPrice | null> {
  switch (card.lang) {
    case 'ja': {
      const found = await japanesePrice(card);
      if (found) return found;
      const detail = card.cardId && card.catalog ? await catalog.card(card.cardId, 'ja').catch(miss(null)) : null;
      return similarPrice(card, detail?.hp ?? null, null, detail?.dexId?.[0] ?? null);
    }
    case 'ko':
    case 'zh-tw':
    case 'id':
    case 'th': {
      // Код сета и номер у этих изданий японские: цена японской карты — ориентир
      const englishName = card.englishName ?? (card.set ? await englishNameOf(card.set, card.number).catch(miss(null)) : null);
      const pair = await japanesePrice({ ...card, englishName });
      if (pair) return forEdition(card, pair);
      const detail = card.cardId && card.catalog ? await catalog.card(card.cardId, card.catalog).catch(miss(null)) : null;
      return (
        (await similarPrice({ ...card, englishName }, detail?.hp ?? null, null, detail?.dexId?.[0] ?? null)) ??
        similarPrice({ ...card, englishName: englishName ?? (await englishByPrints(card)) }, detail?.hp ?? null, null)
      );
    }
    case 'zh-cn': {
      // Японская печать с тем же рисунком. В магазинах её не ищем: китайского имени и номера там нет
      const product = listedOf(card);
      const pair = product && (await tcgplayerPrice(product, card, TCGPLAYER_JAPAN));
      if (pair) return forEdition(card, pair);
      const detail = card.cardId ? await catalog.card(card.cardId, 'zh-cn').catch(miss(null)) : null;
      const englishName = card.englishName ?? (card.cardId ? await cnCatalog.englishName(card.cardId).catch(miss(null)) : null);
      const rarity = detail?.rarity ?? null;
      return (
        (await similarPrice({ ...card, englishName }, detail?.hp ?? null, rarity, detail?.dexId?.[0] ?? null)) ??
        similarPrice({ ...card, englishName: englishName ?? (await englishByPrints(card)) }, detail?.hp ?? null, rarity)
      );
    }
    default: {
      const found = await englishPrice(card);
      return found && forEdition(card, found);
    }
  }
}

/** Карта альбома для поиска цены. Похожая карта (язык не узнан) ищется как английская. */
export function priceCardOfView(
  view: Parameters<typeof viewArt>[0] & Pick<CardView, 'variant' | 'version'>,
  product: Pick<PriceCard, 'productId' | 'groupId' | 'category'> | null = null,
): PriceCard {
  const art = viewArt({ ...view, approximate: false });
  return {
    ...(art ?? { lang: view.lang, catalog: view.catalog, cardId: view.cardId, set: view.setId, number: view.localId, name: view.name, englishName: view.englishName }),
    ...(view.approximate ? { lang: 'en' as const } : {}),
    ...(view.variant ? { variant: view.variant } : {}),
    ...(view.version ? { version: view.version } : {}),
    ...product,
  };
}

/**
 * Цена в долларах: у карты, о которой известна только цена Cardmarket, евро пересчитаны по курсу ЕЦБ.
 * Евро остаются рядом (e), курс — в `from.rate`. Нет курса — цена остаётся в евро.
 */
export function inDollars(price: CardPrice | null, rate: number | null): CardPrice | null {
  if (!price || price.u !== null || price.e === null || rate === null) return price;
  return { u: Math.max(round(price.e * rate), 0.01), e: price.e, from: { kind: 'market', note: 'Cardmarket, тренд, из евро по курсу ЕЦБ', rate } };
}

/**
 * Найденная цена поверх известной (известная — до пересчёта евро). Доллары уже есть — они и остаются. Есть
 * только евро Cardmarket — это настоящий рынок, и ориентир (магазин, предложение, пара) его не заменяет.
 */
export function withFound(price: CardPrice | null, found: FoundPrice | null, approximate = false, rate: number | null = null): CardPrice | null {
  if (!found || price?.u != null) return inDollars(price, rate);
  const kind = approximate ? 'similar' : found.kind;
  if (price?.e != null && kind !== 'market' && kind !== 'sale') return inDollars(price, rate);
  const note = approximate ? `цена похожей английской карты (${found.note})` : found.note;
  return { u: found.usd, e: price?.e ?? null, from: { kind, note, ...(found.productId ? { productId: found.productId } : {}) } };
}

/** История продаж товара TCGplayer за год для графика страницы карточки: нужная печать, лучшее состояние. */
export async function salesHistory(productId: number, card: Pick<PriceCard, 'variant' | 'version'>): Promise<Array<{ day: string; usd: number; eur: null }>> {
  const sales = await productSales(productId);
  const printing = printingFor([...new Set(names(sales))], card);
  const line = printing ? bestCondition(sales, printing) : null;
  return (line?.points ?? []).map(({ day, price }) => ({ day, usd: price, eur: null })).sort((a, b) => a.day.localeCompare(b.day));
}

export function priceFinderKey(card: PriceCard, day: string): string {
  const name = card.name.normalize('NFKC').trim().toLowerCase();
  return `found:v${VERSION}:${day}:${card.lang}:${card.catalog ?? 'x'}:${card.set ?? ''}:${normalizeNumber(card.number)}:${card.total ?? ''}:${name}:${card.variant ?? ''}:${card.version ?? ''}:${card.productId ?? ''}`;
}

const running = new Map<string, Promise<FoundPrice | null>>();
/** Поисков сразу: у каждого бывает несколько запросов подряд */
const LIMIT = 3;
let active = 0;
const queue: Array<() => void> = [];

async function slot<T>(task: () => Promise<T>): Promise<T> {
  if (active >= LIMIT) await new Promise<void>((resolve) => queue.push(resolve));
  else active++;
  try {
    return await task();
  } finally {
    const next = queue.shift();
    if (next) next();
    else active--;
  }
}

/** Цена карты вне TCGdex и JustTCG; null — не нашлось нигде. Одинаковые поиски склеиваются. */
export function findPrice(card: PriceCard, today = new Date().toISOString().slice(0, 10)): Promise<FoundPrice | null> {
  if (!card.number && !card.englishName) return Promise.resolve(null);
  const key = priceFinderKey(card, today);
  const known = running.get(key);
  if (known) return known;
  const task = (async () => {
    const stored = await cacheGet<{ price: FoundPrice | null }>(key, DAY);
    if (stored) return stored.price;
    const before = failures;
    const price = await slot(() => search(card));
    if (price || failures === before) void cachePut(key, { price });
    return price;
  })().finally(() => running.delete(key));
  running.set(key, task);
  return task;
}
