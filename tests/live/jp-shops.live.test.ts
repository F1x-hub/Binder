import { describe, expect, it } from 'vitest';
import { findCandidates } from '@/lib/catalog';
import { findShopCover, matchingShopItems, searchHareruya2, searchSnkrdunk } from '@/lib/jp-shops';
import { tcgplayerHasImage } from '@/lib/tcgplayer';
import type { DetectedCard } from '@/lib/matching';

/**
 * Японские магазины на настоящих сайтах: npm run test:live. Карты владельца со страницы Trapinch,
 * которых у TCGplayer нет картинки: ナックラー δ 009/024 и ビブラーバ δ 010/024 колоды «封印!サーナイトex»;
 * плюс フライゴン 011/019 и 033/ADV-P. Под Node картинку SNKRDUNK не вырезать (нет canvas), поэтому
 * скан для показа здесь даёт Hareruya2.
 */
const TIMEOUT = 60_000;

describe('SNKRDUNK', () => {
  for (const [name, number, total, delta] of [
    ['ナックラー', '009', '024', true],
    ['ビブラーバ', '010', '024', true],
    ['フライゴン', '011', '019', false],
    ['フライゴン', '033', 'ADV-P', false],
  ] as const) {
    it(`${name} ${number}/${total}: позиция со своей картинкой`, async () => {
      const [item] = matchingShopItems(await searchSnkrdunk(name), { name, number, total, delta });
      expect(item?.image).toMatch(/^https:\/\/cdn\.snkrdunk\.com\/upload_bg_removed\/[0-9a-f-]+\.webp$/);
      expect((await fetch(item!.image)).status).toBe(200);
    }, TIMEOUT);
  }
});

describe('Hareruya2', () => {
  for (const [name, number, total] of [
    ['ナックラー', '009', '024'],
    ['ビブラーバ', '010', '024'],
  ] as const) {
    it(`${name} ${number}/${total}: картинка с тем же номером в имени файла`, async () => {
      const [item] = matchingShopItems(await searchHareruya2(name), { name, number, total, delta: true });
      expect(item?.image).toContain(`${number}${total}`);
      expect((await fetch(item!.image)).status).toBe(200);
    }, TIMEOUT);
  }

  it('чужой номер не подходит', async () => {
    expect(matchingShopItems(await searchHareruya2('ナックラー'), { name: 'ナックラー', number: '009', total: '068', delta: true })).toEqual([]);
  }, TIMEOUT);
});

describe('кандидаты сканера: TCGplayer и магазины перекрёстно', () => {
  const read = (card: Partial<DetectedCard> & Pick<DetectedCard, 'name'>): DetectedCard => ({
    englishName: null, number: null, total: null, setCode: null, holo: false, language: 'ja', box: null, confidence: 0.4, ...card,
  });

  for (const [name, english, hp, id] of [
    ['ナックラー', 'Trapinch', 40, 611291],
    ['ビブラーバ', 'Vibrava', 70, 611292],
  ] as const) {
    // В ноябре 2026 у этих товаров TCGplayer не было картинки, и скан давал магазин; к декабрю TCGplayer её добавил.
    // Без своей картинки — скан Hareruya2, с ней — CDN TCGplayer (магазин тогда не спрашивается)
    it(`${name} δ HP ${hp}: печать колоды «封印!サーナイトex» (TCGplayer ${id}) — с картинкой TCGplayer или магазина`, async () => {
      const own = await tcgplayerHasImage(id);
      const list = await findCandidates(read({ name, englishName: english, hp, type: 'Psychic' }));
      const found = list.find((item) => item.cardId === `tp:${id}`);
      const ids = list.map((item) => item.cardId).join(' ');
      if (own) expect(found?.image, ids).toMatch(new RegExp(`tcgplayer-cdn\\.tcgplayer\\.com/product/${id}_`));
      else expect(found?.image, ids).toMatch(/hareruya2\.com\/cdn\/shop\/products\/.*\.jpg/);
    }, 120_000);
  }

  it('findShopCover под Node: SNKRDUNK не вырезать — скан Hareruya2', async () => {
    const found = await findShopCover({ name: 'ナックラー', number: '009', total: '024', delta: true });
    expect(found).toMatchObject({ shop: 'hareruya2' });
  }, TIMEOUT);
});
