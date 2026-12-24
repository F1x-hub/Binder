import { placeOf } from '@/lib/atlas/listed';
import { viewArt, type ArtCard } from '@/lib/card-art';
import type { CardView } from '@/lib/card-view';
import { cached } from '@/lib/kv-cache';
import { catalogFor } from '@/lib/languages';
import { englishNameOf } from '@/lib/limitless';
import { normalizeNumber } from '@/lib/matching';
import { englishProduct, productForVersion } from '@/lib/price-finder';
import { speciesIn } from '@/lib/species-names';
import { tcgplayerMatches, trainerByNumber } from '@/lib/tcgplayer-match';

/**
 * Где купить карту, которой нет в альбоме: страница этой карты на TCGplayer. Товар знает список карт
 * расширения, а если нет — он ищется тем же сопоставлением, что цены и обложки; не нашёлся — поиск TCGplayer
 * по имени и номеру. Корейских, тайваньских, китайских, индонезийских и тайских карт на TCGplayer нет — для них
 * поиск eBay.
 */
export type BuyShop = 'TCGplayer' | 'eBay';

export type BuyLink = {
  url: string;
  shop: BuyShop;
  /** Страница самой карты, а не поиск */
  exact: boolean;
};

const DAY = 24 * 60 * 60 * 1000;

const LANGUAGE_WORDS: Partial<Record<ArtCard['lang'], string>> = {
  ko: 'Korean',
  'zh-tw': 'Traditional Chinese',
  'zh-cn': 'Simplified Chinese',
  id: 'Indonesian',
  th: 'Thai',
};

const latin = (value: string | null | undefined) => (value && /^[\x20-\x7eÀ-ɏ’♀♂]+$/.test(value) ? value : null);

export function buyShop(card: Pick<ArtCard, 'lang'>): BuyShop {
  return card.lang in LANGUAGE_WORDS ? 'eBay' : 'TCGplayer';
}

/** Поиск в магазине: на случай, если страница самой карты не нашлась. */
export function searchUrl(card: ArtCard, englishName: string | null): string {
  const name = englishName ?? latin(card.englishName) ?? latin(card.name) ?? card.name;
  const numbering = card.total && /^\d+$/.test(card.total) && /^\d+$/.test(card.number) ? `${card.number.padStart(3, '0')}/${card.total.padStart(3, '0')}` : card.number;
  if (buyShop(card) === 'eBay') {
    const words = ['Pokemon', name, numbering, LANGUAGE_WORDS[card.lang]].filter(Boolean).join(' ');
    return `https://www.ebay.com/sch/i.html?${new URLSearchParams({ _nkw: words })}`;
  }
  const line = card.lang === 'ja' ? 'pokemon-japan' : 'pokemon';
  return `https://www.tcgplayer.com/search/${line}/product?${new URLSearchParams({ productLineName: line, q: [name, numbering].filter(Boolean).join(' ') })}`;
}

export const productUrl = (productId: number) => `https://www.tcgplayer.com/product/${productId}`;

/** Страница карты, если её товар знает список карт расширения: сразу и без сети. */
export function knownBuyUrl(view: CardView): string | null {
  if (buyShop(view) !== 'TCGplayer') return null;
  const found = placeOf(view);
  const product = found && found.atlas.productOf(found.index);
  return product ? productUrl(product) : null;
}

/** Что о карте знает поиск магазина; у карты без номера — только имя. */
export function buyCard(view: CardView): ArtCard {
  return viewArt(view) ?? { lang: view.lang, catalog: null, set: null, number: '', name: view.name, englishName: view.englishName };
}

async function nameFor(card: ArtCard): Promise<string | null> {
  const known = latin(card.englishName) ?? latin(card.name);
  if (known) return known;
  const translated = card.set && catalogFor(card.lang).tcgdex && card.lang !== 'zh-cn' ? await englishNameOf(card.set, card.number).catch(() => null) : null;
  return translated ?? (await speciesIn(card.name, card.lang).catch(() => null));
}

async function find(card: ArtCard): Promise<BuyLink> {
  const shop = buyShop(card);
  const englishName = await nameFor(card);
  if (shop === 'TCGplayer') {
    const product =
      card.lang === 'ja'
        ? (productForVersion(await tcgplayerMatches({ ...card, englishName }).catch(() => []), null) ?? (await trainerByNumber(card).catch(() => null)))
        : await englishProduct({ ...card, englishName }).catch(() => null);
    if (product) return { url: productUrl(product.id), shop, exact: true };
  }
  return { url: searchUrl(card, englishName), shop, exact: false };
}

/** Ссылка на покупку; найденная страница хранится неделю, поиск — сутки (карта может появиться). */
export async function findBuyLink(card: ArtCard): Promise<BuyLink> {
  const key = `buy:${card.lang}:${card.catalog ?? 'x'}:${card.set ?? ''}:${normalizeNumber(card.number)}:${card.name}`;
  const link = await cached(key, 7 * DAY, () => find(card));
  return link.exact ? link : cached(`${key}:search`, DAY, () => find(card));
}
