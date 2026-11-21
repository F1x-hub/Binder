import { describe, expect, it } from 'vitest';
import { createGame, SetupError, viewFor } from '../../../../src/battle/engine';
import { below, flipCoin, rngFrom, shuffleInPlace } from '../../../../src/battle/engine/rng';
import { C, config, energy, fireDeck, lightningDeck, repeat } from './fixtures';
import { Runner } from './harness';

describe('ГПСЧ', () => {
  it('одно зерно — одна последовательность, разные зёрна — разные', () => {
    const a = rngFrom('x');
    const b = rngFrom('x');
    const c = rngFrom('y');
    const seq = (r: ReturnType<typeof rngFrom>) => Array.from({ length: 20 }, () => below(r, 1000));
    expect(seq(a)).toEqual(seq(b));
    expect(seq(rngFrom('x'))).not.toEqual(seq(c));
  });

  it('монетка примерно честная, тасовка — перестановка', () => {
    const r = rngFrom('coin');
    let heads = 0;
    for (let i = 0; i < 4000; i++) if (flipCoin(r)) heads++;
    expect(heads).toBeGreaterThan(1850);
    expect(heads).toBeLessThan(2150);
    const items = Array.from({ length: 60 }, (_, i) => i);
    shuffleInPlace(rngFrom('s'), items);
    expect([...items].sort((x, y) => x - y)).toEqual(Array.from({ length: 60 }, (_, i) => i));
    expect(items).not.toEqual(Array.from({ length: 60 }, (_, i) => i));
  });
});

