import { describe, expect, it } from 'vitest';
import { limitlessSet, limitlessSets } from '@/lib/limitless-set';

describe('сеты Limitless на настоящем сайте', () => {
  it('в общем списке — коды, даты и число карт', async () => {
    const sets = await limitlessSets();
    expect(sets.length).toBeGreaterThan(260);
    expect(sets.find((set) => set.code === 'SV2a')).toEqual({ code: 'SV2a', english: expect.stringMatching(/151/), date: '2023-06-16', count: 210 });
  });

  it('стартовый набор MBG целиком: номера, японские и английские имена, вид', async () => {
    const set = await limitlessSet('MBG');
    expect(set?.cards.length).toBeGreaterThanOrEqual(21);
    expect(set?.cards.find((card) => card.number === '3')).toMatchObject({ name: 'メガゲンガーex', englishName: 'Mega Gengar ex', type: 'Darkness', stage: 'Stage 2' });
  });

  it('сета нет — null', async () => {
    expect(await limitlessSet('ZZZ9')).toBeNull();
  });
});
