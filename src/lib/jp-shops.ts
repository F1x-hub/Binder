import { cached } from '@/lib/kv-cache';
import { namesMatch, normalizeNumber, sameNumber } from '@/lib/matching';

/**
 * Сканы старых японских карт у японских магазинов: SNKRDUNK (スニダン) и Hareruya2 (晴れる屋2).
 * Нужны там, где у TCGplayer товар без картинки: колода «構築済みデッキ 封印!サーナイトex» (2006)
 * целиком (ナックラー δ 009/024 и ビブラーバ δ 010/024 со страницы владельца), PCG10 World Champions
 * Pack, L1. Исследование — .output/art-sources/report.md, «Старые японские карты — второй круг».
 *
 * Обе площадки читаются HTML-поиском по японскому имени (JSON у SNKRDUNK с Origin расширения
 * отвечает 403, у Hareruya2 подсказки — 417), без CORS: host_permissions в wxt.config.ts. Это страницы
 * магазинов, разметка может поменяться без предупреждения — тогда скана просто нет.
 *
 * Сверка: номер и знаменатель (у промо — номер и промо-код) строго, имя без пометок магазина — через
 * namesMatch от 0.8, признак δ совпадает. HP у магазинов нет: его сверяет TCGplayer (src/lib/catalog.ts).
 */

const DAY = 24 * 60 * 60 * 1000;
const SNKRDUNK = 'https://snkrdunk.com';
const HARERUYA2 = 'https://www.hareruya2.com';

/** Позиция магазина: имя без пометок, δ ли это, номер, знаменатель или промо-код и картинка. */
export type ShopItem = {
  shop: 'snkrdunk' | 'hareruya2';
  name: string;
  delta: boolean;
  number: string;
  /** Знаменатель «024» или промо-код «ADV-P» */
  total: string | null;
  /** Название продукта у SNKRDUNK («構築済みデッキ「封印! サーナイトex」») */
  product: string | null;
  image: string;
};

/** Имя позиции без пометок магазина; δ — отдельным признаком. */
export function cleanShopName(raw: string): { name: string; delta: boolean } {
  const delta = /δ|デルタ種/.test(raw);
  const name = raw
    .replace(/δ-?デルタ種|δ|（デルタ種）|\(デルタ種\)/g, '')
    .replace(/[:：*＊]\s*(?:1ED|再販|ミラー|旧裏)/g, '')
    .replace(/初版|旧裏/g, '')
    .replace(/\([^)]*\)|（[^）]*）|\{[^}]*\}/g, '')
    .replace(/\s+[●◆★☆P]\s*$/u, '')
    .replace(/[●◆★☆]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { name, delta };
}

/**
 * Выдача поиска SNKRDUNK. Плитка: ссылка /apparels/{id} → заголовок «{имя} [:1ED] [{метка} NNN/TTT]({продукт})»
 * (промо — «[ADV-P 033]») → картинка cdn.snkrdunk.com → ссылка следующей плитки. Картинку берём только
 * внутри своей плитки: «последняя картинка перед заголовком» — картинка соседней.
 */
export function parseSnkrdunk(html: string): ShopItem[] {
  const tiles = [...html.matchAll(/https:\/\/snkrdunk\.com\/apparels\/(\d+)/g)].map((match) => ({ id: match[1]!, at: match.index! }));
  const items: ShopItem[] = [];
  const seen = new Set<string>();
  tiles.forEach((tile, index) => {
    if (seen.has(tile.id) || (index > 0 && tiles[index - 1]!.id === tile.id && seen.has(tile.id))) return;
    const end = tiles.slice(index + 1).find((next) => next.id !== tile.id)?.at ?? html.length;
    const chunk = html.slice(tile.at, end);
    const image = /https:\/\/cdn\.snkrdunk\.com\/upload_bg_removed\/[0-9a-f-]+\.webp/.exec(chunk)?.[0];
    const numbered = /([^<>"\\[\]]*?)\s*\[(?:[A-Za-z0-9-]+ )?(\d{3})\/(\d{3})\]\(([^)<"\\]*)\)/.exec(chunk);
    const promo = numbered ? null : /([^<>"\\[\]]*?)\s*\[([A-Za-z]+-P) (\d{3})\]\(([^)<"\\]*)\)/.exec(chunk);
    if (!image || (!numbered && !promo)) return;
    seen.add(tile.id);
    const { name, delta } = cleanShopName(numbered ? numbered[1]! : promo![1]!);
    if (!name) return;
    items.push({
      shop: 'snkrdunk',
      name,
      delta,
      number: numbered ? numbered[2]! : promo![3]!,
      total: numbered ? numbered[3]! : promo![2]!.toUpperCase(),
      product: (numbered ? numbered[4] : promo![4])?.trim() || null,
      image,
    });
  });
  return items;
}