describe('подготовка', () => {
  it('7 карт в руку, 6 призов, монетка и запрос очерёдности', () => {
    const { state, events, prompt } = createGame(config());
    for (const pl of ['p1', 'p2'] as const) {
      const p = state.players[pl];
      expect(p.hand).toHaveLength(7);
      expect(p.prizes.filter(Boolean)).toHaveLength(6);
      expect(p.deck).toHaveLength(60 - 13);
      expect(p.hand.some((id) => state.cards[id]!.card.category === 'Pokemon')).toBe(true);
    }
    expect(events[0]).toMatchObject({ t: 'coinFlip', player: 'p1', reason: 'firstTurn' });
    expect(prompt?.kind).toBe('chooseFirst');
    expect(prompt?.options).toEqual(['first', 'second']);
    const heads = (events[0] as { heads: boolean }).heads;
    expect(prompt?.player).toBe(heads ? 'p1' : 'p2');
  });

  it('выигравший монетку решает, кто ходит первым', () => {
    const r = new Runner(config());
    const pr = r.state.prompt!;
    r.do(pr.player, { a: 'choose', promptId: pr.id, picks: ['second'] });
    expect(r.state.first).toBe(pr.player === 'p1' ? 'p2' : 'p1');
  });

  it('чужой ответ, неверный вариант и действие мимо запроса — отказ', () => {
    const r = new Runner(config());
    const pr = r.state.prompt!;
    const otherPl = pr.player === 'p1' ? 'p2' : 'p1';
    expect(r.try(otherPl, { a: 'choose', promptId: pr.id, picks: ['first'] })).toBe('Сейчас выбирает соперник.');
    expect(r.try(pr.player, { a: 'choose', promptId: pr.id, picks: ['third'] })).toBe('Такого варианта нет.');
    expect(r.try(pr.player, { a: 'choose', promptId: 'old', picks: ['first'] })).toBe('Этот выбор уже не актуален.');
    expect(r.try(pr.player, { a: 'ready' })).toBe('Сначала ответьте на запрос.');
  });

  it('муллиган делает движок, сопернику — запрос на лишние карты', () => {
    // В колоде p2 один базовый покемон на 60 карт: муллиганы почти наверняка.
    const p2 = [C.magikarp, ...repeat(energy('Water'), 59)];
    let found = false;
    for (let i = 0; i < 30 && !found; i++) {
      const cfg = config(fireDeck(), p2, `mull-${i}`);
      const { state, events } = createGame(cfg);
      const m = state.players.p2.mulligans - state.players.p1.mulligans;
      if (m <= 0) continue;
      found = true;
      expect(state.players.p1.mulliganBonus).toBe(m);
      expect(events.some((e) => e.t === 'log' && e.text.startsWith('Муллиган'))).toBe(true);
      // Показанная при муллигане рука — открытые перемещения.
      expect(events.some((e) => e.t === 'move' && e.from.kind === 'hand' && e.to.kind === 'deck' && e.reveal)).toBe(true);
      const r = new Runner(cfg);
      const pr = r.state.prompt!;
      r.do(pr.player, { a: 'choose', promptId: pr.id, picks: ['first'] });
      const basic = (pl: 'p1' | 'p2') => r.state.players[pl].hand.find((id) => r.state.cards[id]!.card.category === 'Pokemon')!;
      r.do('p1', { a: 'placeActive', card: basic('p1') });
      r.do('p2', { a: 'placeActive', card: basic('p2') });
      r.do('p1', { a: 'ready' });
      r.do('p2', { a: 'ready' });
      const bonus = r.state.prompt!;
      expect(bonus.kind).toBe('mulliganDraw');
      expect(bonus.player).toBe('p1');
      expect(bonus.options).toEqual(Array.from({ length: m + 1 }, (_, k) => String(k)));
      const handBefore = r.state.players.p1.hand.length;
      r.do('p1', { a: 'choose', promptId: bonus.id, picks: [String(m)] });
      expect(r.state.players.p1.hand.length).toBe(handBefore + m);
      // Взял карты — может выложить базовых и снова подтверждает готовность.
      expect(r.state.phase).toBe('setup');
      r.do('p1', { a: 'ready' });
      expect(r.state.phase).toBe('play');
    }
    expect(found).toBe(true);
  });

  it('действие «mulligan» отклоняется с объяснением', () => {
    const r = new Runner(config());
    const pr = r.state.prompt!;
    r.do(pr.player, { a: 'choose', promptId: pr.id, picks: ['first'] });
    expect(r.try('p1', { a: 'mulligan' })).toMatch(/движок делает сам/);
  });

  it('выкладка: только базовые, сначала активный, скамейка до 5', () => {
    const r = new Runner(config());
    const pr = r.state.prompt!;
    r.do(pr.player, { a: 'choose', promptId: pr.id, picks: ['first'] });
    const s = r.state;
    const notBasic = s.players.p1.hand.find((id) => s.cards[id]!.card.category !== 'Pokemon')!;
    const basic = s.players.p1.hand.find((id) => s.cards[id]!.card.stage === 'Basic')!;
    expect(r.try('p1', { a: 'placeBench', card: basic })).toBe('Сначала выберите активного покемона.');
    expect(r.try('p1', { a: 'placeActive', card: notBasic })).toBe('Активным можно выложить только базового покемона.');
    expect(r.try('p1', { a: 'ready' })).toBe('Сначала выберите активного покемона.');
    expect(r.try('p1', { a: 'placeActive', card: 'p2-00' })).toBe('Этой карты нет у вас в руке.');
    r.do('p1', { a: 'placeActive', card: basic });
    expect(r.try('p1', { a: 'endTurn' })).toBe('Партия ещё не началась: идёт подготовка.');
  });

  it('колода без базового или слишком короткая не играется', () => {
    expect(() => createGame(config(repeat(energy('Fire'), 60), lightningDeck()))).toThrow(SetupError);
    expect(() => createGame(config([C.pikachu, ...repeat(energy('Fire'), 5)], lightningDeck()))).toThrow(/хотя бы 14/);
  });

  it('во время подготовки чужие покемоны рубашкой вверх', () => {
    const r = new Runner(config());
    const pr = r.state.prompt!;
    r.do(pr.player, { a: 'choose', promptId: pr.id, picks: ['first'] });
    const basic = r.state.players.p1.hand.find((id) => r.state.cards[id]!.card.stage === 'Basic')!;
    r.do('p1', { a: 'placeActive', card: basic });
    expect(viewFor(r.state, 'p1').players.p1.active?.docId).toBeDefined();
    expect(viewFor(r.state, 'p2').players.p1.active?.docId).toBeUndefined();
  });
});
