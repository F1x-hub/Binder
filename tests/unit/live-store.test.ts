import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveStore, NotLiveError, joinBy, once, sameData, type LiveSource, type Problem } from '@/lib/live-store';
import { loadedOf } from '@/lib/useClub';

type Item = { id: string; count: number };

/** Firestore в тесте: сколько раз открыли подписку, и ответы, которые шлёт тест. */
function fakeSource(options: Partial<LiveSource<Item[]>> = {}) {
  const opened: Array<{ key: string; next: (value: Item[], cached?: boolean) => void; fail: (problem: Problem) => void; closed: boolean }> = [];
  const source: LiveSource<Item[]> = {
    listen: (key, next, fail) => {
      const subscription = { key, next: (value: Item[], cached = false) => next(value, cached), fail, closed: false };
      opened.push(subscription);
      return () => {
        subscription.closed = true;
      };
    },
    join: (before, next) => joinBy(before, next, (item) => item.id),
    ...options,
  };
  return { source, opened, last: () => opened.at(-1)! };
}

const item = (id: string, count = 1): Item => ({ id, count });
const offline: Problem = { message: 'нет связи с базой', code: 'unavailable' };

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('LiveStore: что видит экран', () => {
  it('сначала копия с прошлого раза, потом данные с сервера', async () => {
    const { source, last } = fakeSource({ saved: () => Promise.resolve([item('a')]) });
    const store = new LiveStore(source);
    const seen = vi.fn();
    expect(store.now('me')).toEqual({ status: 'loading' });
    store.subscribe('me', seen);
    await vi.advanceTimersByTimeAsync(0);
    expect(store.now('me')).toEqual({ status: 'ready', value: [item('a')], live: false, problem: null });
    last().next([item('a'), item('b')]);
    expect(store.now('me')).toEqual({ status: 'ready', value: [item('a'), item('b')], live: true, problem: null });
    expect(seen).toHaveBeenCalledTimes(2);
  });

  it('копия, которую прочитали позже ответа сервера, его не перебивает', async () => {
    let restore = (_value: Item[]) => {};
    const { source, last } = fakeSource({ saved: () => new Promise((resolve) => (restore = resolve)) });
    const store = new LiveStore(source);
    store.subscribe('me', () => undefined);
    last().next([item('new')]);
    restore([item('old')]);
    await vi.advanceTimersByTimeAsync(0);
    expect(store.now('me')).toMatchObject({ value: [item('new')], live: true });
  });

  it('копия, которая есть сразу, видна с первого вопроса', () => {
    const store = new LiveStore(fakeSource({ saved: () => [item('a')] }).source);
    expect(store.now('me')).toMatchObject({ status: 'ready', value: [item('a')], live: false });
  });

  it('без связи пустой ответ из памяти Firestore — не пустой альбом: остаётся копия, и сказано почему', () => {
    const { source, last } = fakeSource({ saved: () => [item('a')] });
    const store = new LiveStore(source);
    store.subscribe('me', () => undefined);
    last().next([], true);
    expect(store.now('me')).toEqual({ status: 'ready', value: [item('a')], live: false, problem: offline });
    // Связь появилась: данные пришли по той же подписке
    last().next([item('b')]);
    expect(store.now('me')).toEqual({ status: 'ready', value: [item('b')], live: true, problem: null });
  });

  it('без связи и без копии — ошибка, а не «пусто»', () => {
    const { source, last } = fakeSource();
    const store = new LiveStore(source);
    store.subscribe('me', () => undefined);
    last().next([], true);
    expect(store.now('me')).toEqual({ status: 'error', problem: offline });
  });

  it('связь пропала уже после ответа сервера: свои записи видны и без неё', () => {
    const { source, last } = fakeSource();
    const store = new LiveStore(source);
    store.subscribe('me', () => undefined);
    last().next([item('a')]);
    last().next([item('a', 2)], true);
    expect(store.now('me')).toMatchObject({ status: 'ready', value: [item('a', 2)], live: true });
  });

  it('отказ базы оставляет копию и называет причину; «Обновить» открывает подписку заново', () => {
    const { source, opened, last } = fakeSource({ saved: () => [item('a')] });
    const store = new LiveStore(source);
    store.subscribe('me', () => undefined);
    const denied = { message: 'Missing or insufficient permissions.', code: 'permission-denied' };
    last().fail(denied);
    expect(store.now('me')).toEqual({ status: 'ready', value: [item('a')], live: false, problem: denied });
    store.retry('me');
    expect(opened).toHaveLength(2);
    expect(store.now('me')).toMatchObject({ value: [item('a')], problem: null });
    last().next([item('a')]);
    expect(store.now('me')).toMatchObject({ value: [item('a')], live: true, problem: null });
  });

  it('отказ без копии — ошибка, а «Обновить» возвращает загрузку', () => {
    const { source, last } = fakeSource();
    const store = new LiveStore(source);
    store.subscribe('me', () => undefined);
    last().fail({ message: 'boom' });
    expect(store.now('me')).toEqual({ status: 'error', problem: { message: 'boom' } });
    store.retry('me');
    expect(store.now('me')).toEqual({ status: 'loading' });
  });

  it('отказ прямо во время подписки не оставляет её «открытой»: следующий экран пробует снова', () => {
    let tries = 0;
    const store = new LiveStore<Item[]>({
      listen: (_key, _next, fail) => {
        tries++;
        fail({ message: 'boom' });
        return () => undefined;
      },
    });
    store.subscribe('me', () => undefined);
    store.subscribe('me', () => undefined);
    expect(tries).toBe(2);
  });

  it('подписка одна на страницу и переживает смену экранов', () => {
    const { source, opened } = fakeSource();
    const store = new LiveStore(source);
    const first = store.subscribe('me', () => undefined);
    store.subscribe('me', () => undefined)();
    first();
    store.subscribe('me', () => undefined);
    expect(opened).toHaveLength(1);
    expect(opened[0]!.closed).toBe(false);
  });

  it('тот же ответ не перерисовывает экран, а у неизменных карт остаются прежние объекты', () => {
    const { source, last } = fakeSource();
    const store = new LiveStore(source);
    const seen = vi.fn();
    store.subscribe('me', seen);
    last().next([item('a'), item('b')]);
    const before = store.now('me');
    last().next([item('a'), item('b')]);
    expect(store.now('me')).toBe(before);
    expect(seen).toHaveBeenCalledTimes(1);
    last().next([item('a'), item('b', 2)]);
    const [oldA] = (before as { value: Item[] }).value;
    const [newA, newB] = (store.now('me') as { value: Item[] }).value;
    expect(newA).toBe(oldA);
    expect(newB).toEqual(item('b', 2));
  });
});

