import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCardData, type CardDataDeps, type LateData } from '@/lib/card-data';
import { recordView } from '@/lib/card-view';
import type { OwnedCard } from '@/lib/collection';
import { priceKey, type CardPrice, type CardRef } from '@/lib/prices';

/** Цены карт альбома: сохранённые видны сразу, свежие приходят следом, лишних запросов нет. */
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const card = (cardId: string, setId = cardId.split('-')[0]!): OwnedCard => ({
  docId: cardId,
  cardId,
  catalog: 'en',
  setId,
  lang: 'en',
  count: 1,
  printed: null,
  addedAt: null,
  updatedAt: null,
});
const views = (...cards: OwnedCard[]) => cards.map(recordView);

function store(over: Partial<CardDataDeps> = {}) {
  let disk: Record<string, LateData> | undefined;
  const deps = {
    prices: vi.fn(async () => new Map<string, CardPrice>()),
    versions: vi.fn(async () => new Map<string, CardPrice>()),
    japanese: vi.fn(async () => new Map<string, number>()),
    rate: vi.fn(async () => 1.1),
    product: vi.fn(async () => null),
    group: vi.fn(async () => null),
    find: vi.fn(async () => null),
    facts: vi.fn(async () => null),
    load: vi.fn(async () => disk),
    save: vi.fn(async (entries: Record<string, LateData>) => {
      disk = structuredClone(entries);
    }),
    ...over,
  } satisfies CardDataDeps;
  return { data: createCardData(deps), deps, disk: () => disk, write: (entries: Record<string, LateData>) => (disk = entries) };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-22T10:00:00Z'));
});
afterEach(() => vi.useRealTimers());

const priced = (u: number | null, e: number | null = null) =>
  vi.fn(async (refs: CardRef[]) => new Map(refs.map((ref) => [priceKey(ref.lang!, ref.cardId), { u, e }])));

