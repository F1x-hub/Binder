import { toUsdRate } from '@/lib/fx';
import { cleanShopName, shopQuery } from '@/lib/jp-shops';
import { cached } from '@/lib/kv-cache';
import { namesMatch, normalizeNumber, sameNumber } from '@/lib/matching';

/**
 * Цены японских магазинов для карт, которых на TCGplayer почти не продают: старые колоды, промо, сеты до BW.
 * Hareruya2 держит и распроданные позиции с последней ценой и отмечает издание («:1ED», «:再販» — Unlimited);
 * страница поиска до 3 МБ, поэтому спрашивается последней и хранится неделю. Yuyu-tei — с BW, номер и цена без
 * издания. Ищем по имени с номером (shopQuery). Цены в иенах, в доллары — по курсу ЕЦБ (Frankfurter).
 */

const DAY = 24 * 60 * 60 * 1000;

export type ShopOffer = {
  shop: 'Hareruya2' | 'Yuyu-tei';
  name: string;
  delta: boolean;
  number: string;
  /** Число после дроби или код промо («ADV-P»); у Yuyu-tei бывает и «200/100» */
  total: string;
  jpy: number;
  soldOut: boolean;
  /** Издание, если магазин его указал */
  edition: 'first' | 'unlimited' | null;
  /** Зеркальная (реверс) или узор */
  mirror: boolean;
};

const yen = (value: string): number | null => {
  const amount = Number(value.replace(/,/g, ''));
  return Number.isInteger(amount) && amount > 0 ? amount : null;
};

/** Позиции выдачи Hareruya2 с ценой: «ナックラーδ-デルタ種:1ED(C){超}〈035/068〉[P9]» … «¥600». */
export function parseHareruya2Prices(html: string): ShopOffer[] {
  const offers: ShopOffer[] = [];
  for (const match of html.matchAll(/id="title-[^"]*"[^>]*>\s*([^<]*?)〈([^/〉<]+)\/([^〉<]+)〉[^<]*</g)) {
    const [, title, number, total] = match as unknown as [string, string, string, string];
    const from = match.index! + match[0].length;
    const next = html.indexOf('id="title-', from);
    const block = html.slice(from, Math.min(from + 900, next < 0 ? html.length : next));
    const jpy = yen(/class="figure">\s*¥([\d,]+)/.exec(block)?.[1] ?? '');
    if (jpy === null) continue;
    const { name, delta } = cleanShopName(title.replace(/:[^:(（]*ミラー/g, ''));
    // «ポケナビ:フライゴン» — карта колоды, а не сама Flygon: имя до двоеточия и остаётся
    offers.push({
      shop: 'Hareruya2',
      name: name.split(':')[0]!.trim(),
      delta,
      number: number.trim(),
      total: total.trim().toUpperCase(),
      jpy,
      soldOut: block.includes('price--sold-out'),
      edition: /:1ED/.test(title) ? 'first' : /:再販/.test(title) ? 'unlimited' : null,
      mirror: /ミラー/.test(title),
    });
  }
  return offers;
}

/** Позиции выдачи Yuyu-tei: «088/080 AR フライゴン» … «220 円». */
export function parseYuyutei(html: string): ShopOffer[] {
  const offers: ShopOffer[] = [];
  for (const match of html.matchAll(/alt="(\S+) (\S+) ([^"]+)" class="card img-fluid"([\s\S]{0,500}?)([\d,]+)\s*円/g)) {
    const [, numbering, , title, , price] = match as unknown as [string, string, string, string, string, string];
    const [number, total] = numbering.split('/');
    const jpy = yen(price);
    if (!number || !total || jpy === null) continue;
    const { name, delta } = cleanShopName(title);
    offers.push({
      shop: 'Yuyu-tei',
      name,
      delta,
      number,
      total: total.toUpperCase(),
      jpy,
      soldOut: html.slice(Math.max(0, match.index! - 900), match.index!).includes('sold-out'),
      edition: null,
      mirror: /ミラー/.test(title),
    });
  }
  return offers;
}

async function page(url: string): Promise<string> {
  const response = await fetch(url, { headers: { 'accept-language': 'ja' } });
  if (!response.ok) throw new Error(`${new URL(url).host} ответил ${response.status}`);
  return response.text();
}

const hareruya2 = (query: string) =>
  cached(`price:hareruya2:${query}`, 7 * DAY, async () =>
    parseHareruya2Prices(await page(`https://www.hareruya2.com/search?q=${encodeURIComponent(query)}&type=product`)),
  );

const yuyutei = (query: string) =>
  cached(`price:yuyutei:${query}`, 3 * DAY, async () =>
    parseYuyutei(await page(`https://yuyu-tei.jp/sell/poc/s/search?search_word=${encodeURIComponent(query)}`)),
  );

export type OfferWanted = { name: string; number: string; total: string; edition: 'first' | 'unlimited' | null; mirror: boolean };

/** Предложения этой карты: номер, число после дроби, имя; сначала то же издание, потом без указания. */
export function matchingOffers(offers: readonly ShopOffer[], wanted: OfferWanted): ShopOffer[] {
  const { name, delta } = cleanShopName(wanted.name);
  const same = offers.filter(
    (offer) =>
      sameNumber(offer.number, wanted.number) &&
      normalizeNumber(offer.total).toUpperCase() === normalizeNumber(wanted.total).toUpperCase() &&
      offer.mirror === wanted.mirror &&
      // Магазины пишут δ не всегда; номер со знаменателем и так один
      (offer.delta === delta || !delta) &&
      namesMatch(offer.name, name) >= 0.8,
  );
  const rank = (offer: ShopOffer) =>
    (wanted.edition && offer.edition && offer.edition !== wanted.edition ? 4 : 0) + (wanted.edition && !offer.edition ? 1 : 0) + (offer.soldOut ? 2 : 0);
  return [...same].sort((a, b) => rank(a) - rank(b) || a.jpy - b.jpy);
}

/** Цена карты в японских магазинах, в долларах; null — не нашлось ни у кого. */
export async function shopPrice(wanted: OfferWanted): Promise<{ usd: number; offer: ShopOffer } | null> {
  const query = shopQuery(wanted);
  if (!query) return null;
  // Старых карт у Yuyu-tei нет: промо и сеты с буквенным знаменателем — сразу к Hareruya2
  for (const search of [yuyutei, hareruya2]) {
    const [offer] = matchingOffers(await search(query).catch(() => []), wanted);
    if (!offer) continue;
    const usd = Math.round(offer.jpy * (await toUsdRate('JPY')) * 100) / 100;
    return usd > 0 ? { usd, offer } : null;
  }
  return null;
}