describe('LiveStore: копия в браузере', () => {
  it('несколько изменений подряд сохраняются один раз, последним состоянием', async () => {
    const save = vi.fn();
    const { source, last } = fakeSource({ save, saveAfter: 300 });
    const store = new LiveStore(source);
    store.subscribe('me', () => undefined);
    last().next([item('a')]);
    last().next([item('a', 2)]);
    last().next([item('a', 3)]);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith('me', [item('a', 3)]);
  });

  it('без отсрочки копия пишется сразу; совпало с ней — не пишется вовсе', () => {
    const save = vi.fn();
    const { source, last } = fakeSource({ save, saved: () => [item('a')] });
    const store = new LiveStore(source);
    store.subscribe('me', () => undefined);
    last().next([item('a')]);
    expect(save).not.toHaveBeenCalled();
    last().next([]);
    expect(save).toHaveBeenCalledWith('me', []);
  });

  it('выход закрывает подписки, стирает копии и отменяет отложенное сохранение', async () => {
    const save = vi.fn();
    const drop = vi.fn();
    const { source, opened, last } = fakeSource({ save, saveAfter: 300, drop });
    const store = new LiveStore(source);
    store.subscribe('me', () => undefined);
    last().next([item('a')]);
    store.forget();
    await vi.advanceTimersByTimeAsync(1000);
    expect(opened[0]!.closed).toBe(true);
    expect(drop).toHaveBeenCalledWith('me');
    expect(save).not.toHaveBeenCalled();
    expect(store.now('me')).toEqual({ status: 'loading' });
  });
});

