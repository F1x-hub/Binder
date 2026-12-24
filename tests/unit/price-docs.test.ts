import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { docReader } from '@/lib/price-docs';

/** Документы цен клуба: спрошенные вместе уходят одним запросом, а один и тот же читается один раз. */
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const answer = (ids: string[]) => Promise.resolve(new Map(ids.filter((id) => id !== 'нет').map((id) => [id, { id }])));

describe('docReader', () => {
  it('почти одновременные чтения — один запрос, и на каждый сет одно, сколько бы альбомов его ни спросило', async () => {
    const read = vi.fn(answer);
    const doc = docReader(read);
    const mine = [doc('sv03'), doc('sv08')];
    await vi.advanceTimersByTimeAsync(5);
    const friends = [doc('sv03'), doc('ja_SV2a'), doc('нет')];
    await vi.advanceTimersByTimeAsync(20);
    expect(await Promise.all([...mine, ...friends])).toEqual([{ id: 'sv03' }, { id: 'sv08' }, { id: 'sv03' }, { id: 'ja_SV2a' }, undefined]);
    expect(read.mock.calls).toEqual([[['sv03', 'sv08', 'ja_SV2a', 'нет']]]);
  });

  it('больше тридцати — несколькими запросами сразу', async () => {
    const read = vi.fn(answer);
    const doc = docReader(read);
    const all = Promise.all(Array.from({ length: 70 }, (_, at) => doc(`set${at}`)));
    await vi.advanceTimersByTimeAsync(20);
    expect((await all).length).toBe(70);
    expect(read.mock.calls.map(([ids]) => ids.length)).toEqual([30, 30, 10]);
  });

  it('через десять минут читается снова, а неудача не запоминается', async () => {
    const read = vi.fn(answer);
    const doc = docReader(read);
    void doc('sv03');
    await vi.advanceTimersByTimeAsync(9 * 60_000);
    void doc('sv03');
    await vi.advanceTimersByTimeAsync(20);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    read.mockRejectedValueOnce(new Error('нет связи'));
    const failed = expect(doc('sv03')).rejects.toThrow('нет связи');
    await vi.advanceTimersByTimeAsync(20);
    await failed;
    const again = doc('sv03');
    await vi.advanceTimersByTimeAsync(20);
    expect(await again).toEqual({ id: 'sv03' });
    expect(read).toHaveBeenCalledTimes(3);
  });
});
