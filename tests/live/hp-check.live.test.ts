import { describe, expect, it } from 'vitest';
import { findByStats, findCandidates } from '@/lib/catalog';
import { decide, type DetectedCard } from '@/lib/matching';
import { misreadNote, nameMisread } from '@/scan/identify';

/**
 * Страницы биндера владельца, настоящий скан 22 ноября 2026: npm run test:live.
 * ゾロア (SV6a-072: HP 70, тьма, художник REND) прочитана как «ソルロック» без номера, а
 * フライゴン эпохи ex (HP 100, голо) — как «フライゴン 011/019». Сверка с HP из TCGdex должна
 * сказать, что печати не те, а поиск по HP и типу — найти ゾロア.
 */
const read = (card: Partial<DetectedCard>): DetectedCard => ({
  name: 'ソルロック',
  englishName: 'Solrock',
  number: null,
  total: null,
  setCode: null,
  holo: false,
  language: 'ja',
  box: null,
  confidence: 0.4,
  ...card,
});

describe('сверка с HP на настоящем TCGdex', () => {
  it('ゾロア, прочитанная как «ソルロック» (HP 70, тьма): все печати Solrock не те, поиск по HP, типу и художнику находит SV6a-072', async () => {
    const zorua = read({ hp: 70, type: 'Darkness', dexId: 338, illustrator: 'REND' });
    const candidates = await findCandidates(zorua);
    const list = candidates.map((card) => `${card.cardId} ${card.name} HP${card.hp}`).join('; ');
    expect(candidates.length, list).toBeGreaterThan(0);
    // Другой HP — другая карта; старая ソロック с HP 70 расходится только по типу (минус к оценке)
    expect(candidates.every((card) => card.statMismatch || card.typeMismatch), list).toBe(true);
    expect(nameMisread(zorua, candidates)).toBe(true);
    expect(misreadNote(zorua, candidates)).toMatch(/^На карте HP 70, тип «тьма», а у печатей «ソルロック» — HP 110/);
    const byStats = await findByStats(zorua);
    expect(byStats.map((card) => card.cardId)).toContain('SV6a-072');
    // С художником их несколько, а не 150
    expect(byStats.length).toBeLessThan(20);
  });

  it('без художника поиск по HP и типу тоже содержит SV6a-072 (до 60 карт со сканом)', async () => {
    const byStats = await findByStats(read({ hp: 70, type: 'Darkness' }));
    expect(byStats.map((card) => card.cardId)).toContain('SV6a-072');
    expect(byStats.length).toBeLessThanOrEqual(60);
    expect(byStats.every((card) => card.image && card.byStats)).toBe(true);
  });

  it('フライゴン 011/019 HP 100: в TCGdex ни одной печати с HP 100, есть в TCGplayer (Flygon Constructed Starter Deck), сама не выбирается', async () => {
    const flygon = read({ name: 'フライゴン', englishName: 'Flygon', number: '011', total: '019', hp: 100, type: 'Colorless', dexId: 330, holo: true, confidence: 0.6 });
    const candidates = await findCandidates(flygon);
    const list = candidates.map((card) => `${card.cardId} ${card.name} HP${card.hp}`).join('; ');
    expect(candidates.filter((card) => card.source === 'tcgdex').some((card) => card.hp === 100), list).toBe(false);
    expect(candidates.filter((card) => card.source === 'tcgdex' && card.hp).every((card) => card.statMismatch), list).toBe(true);
    expect(candidates[0]?.cardId, list).toBe('tp:612915');
    expect(decide(candidates, flygon.confidence).status).toBe('choose');
    // Старые печати, записанные в базе иначе («Flygon Ex»), находятся по номеру в покедексе
    expect(candidates.map((card) => card.cardId), list).toContain('PCG5-066');
  });

  it('старая ビブラーバ без номера (HP 80): по номеру в покедексе и HP первой идёт PCG5-065 «ビブラバ»', async () => {
    const vibrava = read({ name: 'ビブラーバ', englishName: 'Vibrava', hp: 80, type: 'Colorless', dexId: 329 });
    const candidates = await findCandidates(vibrava);
    const list = candidates.map((card) => `${card.cardId} ${card.name} HP${card.hp}`).join('; ');
    expect(candidates[0]?.cardId, list).toBe('PCG5-065');
    expect(candidates[0]?.statMismatch, list).toBeFalsy();
  });
});
