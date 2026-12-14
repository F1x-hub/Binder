import { describe, expect, it } from 'vitest';
import { findCandidates } from '@/lib/catalog';
import { decide, normalizeNumber, type DetectedCard } from '@/lib/matching';

/**
 * Ошибки чтения, на которых сканер уже ошибался в Chrome: npm run test:live.
 * 20 ноября 2026 модель прочитала имя «メガゲンガーex» и номер 003, но код сета не тот,
 * и сканер уверенно выдал メガフシギバナex из M1L под тем же номером.
 */
const megaGengar = (card: Partial<DetectedCard>): DetectedCard => ({
  name: 'メガゲンガーex',
  englishName: 'Mega Gengar ex',
  number: '003',
  total: '021',
  setCode: 'MBG',
  holo: true,
  language: 'ja',
  box: null,
  confidence: 0.95,
  ...card,
});

/** MBG #3 из TCGdex (там сет появился к декабрю 2026) или из Limitless: важно, что это та карта. */
const isMegaGengar = (pick: { setId: string; localId: string; name: string }) =>
  pick.setId.toUpperCase() === 'MBG' && normalizeNumber(pick.localId) === '3' && pick.name === 'メガゲンガーex';

describe('ошибки чтения', () => {
  for (const setCode of ['M1L', 'M1S', 'M2', null]) {
    it(`код сета ${setCode ?? 'не прочитан'}: находится MBG #3 по имени и номеру, чужие карты отброшены`, async () => {
      const candidates = await findCandidates(megaGengar({ setCode }));
      const names = candidates.map((candidate) => `${candidate.cardId} ${candidate.name} ${candidate.score}`).join('; ');
      expect(candidates.every((candidate) => candidate.name.includes('ゲンガー')), names).toBe(true);
      const decision = decide(candidates);
      expect(decision.status, names).toBe('ready');
      expect(decision.status === 'ready' && isMegaGengar(decision.pick), names).toBe(true);
    });
  }

  it('с верным кодом сета MBG — тоже MBG #3', async () => {
    const decision = decide(await findCandidates(megaGengar({ setCode: 'mBG' })));
    expect(decision.status).toBe('ready');
    expect(decision.status === 'ready' && isMegaGengar(decision.pick)).toBe(true);
  });

  // Золотой прогон trapinch 22, 14 декабря 2026: ビブラーバ PCG5 065/086 (HP 80) прочитана как «063/086»
  // без кода сета. Когда у Limitless появился M7, поиск по имени и номеру нашёл M7 #63 ビブラーバ (HP 90),
  // и сканер узнал её сам с оценкой 0.9: HP у карт Limitless не сверялся
  it('номер прочитан неверно: печать Limitless с другим HP сама не выбирается, верная — первая в вариантах', async () => {
    const candidates = await findCandidates({
      name: 'ビブラーバ',
      englishName: 'Vibrava',
      number: '063',
      total: '086',
      setCode: null,
      holo: false,
      language: 'ja',
      box: null,
      confidence: 0.85,
      hp: 80,
      type: 'Colorless',
      dexId: 329,
    });
    const names = candidates.map((candidate) => `${candidate.cardId} HP${candidate.hp ?? '?'}${candidate.statMismatch ? '✗' : ''} ${candidate.score}`).join('; ');
    const m7 = candidates.find((candidate) => candidate.cardId === 'lt:M7-63');
    if (m7) expect(m7, names).toMatchObject({ hp: 90, statMismatch: true });
    const decision = decide(candidates, 0.85);
    expect(decision.status, names).toBe('choose');
    expect(decision.status === 'choose' && decision.options[0]?.cardId, names).toBe('PCG5-065');
  });
});

/**
 * 21 ноября 2026: промо-картинка двух карт 30th Celebration (Pikachu ex 149/128 и 150/128,
 * код сета «30C», в TCGdex сет `30th`) узнана как Ascended Heroes 276/217 и 277/217
 * «Распознано, 55%». Модель угадала номер, а TCGdex перестал понимать «localId=eq:149»,
 * и поиск по имени и номеру не находил ничего ни для одной карты.
 */
const pikachu = (card: Partial<DetectedCard>): DetectedCard => ({
  name: 'Pikachu ex',
  englishName: 'Pikachu ex',
  number: '149',
  total: '128',
  setCode: null,
  holo: true,
  language: 'en',
  box: null,
  confidence: 0.9,
  ...card,
});

describe('Pikachu ex 30th Celebration', () => {
  for (const number of ['149', '150']) {
    it(`${number}/128 находится по имени и номеру`, async () => {
      expect(decide(await findCandidates(pikachu({ number })), 0.9)).toMatchObject({
        status: 'ready',
        pick: { cardId: `30th-${number}`, setName: '30th Celebration', printedTotal: 128 },
      });
    });

    it(`${number}/128 с ошибкой в имени находится по числу карт 128, но на выбор`, async () => {
      const candidates = await findCandidates(pikachu({ number, name: 'Pikahcu ex', englishName: 'Pikahcu ex' }));
      const decision = decide(candidates, 0.9);
      expect(decision.status).toBe('choose');
      expect(decision.status === 'choose' && decision.options[0]).toMatchObject({ cardId: `30th-${number}`, weak: true });
    });
  }

  it('276/217 с уверенностью 0.55 — выбор, и в вариантах обе карты 30th', async () => {
    const candidates = await findCandidates(pikachu({ number: '276', total: '217', confidence: 0.55 }));
    const decision = decide(candidates, 0.55);
    const ids = decision.status === 'choose' ? decision.options.map((option) => option.cardId) : [];
    expect(decision.status, ids.join(', ')).toBe('choose');
    expect(ids).toEqual(expect.arrayContaining(['30th-149', '30th-150']));
  });

  it('строгий фильтр номера больше не нужен: «003» не находит чужие номера', async () => {
    const candidates = await findCandidates(pikachu({ number: '003', total: null }));
    expect(candidates.every((candidate) => candidate.weak)).toBe(true);
  });
});
