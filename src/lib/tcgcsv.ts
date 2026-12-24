import { productFrom, type Product, type RawProduct } from '@/lib/atlas/product';
import { cached } from '@/lib/kv-cache';
import { limiter } from '@/lib/limiter';

/**
 * Цены TCGplayer без ключа и лимитов.
 *
 * TCGCSV (https://tcgcsv.com) раз в сутки выкладывает цены всех сетов TCGplayer: по одному JSON на сет,
 * отдельно по печатям («1st Edition Holofoil», «Unlimited»). Японский каталог — категория 85, английский — 3.
 * Замер 23 ноября 2026: рыночная цена есть у 71 % японских карт, вместе с ценами предложений — у 86 %;
 * у английских — 98 % и 99 %.
 *
 * История продаж одного товара — https://infinite-api.tcgplayer.com/price/history/{ID}/detailed: рыночная
 * цена по печатям и состояниям за год. Это адрес графика на самом tcgplayer.com, он может поменяться без
 * предупреждения; без браузерного User-Agent отвечает 403. Оба без CORS (host_permissions в wxt.config.ts).
 */

const DAY = 24 * 60 * 60 * 1000;
export const TCGPLAYER_JAPAN = 85;

/** Цена одной печати товара: рыночная (по продажам), середина и минимум предложений. */
export type PrintingQuote = { printing: string; market: number | null; mid: number | null; low: number | null };

const money = (value: unknown): number | null => {
  const number = typeof value === 'string' ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) && number > 0 ? Math.round(number * 100) / 100 : null;
};

type RawQuote = { productId?: unknown; subTypeName?: unknown; marketPrice?: unknown; midPrice?: unknown; lowPrice?: unknown };

export function quotesFrom(rows: readonly RawQuote[]): Record<number, PrintingQuote[]> {
  const quotes: Record<number, PrintingQuote[]> = {};
  for (const row of rows) {
    if (typeof row.productId !== 'number' || typeof row.subTypeName !== 'string') continue;
    const quote = { printing: row.subTypeName, market: money(row.marketPrice), mid: money(row.midPrice), low: money(row.lowPrice) };
    if (quote.market !== null || quote.mid !== null || quote.low !== null) (quotes[row.productId] ??= []).push(quote);
  }
  return quotes;
}

/** Ответы этой вкладки за сегодня: цену из одного ответа берут сотни карт, читать его каждый раз из IndexedDB долго. */
const today = new Map<string, Promise<Record<number, PrintingQuote[]>>>();

/** Файлов цен за раз: у большого альбома сетов больше сотни. */
const inTurn = limiter(6);

/** Цены всех карт сета TCGplayer: один запрос в сутки на сет. */
export function groupQuotes(groupId: number, category = TCGPLAYER_JAPAN): Promise<Record<number, PrintingQuote[]>> {
  const key = `${new Date().toISOString().slice(0, 10)}:${category}:${groupId}`;
  const known = today.get(key);
  if (known) return known;
  const task = cached(`tcgcsv:${category}:${groupId}`, DAY, async () => {
    return inTurn(async () => {
      const response = await fetch(`https://tcgcsv.com/tcgplayer/${category}/${groupId}/prices`);
      if (response.status === 404) return {};
      if (!response.ok) throw new Error(`TCGCSV ответил ${response.status}`);
      return quotesFrom(((await response.json()) as { results?: RawQuote[] }).results ?? []);
    });
  });
  today.set(key, task);
  task.catch(() => today.delete(key));
  return task;
}

/** Сет TCGplayer: «M5: Abyss Eye», «ME07: Flowing Fists» с кодом FLO; changed — когда в нём что-то поменялось. */
export type ProductGroup = { id: number; name: string; code: string; published: string | null; changed: number };

/** День выхода. Если его у группы нет, TCGCSV ставит время своей выгрузки: «2026-12-21T20:00:06.34». */
export const publishedOf = (value: string | undefined): string | null => (value?.endsWith('T00:00:00') ? value.slice(0, 10) : null);

async function results<T>(path: string): Promise<T[]> {
  const response = await fetch(`https://tcgcsv.com/tcgplayer/${path}`);
  if (!response.ok) throw new Error(`TCGCSV ответил ${response.status}`);
  return ((await response.json()) as { results?: T[] }).results ?? [];
}

/** Все сеты каталога TCGplayer, один запрос. */
export async function productGroups(category: number): Promise<ProductGroup[]> {
  type Raw = { groupId: number; name: string; abbreviation?: string | null; publishedOn?: string; modifiedOn?: string };
  return (await results<Raw>(`${category}/groups`)).map((raw) => ({
    id: raw.groupId, name: raw.name.trim(), code: raw.abbreviation?.trim() ?? '', published: publishedOf(raw.publishedOn), changed: Date.parse(raw.modifiedOn ?? '') || 0,
  }));
}

/** Карты сета. */
export const groupProducts = async (category: number, groupId: number): Promise<Product[]> =>
  (await results<RawProduct>(`${category}/${groupId}/products`)).flatMap((raw) => productFrom(raw) ?? []);

/** Продажи одной печати в одном состоянии: точки «день — рыночная цена», от новых к старым. */
export type SalesLine = { printing: string; condition: string; sold: number; points: Array<{ day: string; price: number }> };

type RawHistory = {
  result?: Array<{
    variant?: unknown;
    condition?: unknown;
    totalQuantitySold?: unknown;
    buckets?: Array<{ marketPrice?: unknown; bucketStartDate?: unknown }>;
  }>;
};

export function salesFrom(body: RawHistory): SalesLine[] {
  return (body.result ?? []).flatMap((line): SalesLine[] => {
    if (typeof line.variant !== 'string' || typeof line.condition !== 'string') return [];
    const points = (line.buckets ?? []).flatMap((bucket) => {
      const price = money(bucket.marketPrice);
      return price !== null && typeof bucket.bucketStartDate === 'string' ? [{ day: bucket.bucketStartDate.slice(0, 10), price }] : [];
    });
    return points.length > 0 ? [{ printing: line.variant, condition: line.condition, sold: Number(line.totalQuantitySold) || 0, points }] : [];
  });
}

/** Продажи товара за год, по печатям и состояниям: один запрос в сутки на карту. */
export function productSales(productId: number): Promise<SalesLine[]> {
  return cached(`tcgplayer:sales:${productId}`, DAY, async () => {
    const response = await fetch(`https://infinite-api.tcgplayer.com/price/history/${productId}/detailed?range=annual`);
    if (response.status === 404) return [];
    if (!response.ok) throw new Error(`TCGplayer ответил ${response.status}`);
    return salesFrom((await response.json()) as RawHistory);
  });
}
