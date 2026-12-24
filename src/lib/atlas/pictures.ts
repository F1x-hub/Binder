import { SCAN_LIMITLESS, SCAN_TCGDEX, SCAN_TCGPLAYER, type AtlasCard, type AtlasSet } from '@/lib/atlas/format';
import { cnImageUrl } from '@/lib/cn-catalog';
import type { TcgdexLanguage } from '@/lib/languages';
import { limitlessImage } from '@/lib/limitless';
import { tcgplayerImage } from '@/lib/tcgplayer';

const TCGDEX_ASSETS = 'https://assets.tcgdex.net';

type Pictured = Pick<AtlasCard, 'id' | 'number' | 'scans' | 'path' | 'product'> & { set: Pick<AtlasSet, 'id' | 'serie' | 'limitless'> };

/**
 * Адреса скана карты из списка, лучшие первыми: TCGdex (без размера, его добавляет cardImage), официальная база
 * или выгрузка, Limitless, TCGplayer. Для миниатюр порядок свой: быстрые адреса первыми (pictureUrls в
 * src/lib/tcgdex.ts). Пусто — скана нет, его ищет src/lib/card-art.ts.
 */
export function atlasPictures(card: Pictured, lang: TcgdexLanguage): string[] {
  const { set, scans } = card;
  const found: Array<string | null> = [];
  if (scans & SCAN_TCGDEX && set.serie) {
    found.push(`${TCGDEX_ASSETS}/${lang}/${set.serie}/${set.id}/${card.id.slice(set.id.length + 1)}`);
  }
  if (card.path) found.push(card.path.startsWith('http') ? card.path : cnImageUrl(card.path));
  if (scans & SCAN_LIMITLESS && set.limitless) found.push(limitlessImage({ region: lang === 'en' ? 'en' : 'jp', set: set.limitless, number: card.number }, 'LG'));
  if (scans & SCAN_TCGPLAYER && card.product) found.push(tcgplayerImage(card.product, 'high'));
  return found.filter((url): url is string => url !== null);
}
