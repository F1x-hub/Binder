import { describe, expect, it } from 'vitest';
import { buyCardOf, buyShop, productUrl, searchUrl } from '@/lib/buy-link';
import type { ArtCard } from '@/lib/card-art';

const card = (extra: Partial<ArtCard>): ArtCard => ({ lang: 'ja', catalog: 'ja', set: 'SV2a', number: '001', name: 'フシギダネ', ...extra });

describe('где купить недостающую карту', () => {
  it('японские и западные карты — TCGplayer, остальные азиатские — eBay', () => {
    for (const lang of ['ja', 'en', 'de', 'fr'] as const) expect(buyShop({ lang })).toBe('TCGplayer');
    for (const lang of ['ko', 'zh-tw', 'zh-cn', 'id', 'th'] as const) expect(buyShop({ lang })).toBe('eBay');
  });

  it('поиск TCGplayer: японский или английский каталог, английское имя и номер', () => {
    const url = new URL(searchUrl(card({ total: '165' }), 'Bulbasaur'));
    expect(url.pathname).toBe('/search/pokemon-japan/product');
    expect(url.searchParams.get('q')).toBe('Bulbasaur 001/165');
    const english = new URL(searchUrl(card({ lang: 'en', catalog: 'en', name: "Farfetch'd", number: 'TG05' }), null));
    expect(english.pathname).toBe('/search/pokemon/product');
    expect(english.searchParams.get('q')).toBe("Farfetch'd TG05");
  });

  it('поиск eBay: имя, номер и язык издания', () => {
    const url = new URL(searchUrl(card({ lang: 'zh-tw', catalog: 'zh-tw', name: '妙蛙種子' }), 'Bulbasaur'));
    expect(url.hostname).toBe('www.ebay.com');
    expect(url.searchParams.get('_nkw')).toBe('Pokemon Bulbasaur 001 Traditional Chinese');
  });

  it('страница карты', () => {
    expect(productUrl(611291)).toBe('https://www.tcgplayer.com/product/611291');
  });

  it('карман сета TCGdex — как есть, японского сета вне базы — по коду Limitless', () => {
    const art = card({});
    expect(buyCardOf({ number: '1', name: 'x', art })).toBe(art);
    expect(buyCardOf({ number: '1', name: 'Gastly', limitless: { region: 'jp', set: 'MBG', number: '1' } })).toMatchObject({
      lang: 'ja', catalog: 'ja', cardId: null, set: 'MBG', number: '1', englishName: 'Gastly',
    });
    expect(buyCardOf({ number: '1', name: 'ゴース', limitless: { region: 'jp', set: 'MBG', number: '1' } })!.englishName).toBeNull();
    expect(buyCardOf({ number: '1', name: 'x' })).toBeNull();
  });
});
