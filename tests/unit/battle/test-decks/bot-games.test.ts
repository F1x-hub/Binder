import { beforeAll, describe, expect, it } from 'vitest';
import type { BattleEvent, LoggedAction, PlayerId } from '@/battle/contract';
import { apply, createGame, registerStandardScripts, replay } from '@/battle/engine';
import { botAction } from '@/battle/play/bot';
import { fixtureDeck } from './helpers';

beforeAll(() => registerStandardScripts());

/** Бот против бота до конца партии; ход без действия или отказ движка — ошибка теста. */
function botGame(seed: string, decks: { p1: 'A' | 'B'; p2: 'A' | 'B' }) {
  const config = { decks: { p1: fixtureDeck(decks.p1), p2: fixtureDeck(decks.p2) }, seeds: { p1: `${seed}:1`, p2: `${seed}:2`, coin: `${seed}:c` } };
  const created = createGame(config);
  let state = created.state;
  const log: LoggedAction[] = [];
  const events: BattleEvent[] = [...created.events];
  for (let step = 0; step < 4000 && state.phase !== 'over'; step++) {
    const actors: PlayerId[] = state.prompt ? [state.prompt.player] : state.phase === 'setup' ? ['p1', 'p2'] : [state.current];
    let moved = false;
    for (const by of actors) {
      const action = botAction(state, by);
      if (!action) continue;
      const r = apply(state, by, action);
      if (!r.ok) throw new Error(`Шаг ${step}, ${by}: ${JSON.stringify(action)} — ${r.error}`);
      state = r.state;
      log.push({ seq: state.seq, by, action });
      events.push(...r.events);
      moved = true;
      break;
    }
    if (!moved) throw new Error(`Шаг ${step}: никто не ходит (${state.phase}, ход ${state.current})`);
  }
  return { config, state, log, events };
}

describe('бот против бота на тестовых колодах', () => {
  const seeds = ['alpha', 'beta', 'gamma', 'delta', 'omega'];
  it.each(seeds.flatMap((seed) => [[seed, 'A', 'B'] as const, [seed, 'B', 'A'] as const]))(
    'зерно %s: %s против %s доигрывается до конца',
    (seed, p1, p2) => {
      const g = botGame(seed, { p1, p2 });
      expect(g.state.phase).toBe('over');
      expect(g.state.result).not.toBeNull();
      // Журнал повторяется: те же зёрна и действия дают то же состояние
      const again = replay(g.config, g.log);
      expect(again.state.result).toEqual(g.state.result);
      expect(again.state.seq).toBe(g.state.seq);
    },
  );

  it('за все партии сыграно всё, что проверяют колоды', () => {
    const seen = new Set<string>();
    const results: string[] = [];
    const turns: number[] = [];
    for (const seed of seeds) {
      for (const [p1, p2] of [['A', 'B'], ['B', 'A']] as const) {
        const g = botGame(seed, { p1, p2 });
        results.push(`${g.state.result!.winner}:${g.state.result!.reason}`);
        turns.push(g.state.turn);
        for (const e of g.events) {
          seen.add(e.t);
          if (e.t === 'condition' && e.add) seen.add(`condition:${e.add}`);
          if (e.t === 'damage' && e.weakness) seen.add('weakness');
          if (e.t === 'damage' && e.resistance) seen.add('resistance');
          if (e.t === 'takePrize') seen.add(`prizes:${e.cards.length}`);
          if (e.t === 'coinFlip') seen.add(`coin:${e.reason}`);
        }
        for (const { action } of g.log) {
          seen.add(`action:${action.a}`);
          if (action.a === 'choose') seen.add('action:choose');
        }
      }
    }
    for (const want of [
      'setupDeal',
      'evolve',
      'attachEnergy',
      'playTrainer',
      'useAbility',
      'attack',
      'damage',
      'heal',
      'knockout',
      'takePrize',
      'gameOver',
      'reveal',
      'coin:effect',
      'coin:firstTurn',
      'weakness',
      'prizes:1',
      'prizes:2',
      'action:choose',
      'action:retreat',
      'manualEffect',
    ]) {
      expect(seen, want).toContain(want);
    }
    expect(results).toHaveLength(seeds.length * 2);
    if (process.env.BOT_REPORT) console.log(results.join(' '), [...seen].sort().join(' '), turns.join(' '));
    // Десять полных партий подряд: при полном прогоне параллельно с другими файлами идёт дольше 5 с
  }, 30_000);
});