describe('цены карт альбома', () => {
  it('одна цена спрашивается раз в полчаса, а на следующий день — снова', async () => {
    const prices = priced(5);
    const { data } = store({ prices });
    const one = card('sv03-125');
    await data.refresh(views(one));
    expect(data.get(one)?.price?.u).toBe(5);
    vi.advanceTimersByTime(10 * MINUTE);
    await data.refresh(views(one));
    expect(prices).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(25 * MINUTE);
    await data.refresh(views(one));
    expect(prices).toHaveBeenCalledTimes(2);
    vi.setSystemTime(new Date('2026-12-23T00:00:10Z'));
    await data.refresh(views(one));
    expect(prices).toHaveBeenCalledTimes(3);
  });

  it('запрос — один на сет, а пока он идёт, вторая страница его не повторяет', async () => {
    const prices = priced(5);
    const { data } = store({ prices });
    const cards = views(card('sv03-125'), card('sv03-1'), card('base1-4'));
    await Promise.all([data.refresh(cards), data.refresh(cards)]);
    expect(prices.mock.calls.map(([refs]) => refs.length).sort()).toEqual([1, 2]);
  });

  it('нет цены в долларах: сначала цена сета по товару, и только потом поиск', async () => {
    const group = vi.fn(async (wanted: { name: string }) => (wanted.name === 'sv03-1' ? { usd: 2, kind: 'market' as const, note: 'рынок' } : null));
    const find = vi.fn(async () => ({ usd: 9, kind: 'shop' as const, note: 'магазин' }));
    const { data } = store({ group, find });
    const [cheap, rare] = [card('sv03-1'), card('sv03-2')];
    await data.refresh(views(cheap, rare));
    expect(find).toHaveBeenCalledTimes(1);
    expect(data.get(cheap)?.price).toMatchObject({ u: 2, from: { kind: 'market' } });
    expect(data.get(rare)?.price).toMatchObject({ u: 9, from: { kind: 'shop' } });
  });

  it('цена реверса и новой карты — из цен всего сета, без запроса по карте', async () => {
    const prices = vi.fn(async (refs: CardRef[], ask: boolean) =>
      new Map<string, CardPrice>(refs.filter((ref) => ask || ref.cardId === 'sv03-1').map((ref) => [priceKey(ref.lang, ref.cardId), { u: 1, e: null }])),
    );
    const versions = vi.fn(async () => new Map<string, CardPrice>());
    const group = vi.fn(async (wanted: { name: string; variant?: string }) =>
      wanted.name === 'sv03-3' ? null : { usd: wanted.variant === 'reverse' ? 4 : 3, kind: 'market' as const, note: 'рынок' },
    );
    const { data } = store({ prices, versions, group });
    const known = card('sv03-1');
    const reverse: OwnedCard = { ...card('sv03-1'), docId: 'sv03-1__r', variant: 'reverse' };
    const added = card('sv03-2');
    const unpriced = card('sv03-3');
    await data.refresh(views(known, reverse, added, unpriced));
    expect([known, reverse, added, unpriced].map((one) => data.get(one)?.price?.u)).toEqual([1, 4, 3, 1]);
    expect(versions).not.toHaveBeenCalled();
    // Общий кэш читается раз на сет; по карте база спрошена только о той, которой в ценах сета нет
    expect(prices.mock.calls.map(([refs, ask]) => [refs.map((ref) => ref.cardId), ask])).toEqual([
      [['sv03-1', 'sv03-2', 'sv03-3'], false],
      [['sv03-3'], true],
    ]);
  });

  it('долгий поиск цены в одних сетах не держит остальные', async () => {
    const prices = vi.fn(async (refs: CardRef[]) =>
      new Map<string, CardPrice>(refs.map((ref) => [priceKey(ref.lang, ref.cardId), { u: ref.setId === 'last' ? 5 : null, e: null }])),
    );
    const { data } = store({ prices, find: () => new Promise(() => undefined) });
    const slow = Array.from({ length: 40 }, (_, at) => card(`slow${at}-1`));
    const last = card('last-1');
    void data.refresh(views(...slow, last));
    await vi.advanceTimersByTimeAsync(1);
    expect(data.get(last)?.price?.u).toBe(5);
  });

  it('пока цена ищется, видны евро в долларах по курсу; ориентир их не заменяет', async () => {
    let answer!: (value: null) => void;
    const { data } = store({ prices: priced(null, 10), group: () => new Promise((resolve) => (answer = resolve)) });
    const one = card('sv03-125');
    // Ещё не спросили — ещё и не «не нашлось»
    expect(data.isSearching(one)).toBe(true);
    const done = data.refresh(views(one));
    await vi.advanceTimersByTimeAsync(1);
    expect(data.get(one)?.price).toMatchObject({ u: 11, e: 10 });
    expect(data.isSearching(one)).toBe(true);
    answer(null);
    await done;
    expect(data.isSearching(one)).toBe(false);
    expect(data.get(one)?.price).toMatchObject({ u: 11, e: 10 });
  });

  it('цена в долларах не ждёт ни курса евро, ни цены другой карты', async () => {
    const never = new Promise<never>(() => undefined);
    const { data } = store({
      prices: priced(5),
      rate: () => never,
      versions: () => never,
    });
    const [plain, reverse] = [card('sv03-125'), { ...card('sv03-1'), docId: 'sv03-1__pokeball', version: 'pokeball' }];
    void data.refresh(views(plain, reverse));
    await vi.advanceTimersByTimeAsync(1);
    expect(data.get(plain)?.price?.u).toBe(5);
    expect(data.get(reverse)).toBeUndefined();
  });

  it('источник замолчал — прежняя цена остаётся на месяц, потом уходит', async () => {
    const answers = [5, null, null];
    const { data } = store({ prices: vi.fn(async () => new Map([[priceKey('en', 'sv03-125'), { u: answers.shift() ?? null, e: null }]])) });
    const one = card('sv03-125');
    await data.refresh(views(one));
    const { price } = data.get(one)!;
    vi.advanceTimersByTime(2 * DAY);
    await data.refresh(views(one));
    expect(data.get(one)?.price).toBe(price);
    vi.advanceTimersByTime(40 * DAY);
    await data.refresh(views(one));
    expect(data.get(one)?.price).toBeNull();
  });

  it('цены не ответили — снова через две минуты, а не через полчаса', async () => {
    const prices = vi.fn(async () => Promise.reject(new Error('нет связи')));
    const { data } = store({ prices });
    const one = card('sv03-125');
    await data.refresh(views(one));
    expect(data.get(one)).toMatchObject({ price: null });
    vi.advanceTimersByTime(MINUTE);
    await data.refresh(views(one));
    expect(prices).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(MINUTE);
    await data.refresh(views(one));
    expect(prices).toHaveBeenCalledTimes(2);
  });

  it('та же цена — тот же объект: карту не нужно рисовать заново', async () => {
    const { data } = store({ prices: priced(5) });
    const one = card('sv03-125');
    await data.refresh(views(one));
    const { price } = data.get(one)!;
    vi.advanceTimersByTime(DAY);
    await data.refresh(views(one));
    expect(data.get(one)?.price).toBe(price);
  });

  it('первое издание не показывает общую цену карты, если своей нет', async () => {
    const first = { ...card('PCG5-065'), docId: 'PCG5-065_ja__first', catalog: 'ja' as const, lang: 'ja' as const, version: 'first' };
    const { data } = store({ prices: vi.fn(async () => new Map([[priceKey('ja', 'PCG5-065'), { u: null, e: 4 }]])) });
    await data.refresh(views(first));
    expect(data.get(first)?.price).toBeNull();
  });
});

