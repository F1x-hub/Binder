import { describe, expect, it } from 'vitest';
import { readingsFromLog } from '@/lib/deepseek';
import { kanaVariants, namesMatch } from '@/lib/matching';
import { FIXTURES, PAGES, cardAt } from '../fixtures/scan/pages';

/**
 * Этап чтения на настоящих ответах DeepSeek (фикстуры со стенда .output/stand-real): разбор обоих
 * проходов и их слияние — тот же код, что у сканера. Без модели и без сети. Поиск по этим же
 * чтениям — в tests/live/golden-fixtures.live.test.ts.
 */
for (const fixture of FIXTURES) {
  describe(`${fixture.page}, прогон ${fixture.run}`, () => {
    const cards = readingsFromLog(fixture.firstPass, fixture.secondPass);
    const page = PAGES[fixture.page];

    it('все карты страницы на месте, рубашки нет', () => {
      const expected = page.flat().filter((cell) => cell.mode !== 'back').length;
      expect(cards).toHaveLength(expected);
    });

    page.forEach((line, row) =>
      line.forEach((cell, col) => {
        it(`${row + 1}.${col + 1} ${cell.label}`, () => {
          const card = cardAt(cards, row, col);
          if (cell.mode === 'back') {
            expect(card).toBeNull();
            return;
          }
          expect(card).not.toBeNull();
          // Карту есть по чему найти: имя верно в одном из проходов (второе — в alt), верно после правки
          // одной каны («ソロア» → «ゾロア») или верен номер в покедексе («かがやくりゅーどん», dexId 6)
          const names = [card!.name, card!.alt?.name].filter((name): name is string => Boolean(name));
          const named = names.some((name) =>
            [name, ...kanaVariants(name)].some((variant) => cell.names!.some((wanted) => namesMatch(variant, wanted) >= 0.8)),
          );
          const byDex = [card!.dexId, card!.alt?.dexId].includes(cell.dexId);
          expect(named || byDex, `${names.join(' / ')} dex ${card!.dexId}/${card!.alt?.dexId}`).toBe(true);
          // HP модель читает надёжно — в этом прогоне хотя бы в одном из проходов
          expect([card!.hp, card!.alt?.hp]).toContain(cell.hp);
        });
      }),
    );
  });
}

describe('что показали настоящие ответы', () => {
  it('ゾロア: первый проход читает верно, второй — «ソルロック»; оба чтения остаются', () => {
    for (const fixture of FIXTURES.filter((item) => item.page === 'walking-wake' && ['1', '2'].includes(item.run))) {
      const zorua = cardAt(readingsFromLog(fixture.firstPass, fixture.secondPass), 0, 2)!;
      expect(zorua.name).toBe('ソルロック');
      expect(zorua.alt).toMatchObject({ name: 'ゾロア', hp: 70, type: 'Darkness' });
    }
  });

  it('かがやくリザードン: первый проход ошибается («カイリューex»), второй читает верно', () => {
    const fixture = FIXTURES.find((item) => item.page === 'walking-wake' && item.run === '1')!;
    const charizard = cardAt(readingsFromLog(fixture.firstPass, fixture.secondPass), 0, 1)!;
    expect(charizard.name).toBe('かがやくリザードン');
    expect(charizard.alt?.name).toBe('カイリューex');
  });
});
