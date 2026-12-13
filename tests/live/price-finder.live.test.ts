import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/kv-cache', () => {
  const memory = new Map<string, Promise<unknown>>();
  return {
    cached: (key: string, _ttl: number, load: () => Promise<unknown>) => {
      if (!memory.has(key)) memory.set(key, load().catch((error: unknown) => (memory.delete(key), Promise.reject(error))));
      return memory.get(key)!;
    },
    cacheGet: async () => undefined,
    cachePut: async () => undefined,
  };
});
import { findPrice, type PriceCard } from '@/lib/price-finder';

/**
 * Цены карт, которых нет у TCGdex и JustTCG, на настоящих источниках (src/lib/price-finder.ts): TCGCSV,
 * история продаж TCGplayer, Hareruya2, Yuyu-tei. В расширении запросы идут из Chrome; под Node источники без
 * браузерного User-Agent отвечают 403, поэтому заголовок подставляется здесь.
 */
const realFetch = globalThis.fetch;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
  realFetch(input, { ...init, headers: { ...(init?.headers as Record<string, string>), 'user-agent': UA } })) as typeof fetch;

const deck = (name: string, englishName: string, number: string, total: string, extra: Partial<PriceCard> = {}): PriceCard => ({
  lang: 'ja',
  catalog: null,
  set: null,
  number,
  total,
  name,
  englishName,
  ...extra,
});

const CASES: Array<[string, PriceCard, RegExp]> = [
  ['フライゴン 011/019, 1-е издание', deck('フライゴン', 'Flygon', '011', '019', { variant: 'holo', version: 'first', productId: 612915 }), /^(?:market|sale|condition)$/],
  ['ナックラー δ 009/024, 1-е издание', deck('ナックラー δ-デルタ種', 'Trapinch', '009', '024', { version: 'first', productId: 611291 }), /^market$/],
  ['ビブラーバ δ 010/024, 1-е издание', deck('ビブラーバ δ-デルタ種', 'Vibrava', '010', '024', { version: 'first', productId: 611292 }), /./],
  ['フライゴン 033/ADV-P', deck('フライゴン', 'Flygon', '033', 'ADV-P', { set: 'ADV-P', variant: 'holo', productId: 613602 }), /./],
  ['ビブラバ PCG5-065, Unlimited', { lang: 'ja', catalog: 'ja', cardId: 'PCG5-065', set: 'PCG5', number: '065', total: '86', name: 'ビブラバ', version: 'unlimited' }, /./],
  ['トラピンチ PCG9-035, Unlimited', { lang: 'ja', catalog: 'ja', cardId: 'PCG9-035', set: 'PCG9', number: '035', total: '68', name: 'トラピンチ（デルタ種）', version: 'unlimited' }, /./],
  ['тайваньская S12a-093', { lang: 'zh-tw', catalog: 'zh-tw', cardId: 'S12a-093', set: 'S12a', number: '093', total: '172', name: '狐大盜' }, /^pair$/],
  ['тайская SV2a-077', { lang: 'th', catalog: 'th', cardId: 'SV2a-077', set: 'SV2a', number: '077', total: '165', name: 'โพนีตา' }, /^(?:pair|similar)$/],
  ['английская без цены у TCGdex', { lang: 'en', catalog: 'en', cardId: 'dpp-DP21', set: 'dpp', number: 'DP21', name: 'Raichu' }, /./],
];

describe('цена находится', () => {
  for (const [label, card, kind] of CASES) {
    it(label, { timeout: 90_000, retry: 2 }, async () => {
      const price = await findPrice(card);
      console.log(label, '→', price ? `$${price.usd} ${price.kind}: ${price.note}` : 'нет');
      expect(price?.usd).toBeGreaterThan(0);
      expect(price!.kind).toMatch(kind);
    });
  }

  it('карта с чужим именем и номером — не цена первой попавшейся', { timeout: 60_000 }, async () => {
    expect(await findPrice(deck('ゲンガー', 'Gengar', '999', '019', { englishName: 'Zzyzx' }))).toBeNull();
  });
});
