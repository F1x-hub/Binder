import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listCard } from '@/lib/set-cards';
import { openAtlas, setAtlasReader } from '@/lib/atlas/load';
import { buyCard, buyShop, knownBuyUrl, productUrl, searchUrl } from '@/lib/buy-link';
import type { ArtCard } from '@/lib/card-art';
import type { TcgdexLanguage } from '@/lib/languages';
import { readAtlas } from '../atlas';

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

});

describe('страница карты из списка расширения', () => {
  beforeAll(() => setAtlasReader(readAtlas));
  afterAll(() => setAtlasReader(() => Promise.reject(new Error('списка нет'))));

  const listed = async (lang: TcgdexLanguage, id: string) => {
    const atlas = (await openAtlas(lang))!;
    return listCard(atlas, atlas.find(id));
  };

  it('товар известен сразу и без сети', async () => {
    expect(knownBuyUrl(await listed('ja', 'tp:612915'))).toBe(productUrl(612915));
    expect(knownBuyUrl(await listed('en', 'sv03-125'))).toMatch(/^https:\/\/www\.tcgplayer\.com\/product\/\d+$/);
  });

  it('карт азиатских изданий на TCGplayer нет, даже если у их японской пары товар есть', async () => {
    expect(knownBuyUrl(await listed('ko', 'SV2a-001'))).toBeNull();
  });

  it('поиску магазина — сет, номер и оба имени; у карты без номера — только имена', async () => {
    expect(buyCard(await listed('ja', 'PCG5-065'))).toMatchObject({ lang: 'ja', set: 'PCG5', number: '065', englishName: 'Vibrava' });
    expect(buyCard({ ...(await listed('ja', 'PCG5-065')), localId: '' })).toEqual({
      lang: 'ja',
      catalog: null,
      set: null,
      number: '',
      name: 'ビブラーバ',
      englishName: 'Vibrava',
    });
  });
});
