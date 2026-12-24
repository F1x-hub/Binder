import { describe, expect, it, vi } from 'vitest';

// Кэш в памяти на весь прогон: под Node нет IndexedDB, а прогоны фикстур задают одни и те же запросы
// к TCGdex (без него набор шёл больше 15 минут). Что проверяется, не меняется: ответы — настоящие
vi.mock('@/lib/kv-cache', () => {
  const memory = new Map<string, Promise<unknown>>();
  return {
    cached: (key: string, _ttl: number, load: () => Promise<unknown>) => {
      if (!memory.has(key)) memory.set(key, load().catch((error: unknown) => (memory.delete(key), Promise.reject(error))));
      return memory.get(key)!;
    },
    cacheGet: async () => null,
    cachePut: async () => undefined,
  };
});
import { readingsFromLog } from '@/lib/deepseek';
import { decide } from '@/lib/matching';
import { candidatesOf } from '@/scan/identify';
import { FIXTURES, PAGES, cardAt } from '../fixtures/scan/pages';

/**
 * «Золотой» набор на настоящих ответах DeepSeek: чтения из фикстур (tests/fixtures/scan), поиск,
 * сверка с HP и решение — на настоящем TCGdex и Limitless: npm run test:live. Сходства с фото здесь
 * нет (его проверяет стенд .output/stand-real на самих фото), поэтому ожидание мягче, чем в сканере:
 * нужная печать узнана или есть среди вариантов и по HP не разошлась; карту, которой нет в базах,
 * сканер сам не выбирает. Любая правка сопоставления сначала проходит этот набор.
 *
 * Это запасной путь: сканер ищет в сети, только если списки карт (public/atlas) не открылись или карты в них нет.
 * Списки на тех же чтениях проверяет tests/unit/scan-lists.test.ts, и страница 30th — только там: у китайской
 * базы в сети поиска по имени нет, и по неверно прочитанному номеру она карту не находит.
 */
const TIMEOUT = 90_000;

for (const fixture of FIXTURES.filter(({ page }) => page !== '30th')) {
  describe(`${fixture.page}, прогон ${fixture.run}`, () => {
    const cards = readingsFromLog(fixture.firstPass, fixture.secondPass);
    PAGES[fixture.page].forEach((line, row) =>
      line.forEach((cell, col) => {
        if (cell.mode === 'back') return;
        it(
          `${row + 1}.${col + 1} ${cell.label}`,
          async () => {
            const card = cardAt(cards, row, col)!;
            const list = await candidatesOf(card);
            const decision = decide(list, card.confidence);
            const text = list.map((item) => `${item.cardId} HP${item.hp ?? '?'}${item.statMismatch ? '✗' : ''} ${item.score}`).join('; ');
            if (cell.mode === 'printed') {
              expect(decision.status, text).not.toBe('ready');
              return;
            }
            const accept = new Set(cell.accept);
            if (decision.status === 'ready') {
              expect(accept.has(decision.pick.cardId), text).toBe(true);
              return;
            }
            const found = list.find((item) => accept.has(item.cardId));
            expect(found, text).toBeDefined();
            expect(found!.statMismatch, text).toBeFalsy();
            // Обложка нужна, чтобы печать подняло сходство с фото (стенд) и чтобы её узнал человек
            if (cell.cover) expect(found!.image, `${found!.cardId} без обложки`).toBeTruthy();
            // Столько вариантов сканер покажет и сравнит с фото
            expect(list.indexOf(found!), text).toBeLessThan(20);
          },
          TIMEOUT,
        );
      }),
    );
  });
}
