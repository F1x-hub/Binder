import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/kv-cache', () => ({
  cached: (_key: string, _ttl: number, load: () => Promise<unknown>) => load(),
  cacheGet: async () => undefined,
  cachePut: async () => undefined,
}));
import { findShopImage, shopQuery } from '@/lib/jp-shops';
import { findOfficialCard } from '@/lib/pokemon-card-jp';
import { tcgplayerSearchAll } from '@/lib/tcgplayer';

/**
 * Карта с частым именем не должна теряться в длинной выдаче. 23 декабря 2026 у Raichu DP21 цена то находилась, то
 * нет: товаров 240, порядок у TCGplayer по продажам, а читались первые 200. У ピカチュウ на pokemon-card.com 9 страниц,
 * у Hareruya2 — 17.
 */
const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => String(body) });
const request = vi.fn();

beforeEach(() => vi.stubGlobal('fetch', request));
afterEach(() => {
  request.mockReset();
  vi.unstubAllGlobals();
});

describe('TCGplayer: выдача читается целиком', () => {
  const product = (index: number) => ({ productId: 1000 + index, productName: 'Raichu', customAttributes: { number: index === 239 ? 'DP21' : `${index}/300` } });
  const answer = (total: number) => (_url: string, init: { body: string }) => {
    const { from, size } = JSON.parse(init.body) as { from: number; size: number };
    const results = Array.from({ length: Math.max(0, Math.min(size, total - from)) }, (_, index) => product(from + index));
    return Promise.resolve(json({ results: [{ totalResults: total, results }] }));
  };

  it('карта на 240-м месте находится, порядок сохраняется', async () => {
    request.mockImplementation(answer(240));
    const found = await tcgplayerSearchAll('Raichu', 'pokemon');
    expect(found.map((item) => item.id)).toEqual(Array.from({ length: 240 }, (_, index) => 1000 + index));
    expect(found.at(-1)!.number).toBe('DP21');
    expect(request).toHaveBeenCalledTimes(5);
  });

  it('страница ответила 500 — спрашивается ещё раз', async () => {
    let failed = false;
    request.mockImplementation((url: string, init: { body: string }) => {
      if (!failed && JSON.parse(init.body).from === 100) {
        failed = true;
        return Promise.resolve(json(null, 500));
      }
      return answer(140)(url, init);
    });
    expect(await tcgplayerSearchAll('Raichu', 'pokemon')).toHaveLength(140);
  });

  it('страница не ответила дважды — это ошибка, а не «карты нет»', async () => {
    request.mockImplementation((url: string, init: { body: string }) => (JSON.parse(init.body).from === 100 ? Promise.resolve(json(null, 500)) : answer(140)(url, init)));
    await expect(tcgplayerSearchAll('Raichu', 'pokemon')).rejects.toThrow('500');
  });
});

describe('официальная японская база', () => {
  const page = (cards: Array<[id: string, folder: string]>) =>
    json({ maxPage: 3, cardList: cards.map(([cardID, folder]) => ({ cardID, cardNameViewText: 'ピカチュウ', cardThumbFile: `/assets/images/card_images/large/${folder}/${cardID}_P_PIKACHIXYUU.jpg` })) });
  const details = (id: string, folder: string, number: string, total: string) =>
    json(`<h1 class="Heading1 mt20">ピカチュウ</h1><span>&nbsp;${number}&nbsp;/&nbsp;${total}&nbsp;</span><img class="fit" src="/assets/images/card_images/large/${folder}/${id}_P_PIKACHIXYUU.jpg">`);
  const serve = (pages: Record<string, unknown>, cards: Record<string, unknown>) => (url: string) => {
    const id = /card\/(\d+)\//.exec(url)?.[1];
    return Promise.resolve(id ? (cards[id] ?? json('')) : pages[new URL(url).searchParams.get('page') ?? '1']);
  };

  it('карта с последней страницы выдачи находится', async () => {
    request.mockImplementation(
      serve({ '1': page([['50629', 'M6a']]), '2': page([['40000', 'SV2a']]), '3': page([['37439', 'S8a']]) }, { '37439': details('37439', 'S8a', '001', '028') }),
    );
    expect(await findOfficialCard({ name: 'ピカチュウ', number: '001', total: '028', setCode: 'S8a' })).toMatchObject({ id: '37439', number: '001' });
  });

  it('у сета XY папка своя: сначала смотрятся карты из похожей', async () => {
    const others = Array.from({ length: 8 }, (_, index): [string, string] => [String(50000 + index), 'SV2a']);
    request.mockImplementation(
      serve({ '1': page(others), '2': page([['31000', 'XY12']]), '3': page([['30000', 'XY1-Bx']]) }, { '30000': details('30000', 'XY1-Bx', '026', '060') }),
    );
    expect(await findOfficialCard({ name: 'ピカチュウ', number: '026', total: '060', setCode: 'XY1' })).toMatchObject({ id: '30000' });
  });
});

describe('японские магазины', () => {
  it('в запросе имя и номер, как в названии товара', () => {
    expect(shopQuery({ name: 'ピカチュウ', number: '1', total: '28' })).toBe('ピカチュウ 001/028');
    expect(shopQuery({ name: 'ナックラーδ-デルタ種', number: '009', total: '024' })).toBe('ナックラー 009/024');
    expect(shopQuery({ name: 'フライゴン', number: '033', total: 'ADV-P' })).toBe('フライゴン 033/ADV-P');
    // Имя в одну букву годится: номер уже делает запрос точным
    expect(shopQuery({ name: 'N', number: '101', total: '101' })).toBe('N 101/101');
    expect(shopQuery({ name: '{超}', number: '101', total: '101' })).toBeNull();
  });

  it('скан ищется по имени с номером', async () => {
    request.mockResolvedValue(json(''));
    expect(await findShopImage({ name: 'ピカチュウ', number: '001', total: '028' })).toBeNull();
    expect(request.mock.calls.map(([url]) => decodeURIComponent(String(url)))).toEqual([
      'https://snkrdunk.com/search?keywords=ピカチュウ 001/028',
      'https://www.hareruya2.com/search?q=ピカチュウ 001/028&type=product',
    ]);
  });
});