describe('сохранённая копия', () => {
  it('цены прошлого раза видны сразу, а запись другого окна не теряется', async () => {
    const { data, write, disk } = store({ prices: priced(7) });
    const [mine, theirs] = [card('sv03-125'), card('base1-4')];
    write({ 'sv03-125||||': { price: { u: 5, e: null }, at: Date.now() - DAY, asked: Date.now() - DAY }, 'base1-4||||': { price: { u: 300, e: null }, at: Date.now(), asked: Date.now() } });
    expect(data.ready()).toBe(false);
    await data.restore();
    expect(data.ready()).toBe(true);
    expect(data.get(mine)?.price?.u).toBe(5);
    await data.refresh(views(mine));
    // Пока копия ждала записи, поп-ап записал цену свежее
    write({ ...disk(), 'base1-4||||': { price: { u: 310, e: null }, at: Date.now() + 1, asked: Date.now() + 1 } });
    await vi.advanceTimersByTimeAsync(2000);
    expect(disk()?.['sv03-125||||']?.price?.u).toBe(7);
    expect(disk()?.['base1-4||||']?.price?.u).toBe(310);
    expect(data.get(theirs)?.price?.u).toBe(300);
  });

  it('карты, о которых два месяца не спрашивали, из копии уходят', async () => {
    const { data, write, disk } = store({ prices: priced(7) });
    write({ 'old-1||||': { price: { u: 1, e: null }, at: Date.now() - 61 * DAY, asked: Date.now() - 61 * DAY } });
    await data.restore();
    await data.refresh(views(card('sv03-125')));
    await vi.advanceTimersByTimeAsync(2000);
    expect(Object.keys(disk()!)).toEqual(['sv03-125||||']);
  });
});

describe('карта, которой нет в списке', () => {
  it('сведения из сети запоминаются на неделю, а без скана — на день; вопроса о цене они не заменяют', async () => {
    const facts = vi.fn(async (): Promise<LateData['facts'] | null> => ({ name: 'Pikachu', image: 'https://scan', setEnglish: 'New Set' }));
    const { data } = store({ facts: facts as CardDataDeps['facts'] });
    const one = card('new1-1');
    await data.loadFacts([one]);
    expect(data.get(one)?.facts).toMatchObject({ name: 'Pikachu' });
    expect(data.get(one)?.asked).toBeUndefined();
    vi.advanceTimersByTime(3 * DAY);
    await data.loadFacts([one]);
    expect(facts).toHaveBeenCalledTimes(1);
    facts.mockResolvedValue({ name: 'Pikachu' });
    vi.advanceTimersByTime(5 * DAY);
    await data.loadFacts([one]);
    expect(facts).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(DAY);
    await data.loadFacts([one]);
    expect(facts).toHaveBeenCalledTimes(3);
  });

  it('сеть не ответила — неудача не запоминается', async () => {
    const facts = vi.fn(async () => Promise.reject(new Error('нет связи')));
    const { data } = store({ facts });
    const one = card('new1-1');
    await data.loadFacts([one]);
    await data.loadFacts([one]);
    expect(facts).toHaveBeenCalledTimes(2);
    expect(data.get(one)).toBeUndefined();
  });
});