describe('LiveStore: запись', () => {
  it('fresh ждёт сервер, а не отдаёт копию', async () => {
    const { source, last } = fakeSource({ saved: () => [item('old')] });
    const store = new LiveStore(source);
    const fresh = store.fresh('me');
    last().next([item('new')]);
    await expect(fresh).resolves.toEqual([item('new')]);
    await expect(store.fresh('me')).resolves.toEqual([item('new')]);
  });

  it('без связи запись отказывает сразу, с причиной', async () => {
    const { source, last } = fakeSource({ saved: () => [item('old')] });
    const store = new LiveStore(source);
    store.subscribe('me', () => undefined);
    last().next([], true);
    const task = vi.fn();
    await expect(store.write('me', task)).rejects.toMatchObject({ name: 'NotLiveError', code: 'unavailable' });
    expect(task).not.toHaveBeenCalled();
  });

  it('если сервер молчит, запись ждёт десять секунд', async () => {
    const store = new LiveStore(fakeSource({ saved: () => [item('old')] }).source);
    const failure = store.fresh('me').catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(9_999);
    let settled = false;
    void failure.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await failure).toBeInstanceOf(NotLiveError);
  });

  it('два быстрых «+» дают две копии: второе решает по данным, где первое уже видно', async () => {
    const { source, last } = fakeSource();
    const store = new LiveStore(source);
    store.subscribe('me', () => undefined);
    last().next([]);
    // Как Firestore: запись видна сразу, а сервер подтверждает её позже
    const add = (cards: Item[]) => {
      const known = cards.find(({ id }) => id === 'a');
      setTimeout(() => last().next([item('a', (known?.count ?? 0) + 1)]), 0);
      return new Promise<string>((resolve) => setTimeout(() => resolve(known ? 'копия' : 'новая'), 500));
    };
    const both = Promise.all([store.write('me', add), store.write('me', add)]);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(both).resolves.toEqual(['новая', 'копия']);
    expect(store.now('me')).toMatchObject({ value: [item('a', 2)] });
  });

  it('следующая запись не ждёт ответа сервера на предыдущую', async () => {
    const { source, last } = fakeSource();
    const store = new LiveStore(source);
    store.subscribe('me', () => undefined);
    last().next([]);
    const started: number[] = [];
    const slow = (n: number) => () => {
      started.push(n);
      setTimeout(() => last().next([item(`a${n}`)]), 0);
      return new Promise<void>((resolve) => setTimeout(resolve, 60_000));
    };
    void store.write('me', slow(1));
    void store.write('me', slow(2));
    await vi.advanceTimersByTimeAsync(10);
    expect(started).toEqual([1, 2]);
  });

  it('запись, которая ничего не меняет на экране, держит очередь не дольше секунды', async () => {
    const { source, last } = fakeSource();
    const store = new LiveStore(source);
    store.subscribe('me', () => undefined);
    last().next([]);
    const second = vi.fn(async () => undefined);
    void store.write('me', () => new Promise(() => undefined));
    void store.write('me', second);
    await vi.advanceTimersByTimeAsync(999);
    expect(second).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('неудача одной записи не мешает следующей', async () => {
    const { source, last } = fakeSource();
    const store = new LiveStore(source);
    store.subscribe('me', () => undefined);
    last().next([]);
    const failed = store.write('me', () => Promise.reject(new Error('boom')));
    const next = store.write('me', () => Promise.resolve('готово'));
    await expect(failed).rejects.toThrow('boom');
    await expect(next).resolves.toBe('готово');
  });
});

describe('LiveStore: данные, которые читаются запросом', () => {
  const minute = 60_000;

  it('пока данные свежие, новый экран их не перечитывает; устарели — читает, а прежние остаются на экране', async () => {
    const load = vi.fn((_key: string) => Promise.resolve([item('a', load.mock.calls.length)]));
    const store = new LiveStore<Item[]>({ listen: once(load) });
    store.subscribe('nika', () => undefined, minute);
    await vi.advanceTimersByTimeAsync(0);
    expect(store.now('nika')).toMatchObject({ value: [item('a', 1)], live: true });
    await vi.advanceTimersByTimeAsync(minute);
    store.subscribe('nika', () => undefined, minute);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    store.subscribe('nika', () => undefined, minute);
    // Второй экран, открытый тут же, того же не спрашивает
    store.subscribe('nika', () => undefined, minute);
    expect(load).toHaveBeenCalledTimes(2);
    expect(store.now('nika')).toMatchObject({ value: [item('a', 1)] });
    await vi.advanceTimersByTimeAsync(0);
    expect(store.now('nika')).toMatchObject({ value: [item('a', 2)], problem: null });
  });

  it('обновить не вышло — остаётся то, что было, с пометкой; следующий экран пробует снова', async () => {
    let online = true;
    const load = vi.fn(() => (online ? Promise.resolve([item('a')]) : Promise.reject(Object.assign(new Error('offline'), { code: 'unavailable' }))));
    const store = new LiveStore<Item[]>({ listen: once(load) });
    store.subscribe('nika', () => undefined, 0);
    await vi.advanceTimersByTimeAsync(1);
    online = false;
    store.subscribe('nika', () => undefined, 0);
    await vi.advanceTimersByTimeAsync(0);
    expect(loadedOf(store.now('nika'))).toEqual({ status: 'ready', value: [item('a')], stale: true });
    online = true;
    store.subscribe('nika', () => undefined, 0);
    await vi.advanceTimersByTimeAsync(0);
    expect(loadedOf(store.now('nika'))).toEqual({ status: 'ready', value: [item('a')], stale: false });
  });

  it('первый раз и без связи — ошибка по-русски', async () => {
    const store = new LiveStore<Item[]>({ listen: once(() => Promise.reject(Object.assign(new Error('nope'), { code: 'permission-denied' }))) });
    expect(loadedOf(store.now('nika'))).toEqual({ status: 'loading' });
    store.subscribe('nika', () => undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(loadedOf(store.now('nika'))).toEqual({ status: 'error', message: expect.stringContaining('Нет доступа') as string });
  });

  it('ответ, который опоздал к «Обновить», ничего не меняет', async () => {
    const answers: Array<(value: Item[]) => void> = [];
    const store = new LiveStore<Item[]>({ listen: once(() => new Promise((resolve) => answers.push(resolve))) });
    store.subscribe('nika', () => undefined);
    store.retry('nika');
    answers[1]!([item('new')]);
    await vi.advanceTimersByTimeAsync(0);
    answers[0]!([item('old')]);
    await vi.advanceTimersByTimeAsync(0);
    expect(store.now('nika')).toMatchObject({ value: [item('new')] });
  });
});

describe('sameData и joinBy', () => {
  const stamp = (seconds: number, nanoseconds = 0) => Object.assign(Object.create({ toMillis: () => seconds * 1000 }), { seconds, nanoseconds }) as object;

  it('отметки времени сравниваются по значению, вложенные поля — тоже', () => {
    expect(sameData({ at: stamp(5), printed: { name: 'a' } }, { at: stamp(5), printed: { name: 'a' } })).toBe(true);
    expect(sameData({ at: stamp(5) }, { at: stamp(6) })).toBe(false);
    expect(sameData({ at: null }, { at: stamp(6) })).toBe(false);
    expect(sameData({ printed: { name: 'a' } }, { printed: { name: 'b' } })).toBe(false);
    expect(sameData({ a: 1 }, { a: 1, b: undefined })).toBe(false);
  });

  it('порядок или состав поменялись — новый список, но карты прежние', () => {
    const before = [item('a'), item('b')];
    expect(joinBy(before, [item('a'), item('b')], ({ id }) => id)).toBe(before);
    const turned = joinBy(before, [item('b'), item('a')], ({ id }) => id);
    expect(turned).not.toBe(before);
    expect(turned[0]).toBe(before[1]);
    expect(joinBy(before, [item('a')], ({ id }) => id)).toEqual([item('a')]);
  });
});
