/**
 * Целые партии только через `apply`: от раздачи до каждого из трёх условий
 * победы. Партии играет простой бот; затем журнал повторяется заново.
 */
import { describe, expect, it } from 'vitest';
import type { BattleCard } from '../../../../src/battle/contract';
import { allowedActions, apply, createGame, replay, ReplayError, type GameOverReason } from '../../../../src/battle/engine';
import { C, config, energy, fireDeck, lightningDeck, repeat } from './fixtures';
import { playOut, Runner } from './harness';

function play(p1: BattleCard[], p2: BattleCard[], seed: string, bench: number): Runner {
  const r = new Runner(config(p1, p2, seed));
  // Подготовка тоже через apply: бот выкладывает активного и до `bench` базовых.
  const pr = r.state.prompt!;
  r.do(pr.player, { a: 'choose', promptId: pr.id, picks: ['first'] });
  for (const pl of ['p1', 'p2'] as const) {
    const s = r.state;
    const basics = s.players[pl].hand.filter((id) => s.cards[id]!.card.stage === 'Basic');
    r.do(pl, { a: 'placeActive', card: basics[0]! });
    for (const id of basics.slice(1, 1 + bench)) r.do(pl, { a: 'placeBench', card: id });
    r.do(pl, { a: 'ready' });
  }
  while (r.state.prompt?.kind === 'mulliganDraw') {
    const m = r.state.prompt;
    r.do(m.player, { a: 'choose', promptId: m.id, picks: ['0'] });
  }
  playOut(r, bench);
  return r;
}

/** Первое зерно, на котором партия кончается нужной причиной. */
function firstGame(reason: GameOverReason, make: (seed: string) => Runner): Runner {
  for (let i = 0; i < 40; i++) {
    const r = make(`game-${reason}-${i}`);
    if (r.state.result?.reason === reason) return r;
  }
  throw new Error(`Нет партии с исходом ${reason}`);
}

function checkReplay(r: Runner): void {
  const again = replay(r.config, r.log);
  expect(again.state).toEqual(r.state);
  expect(again.events).toEqual(r.events);
  // Состояние — чистые данные.
  expect(JSON.parse(JSON.stringify(r.state))).toEqual(r.state);
}

describe('партия до победы', () => {
  it('по призам', () => {
    // Pikachu выбивает Magikarp с одного удара, а Magikarp много: стол не пустеет раньше призов.
    const pika = [...repeat(C.pikachu, 12), ...repeat(energy('Lightning'), 48)];
    const karp = [...repeat(C.magikarp, 44), ...repeat(energy('Water'), 16)];
    const r = firstGame('prizes', (seed) => play(pika, karp, seed, 5));
    const w = r.state.result!.winner!;
    expect(r.state.players[w].prizes.filter(Boolean)).toHaveLength(0);
    expect(r.events.at(-1)).toEqual({ t: 'gameOver', winner: w, reason: 'prizes' });
    checkReplay(r);
  });

  it('пустой стол у соперника', () => {
    const r = firstGame('noPokemon', (seed) => play(fireDeck(), lightningDeck(), seed, 0));
    const loser = r.state.result!.winner === 'p1' ? 'p2' : 'p1';
    expect(r.state.players[loser].active).toBeNull();
    expect(r.state.players[loser].bench.every((b) => b === null)).toBe(true);
    checkReplay(r);
  });

  it('пустая колода в начале хода', () => {
    // 14 карт: после раздачи и призов в колоде одна карта.
    const tiny = (b: BattleCard) => [b, ...repeat(energy('Psychic'), 13)];
    const r = firstGame('deckOut', (seed) => play(tiny(C.drowzee), tiny(C.drowzee), seed, 0));
    const w = r.state.result!.winner!;
    const loser = w === 'p1' ? 'p2' : 'p1';
    expect(r.state.players[loser].deck).toHaveLength(0);
    expect(r.state.first).toBe(loser); // первый игрок раньше доходит до пустой колоды
    checkReplay(r);
  });
});

describe('детерминизм и журнал', () => {
  it('одни зёрна и журнал — одно и то же; другое зерно монеток — другая партия', () => {
    const a = play(fireDeck(), lightningDeck(), 'det', 3);
    const b = play(fireDeck(), lightningDeck(), 'det', 3);
    expect(b.state).toEqual(a.state);
    expect(b.log).toEqual(a.log);
    const cfg = { ...a.config, seeds: { ...a.config.seeds, coin: 'другое' } };
    expect(createGame(cfg).events).not.toEqual(createGame(a.config).events);
  });

  it('повтор с подменённым действием останавливается с номером', () => {
    const r = play(fireDeck(), lightningDeck(), 'bad', 2);
    const log = [...r.log];
    const e = log[3]!;
    log[3] = { seq: e.seq, by: e.by === 'p1' ? 'p2' : 'p1', action: e.action };
    expect(() => replay(r.config, log)).toThrow(ReplayError);
  });

  it('состояние не меняется после apply и отказа', () => {
    const r = new Runner(config());
    const before = structuredClone(r.state);
    r.try('p1', { a: 'endTurn' });
    r.try('p2', { a: 'concede' });
    expect(r.state).toEqual(before);
  });

  it('в каждой позиции партии все допустимые действия принимаются', () => {
    const r = play(fireDeck(), lightningDeck(), 'legal', 3);
    let state = createGame(r.config).state;
    for (const entry of r.log.slice(0, 60)) {
      for (const pl of ['p1', 'p2'] as const) {
        for (const a of allowedActions(state, pl)) expect(apply(state, pl, a).ok).toBe(true);
      }
      const next = apply(state, entry.by, entry.action);
      if (!next.ok) throw new Error(next.error);
      state = next.state;
    }
  });
});
