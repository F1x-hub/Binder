import { expect, it } from 'vitest';
import { limiter } from '@/lib/limiter';

const pause = () => new Promise((resolve) => setTimeout(resolve, 1));

it('не больше max задач сразу, по порядку, и ошибка не занимает место', async () => {
  const inTurn = limiter(3);
  let running = 0;
  let most = 0;
  const started: number[] = [];
  const results = await Promise.allSettled(
    Array.from({ length: 10 }, (_, at) =>
      inTurn(async () => {
        started.push(at);
        most = Math.max(most, ++running);
        await pause();
        running--;
        if (at % 4 === 1) throw new Error(String(at));
        return at;
      }),
    ),
  );
  expect(most).toBe(3);
  expect(started).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  expect(results.filter(({ status }) => status === 'rejected')).toHaveLength(3);
  expect(await inTurn(async () => 'дальше')).toBe('дальше');
});

it('задача, которую ждёт человек, встаёт впереди очереди, но начатые не прерывает', async () => {
  const inTurn = limiter(1);
  const done: string[] = [];
  const task = (name: string, first?: boolean) => inTurn(async () => { await pause(); done.push(name); }, first);
  await Promise.all([task('сет 1'), task('сет 2'), task('сет 3'), task('поиск', true)]);
  expect(done).toEqual(['сет 1', 'поиск', 'сет 2', 'сет 3']);
});