/**
 * Выдача поиска Hareruya2 (Shopify). Заголовок «{имя}[:1ED|:再販|:ミラー]({редкость}){{тип}}〈NNN/TTT〉[код]»,
 * картинка — последний адрес cdn/shop перед ним. В имени файла есть номер со знаменателем («d009024ps-6s»):
 * если его там нет, картинка, скорее всего, соседняя, и позиция отбрасывается.
 */
export function parseHareruya2(html: string): ShopItem[] {
  const items: ShopItem[] = [];
  const seen = new Set<string>();
  for (const match of html.matchAll(/([^<>"\n]*?)〈(\d{3})\/([0-9A-Za-z-]+)〉\[[^\]]+\]/g)) {
    const title = match[0].trim();
    if (seen.has(title)) continue;
    seen.add(title);
    const before = html.slice(Math.max(0, match.index! - 6000), match.index!);
    const file = [...before.matchAll(/\/\/www\.hareruya2\.com\/cdn\/shop\/(?:products|files)\/[^"?\s]+\.(?:jpe?g|png|webp)/g)].at(-1)?.[0];
    if (!file) continue;
    const [number, total] = [match[2]!, match[3]!];
    const digits = `${number}${total}`.toLowerCase().replace(/-/g, '');
    if (!file.toLowerCase().replace(/-/g, '').includes(digits)) continue;
    const { name, delta } = cleanShopName(match[1]!);
    if (!name) continue;
    items.push({ shop: 'hareruya2', name, delta, number, total: total.toUpperCase(), product: null, image: `https:${file}` });
  }
  return items;
}

async function page(url: string): Promise<string> {
  const response = await fetch(url, { headers: { 'accept-language': 'ja' } });
  if (!response.ok) throw new Error(`${new URL(url).host} ответил ${response.status}`);
  return response.text();
}

/** Поиск SNKRDUNK: позиции с номером и картинкой, кэш на 30 дней (старые карты не меняются). */
export function searchSnkrdunk(query: string): Promise<ShopItem[]> {
  return cached(`shop:snkrdunk:${query}`, 30 * DAY, async () => parseSnkrdunk(await page(`${SNKRDUNK}/search?keywords=${encodeURIComponent(query)}`)));
}

/** Поиск Hareruya2 (страница до 3 МБ): кэш на 30 дней. */
export function searchHareruya2(query: string): Promise<ShopItem[]> {
  return cached(`shop:hareruya2:${query}`, 30 * DAY, async () =>
    parseHareruya2(await page(`${HARERUYA2}/search?q=${encodeURIComponent(query)}&type=product`)),
  );
}

/** Какую карту ищем: японское имя, номер и знаменатель (у промо — промо-код), δ ли она, если известно. */
export type ShopWanted = { name: string; number: string; total: string; delta?: boolean | null };

/**
 * Запрос к магазину: имя и номер, как в названии товара («ピカチュウ 001/028», «フライゴン 033/ADV-P»). По одному имени у
 * частых покемонов выдача на десятки страниц (ピカチュウ у Hareruya2 — 17), и нужной карты на первой нет.
 */
export function shopQuery({ name, number, total }: Pick<ShopWanted, 'name' | 'number' | 'total'>): string | null {
  const plain = cleanShopName(name).name;
  const three = (value: string) => (/^\d+$/.test(value) ? normalizeNumber(value).padStart(3, '0') : value);
  return plain ? `${plain} ${three(number)}/${three(total)}` : null;
}

/** Позиции магазина, которые и есть эта карта: номер, знаменатель или промо-код, имя и δ. */
export function matchingShopItems(items: readonly ShopItem[], wanted: ShopWanted): ShopItem[] {
  const total = normalizeNumber(wanted.total).toUpperCase();
  const name = cleanShopName(wanted.name).name;
  return items.filter(
    (item) =>
      sameNumber(item.number, wanted.number) &&
      item.total !== null &&
      normalizeNumber(item.total).toUpperCase() === total &&
      namesMatch(item.name, name) >= 0.8 &&
      (wanted.delta === undefined || wanted.delta === null || item.delta === wanted.delta),
  );
}

/**
 * Скан карты у магазинов: сначала SNKRDUNK (без водяного знака), потом Hareruya2 (бледный водяной знак,
 * зато обычная JPG с CORS). Магазин, который не ответил, пропускается. null — не нашлось ни у кого.
 */
export async function findShopImage(wanted: ShopWanted): Promise<{ image: string; shop: ShopItem['shop'] } | null> {
  const query = shopQuery(wanted);
  if (!query) return null;
  for (const search of [searchSnkrdunk, searchHareruya2]) {
    const items = await search(query).catch(() => []);
    const [item] = matchingShopItems(items, wanted);
    if (item) return { image: item.image, shop: item.shop };
  }
  return null;
}

/**
 * Картинка SNKRDUNK — прозрачный квадрат 1000×1000 с картой посередине. Для показа и сравнения с фото
 * карта вырезается по непрозрачным пикселям и сохраняется WebP шириной до `width` (data URL). Нужен
 * fetch с host_permissions на cdn.snkrdunk.com; без браузера или при ошибке — null.
 */
export async function trimTransparent(url: string, width = 360): Promise<string | null> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null;
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const bitmap = await createImageBitmap(await response.blob());
    const probe = document.createElement('canvas');
    probe.width = bitmap.width;
    probe.height = bitmap.height;
    const context = probe.getContext('2d', { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, probe.width, probe.height);
    let [left, top, right, bottom] = [probe.width, probe.height, -1, -1];
    for (let y = 0; y < probe.height; y += 2) {
      for (let x = 0; x < probe.width; x += 2) {
        if (data[(y * probe.width + x) * 4 + 3]! > 32) {
          if (x < left) left = x;
          if (x > right) right = x;
          if (y < top) top = y;
          if (y > bottom) bottom = y;
        }
      }
    }
    bitmap.close();
    if (right <= left || bottom <= top) return null;
    const [w, h] = [right - left + 1, bottom - top + 1];
    const scale = Math.min(1, width / w);
    const out = document.createElement('canvas');
    out.width = Math.round(w * scale);
    out.height = Math.round(h * scale);
    out.getContext('2d')?.drawImage(probe, left, top, w, h, 0, 0, out.width, out.height);
    const small = out.toDataURL('image/webp', 0.85);
    return small.startsWith('data:image/webp') ? small : null;
  } catch {
    return null;
  }
}

/** Скан для показа: у SNKRDUNK — вырезанная карта (data URL), у Hareruya2 — сам файл, уменьшенный CDN. */
export async function shopCover(found: { image: string; shop: ShopItem['shop'] }): Promise<string | null> {
  return found.shop === 'snkrdunk' ? trimTransparent(found.image) : `${found.image}?width=360`;
}

/**
 * Скан карты у магазинов, готовый к показу и сравнению с фото: low — для миниатюр, high — крупный.
 * SNKRDUNK первым; если его картинку не удалось вырезать (нет доступа к пикселям), — Hareruya2.
 */
export async function findShopCover(wanted: ShopWanted): Promise<{ low: string; high: string; shop: ShopItem['shop'] } | null> {
  const query = shopQuery(wanted);
  if (!query) return null;
  const [item] = matchingShopItems(await searchSnkrdunk(query).catch(() => []), wanted);
  if (item) {
    const cover = await trimTransparent(item.image);
    if (cover) return { low: cover, high: cover, shop: 'snkrdunk' };
  }
  const [backup] = matchingShopItems(await searchHareruya2(query).catch(() => []), wanted);
  return backup ? { low: `${backup.image}?width=360`, high: backup.image, shop: 'hareruya2' } : null;
}
