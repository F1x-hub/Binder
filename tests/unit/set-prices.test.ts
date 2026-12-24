import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { productOf } from '@/lib/atlas/listed';
import { atlasNow, openAtlas, setAtlasReader } from '@/lib/atlas/load';
import type { TcgdexLanguage } from '@/lib/languages';
import type { CardPrice } from '@/lib/prices';
import { readAtlas } from '../atlas';

const club = vi.hoisted(() => ({ prices: new Map<string, unknown>(), asked: [] as unknown[] }));
vi.mock('@/lib/db', () => ({ binderDb: () => ({}) }));
vi.mock('@/lib/prices', async (original) => ({
  ...(await original<object>()),
  loadPrices: (_db: unknown, refs: unknown[]) => {
    club.asked.push(refs);
    return Promise.resolve(club.prices);
  },
}));

const { loadSetPrices } = await import('@/lib/set-prices');
const { priceKey } = await import('@/lib/prices');

/** Файлы цен TCGCSV: адрес → товар → рыночная цена. */
const files = new Map<string, Record<number, number>>();
const requests: string[] = [];

beforeAll(async () => {
  setAtlasReader(readAtlas);
  await Promise.all((['en', 'ja', 'ko', 'zh-cn'] as const).map(openAtlas));
  vi.stubGlobal('fetch', (input: string) => {
    requests.push(input);
    const file = files.get(input);
    if (!file) return Promise.resolve(new Response('', { status: 404 }));
    const results = Object.entries(file).flatMap(([id, marketPrice]) =>
      ['Normal', 'Holofoil'].map((subTypeName) => ({ productId: Number(id), subTypeName, marketPrice, midPrice: null, lowPrice: null })),
    );
    return Promise.resolve(new Response(JSON.stringify({ results })));
  });
});
afterAll(() => {
  setAtlasReader(() => Promise.reject(new Error('списка нет')));
  vi.unstubAllGlobals();
});
beforeEach(() => {
  files.clear();
  requests.length = 0;
  club.prices = new Map();
  club.asked.length = 0;
});

async function product(lang: TcgdexLanguage, id: string) {
  const atlas = atlasNow(lang)!;
  return (await productOf(atlas, atlas.find(id)))!;
}
const pricesOf = (lang: TcgdexLanguage, set: string) => {
  const atlas = atlasNow(lang)!;
  return loadSetPrices(atlas, atlas.set(set)!);
};

describe('цены всего сета', () => {
  it('английский сет: один файл на все карты, а второй раз за день — ни одного запроса', async () => {
    const { productId, groupId } = await product('en', 'sv08-057');
    const address = `https://tcgcsv.com/tcgplayer/3/${groupId}/prices`;
    files.set(address, { [productId]: 12.5 });
    const prices = await pricesOf('en', 'sv08');
    expect(prices.get('sv08-057')).toMatchObject({ u: 12.5 });
    expect(prices.has('sv08-001')).toBe(false);
    expect(requests).toEqual([address]);
    await expect(pricesOf('en', 'sv08')).resolves.toBe(prices);
    expect(requests).toHaveLength(1);
  });

  it('корейская карта: своя цена, а где её нет — цена японской пары, и видно, что это ориентир', async () => {
    const pair = await product('ja', 'SV2a-025');
    files.set(`https://tcgcsv.com/tcgplayer/85/${pair.groupId}/prices`, { [pair.productId]: 3 });
    const own: CardPrice = { u: 7, e: null };
    const ko = atlasNow('ko')!;
    const set = ko.set('SV2a')!;
    const idAt = (number: string) => ko.idOf(ko.numbers.findIndex((item, at) => ko.setIndex[at] === set.index && Number(item) === Number(number)));
    club.prices = new Map([[priceKey('ko', idAt('6')), own]]);
    const prices = await pricesOf('ko', 'SV2a');
    expect(prices.get(idAt('6'))).toBe(own);
    expect(prices.get(idAt('25'))).toMatchObject({ u: 3, from: { kind: 'pair' } });
    expect(club.asked).toHaveLength(1);
  });

  it('карты для КНР: своя цена с PikaQian, а без неё — японской печати с тем же рисунком, с «≈»', async () => {
    const [espeon, umbreon] = await Promise.all([product('ja', 'MF-043'), product('ja', 'MF-044')]);
    const address = `https://tcgcsv.com/tcgplayer/85/${espeon.groupId}/prices`;
    files.set(address, { [espeon.productId]: 34.6, [umbreon.productId]: 69.26 });
    club.prices = new Map([[priceKey('zh-cn', '30thSCZSLH-028'), { u: 40, e: null }]]);
    const prices = await pricesOf('zh-cn', '30thSCZSLH');
    expect(prices.get('30thSCZSLH-028')).toEqual({ u: 40, e: null });
    expect(prices.get('30thSCZSLH-029')).toMatchObject({ u: 69.26, from: { kind: 'pair' } });
    expect(requests).toEqual([address]);
  });

  it('источник не ответил — цен нет, а не ошибка на всю страницу', async () => {
    const prices = await pricesOf('en', 'sv07');
    expect(prices.size).toBe(0);
  });
});
