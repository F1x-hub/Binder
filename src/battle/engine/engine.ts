/** Вход движка: применить действие, повторить журнал. */
import type { BattleAction, BattleEvent, PlayerId } from '../contract';
import { playAction } from './actions';
import { Reject, type Game } from './core';
import { createGame } from './setup';
import type { ApplyResult, GameConfig, GameState, LoggedAction } from './state';

/**
 * Применить действие игрока. Переданное состояние не меняется: при успехе
 * приходит новое состояние, события и запрос выбора (если он есть), при
 * отказе — причина по-русски.
 */
export function apply(state: GameState, by: PlayerId, action: BattleAction): ApplyResult {
  // Данные карт движок не меняет никогда, поэтому их не копируем: так `apply` дешевле в разы.
  const { cards, ...rest } = state;
  const g: Game = { s: { ...structuredClone(rest), cards }, ev: [] };
  try {
    playAction(g, by, action);
  } catch (e) {
    if (e instanceof Reject) return { ok: false, error: e.message };
    throw e;
  }
  g.s.seq += 1;
  return { ok: true, state: g.s, events: g.ev, prompt: g.s.prompt ?? undefined };
}

export class ReplayError extends Error {
  constructor(
    readonly index: number,
    readonly reason: string,
  ) {
    super(`Действие №${index + 1} журнала не принято: ${reason}`);
    this.name = 'ReplayError';
  }
}

/** Повтор партии: те же зёрна и журнал дают то же состояние и те же события. */
export function replay(config: GameConfig, log: LoggedAction[]): { state: GameState; events: BattleEvent[] } {
  const created = createGame(config);
  let state = created.state;
  const events = [...created.events];
  log.forEach((entry, i) => {
    const r = apply(state, entry.by, entry.action);
    if (!r.ok) throw new ReplayError(i, r.error);
    state = r.state;
    events.push(...r.events);
  });
  return { state, events };
}
