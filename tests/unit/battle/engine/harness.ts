/**
 * Помощники тестов: довести партию до первого хода через `apply`, простой
 * бот для целых партий, и «подкрутки» состояния для точечных проверок
 * (они меняют копию состояния напрямую и годятся только для тестов).
 */
import type { BattleAction, BattleCard, BattleEvent, InstanceId, PlayerId } from '../../../../src/battle/contract';
import {
  apply,
  createGame,
  allowedActions,
  type GameConfig,
  type GameState,
  type LoggedAction,
} from '../../../../src/battle/engine';
import { flipCoin, rngFrom } from '../../../../src/battle/engine/rng';
import { must } from './fixtures';

export interface Played {
  state: GameState;
  log: LoggedAction[];
  events: BattleEvent[];
}

function card(s: GameState, id: InstanceId): BattleCard {
  return s.cards[id]!.card;
}

function isBasic(c: BattleCard): boolean {
  return c.category === 'Pokemon' && (c.stage === 'Basic' || (!c.stage && !c.evolvesFrom));
}

export class Runner {
  state: GameState;
  log: LoggedAction[] = [];
  events: BattleEvent[] = [];

  constructor(readonly config: GameConfig) {
    const created = createGame(config);
    this.state = created.state;
    this.events.push(...created.events);
  }

  do(by: PlayerId, action: BattleAction): BattleEvent[] {
    const r = must(this.state, by, action);
    this.state = r.state;
    this.log.push({ seq: this.state.seq, by, action });
    this.events.push(...r.events);
    return r.events;
  }

  try(by: PlayerId, action: BattleAction): string | null {
    const r = apply(this.state, by, action);
    return r.ok ? null : r.error;
  }

  /** Выбор очерёдности так, чтобы первым ходил `first`; выкладка; готовность. */
  setup(opts: { first?: PlayerId; bench?: number } = {}): this {
    const first = opts.first ?? 'p1';
    const prompt = this.state.prompt!;
    this.do(prompt.player, { a: 'choose', promptId: prompt.id, picks: [prompt.player === first ? 'first' : 'second'] });
    for (const pl of ['p1', 'p2'] as const) this.placeAll(pl, opts.bench ?? 0);
    this.do('p1', { a: 'ready' });
    this.do('p2', { a: 'ready' });
    while (this.state.prompt?.kind === 'mulliganDraw') {
      const pr = this.state.prompt;
      this.do(pr.player, { a: 'choose', promptId: pr.id, picks: ['0'] });
    }
    return this;
  }

  private placeAll(pl: PlayerId, bench: number): void {
    const s = this.state;
    const basics = s.players[pl].hand
      .filter((id) => isBasic(card(s, id)))
      .sort((a, b) => (card(s, b).hp ?? 0) - (card(s, a).hp ?? 0));
    this.do(pl, { a: 'placeActive', card: basics[0]! });
    for (const id of basics.slice(1, 1 + bench)) this.do(pl, { a: 'placeBench', card: id });
  }

  /** Ответить на запрос нового активного первым вариантом. */
  promoteIfAsked(): void {
    const pr = this.state.prompt;
    if (pr?.kind === 'promote') this.do(pr.player, { a: 'choose', promptId: pr.id, picks: [pr.options[0]!] });
  }

  get over(): boolean {
    return this.state.phase === 'over';
  }
}

/**
 * Простой бот: выкладывает базовых до `bench`, эволюционирует, крепит
 * энергию активному, бьёт самой сильной доступной атакой без ручного эффекта.
 */
export function botTurn(r: Runner, bench: number): void {
  const s0 = r.state;
  const me = s0.prompt ? s0.prompt.player : s0.current;
  for (let guard = 0; guard < 60 && !r.over; guard++) {
    const s = r.state;
    if (s.prompt) {
      const pr = s.prompt;
      r.do(pr.player, { a: 'choose', promptId: pr.id, picks: [pr.options[0]!] });
      if (pr.player !== me) return;
      continue;
    }
    if (s.current !== me) return;
    if (s.afterAttack) {
      r.do(me, { a: 'endTurn' });
      return;
    }
    const legal = allowedActions(s, me);
    const pick =
      legal.find((a) => a.a === 'playBasic' && s.players[me].bench.filter(Boolean).length < bench) ??
      legal.find((a) => a.a === 'evolve') ??
      legal.find((a) => a.a === 'attachEnergy' && a.target === s.players[me].active?.top) ??
      bestAttack(s, me, legal) ??
      ({ a: 'endTurn' } as BattleAction);
    r.do(me, pick);
    if (pick.a === 'attack' || pick.a === 'endTurn') return;
  }
}

function bestAttack(s: GameState, me: PlayerId, legal: BattleAction[]): BattleAction | undefined {
  const active = s.players[me].active;
  if (!active) return undefined;
  const attacks = s.cards[active.top]!.card.attacks ?? [];
  return legal
    .filter((a): a is Extract<BattleAction, { a: 'attack' }> => a.a === 'attack')
    .filter((a) => (attacks[a.index]?.damage ?? 0) > 0)
    .sort((a, b) => (attacks[b.index]?.damage ?? 0) - (attacks[a.index]?.damage ?? 0))[0];
}

export function playOut(r: Runner, bench: number, maxTurns = 400): void {
  for (let t = 0; t < maxTurns && !r.over; t++) botTurn(r, bench);
}

/* ───────────── Подкрутки (только тесты) ───────────── */

/** Достать из колоды в руку карту с этим именем. */
export function pull(s: GameState, pl: PlayerId, name: string): InstanceId {
  const p = s.players[pl];
  const id = p.deck.find((x) => s.cards[x]!.card.name === name);
  if (!id) throw new Error(`В колоде ${pl} нет ${name}`);
  p.deck.splice(p.deck.indexOf(id), 1);
  p.hand.push(id);
  return id;
}

/** Подменить карту энергии из колоды на `card` и положить её в руку. */
export function fake(r: Runner, pl: PlayerId, c: BattleCard): InstanceId {
  const p = r.state.players[pl];
  const id = p.deck.find((x) => r.state.cards[x]!.card.category === 'Energy');
  if (!id) throw new Error('В колоде нет энергии для подмены');
  r.state.cards[id] = { owner: pl, card: c };
  p.deck.splice(p.deck.indexOf(id), 1);
  p.hand.push(id);
  return id;
}

/** Прикрепить к активному энергию с этим именем прямо из колоды. */
export function charge(s: GameState, pl: PlayerId, name: string, n: number, target?: InstanceId): void {
  const p = s.players[pl];
  const slot = target ? [p.active, ...p.bench].find((x) => x?.top === target)! : p.active!;
  for (let i = 0; i < n; i++) {
    const id = p.deck.find((x) => s.cards[x]!.card.name === name);
    if (!id) throw new Error(`В колоде ${pl} нет ${name}`);
    p.deck.splice(p.deck.indexOf(id), 1);
    slot.energy.push(id);
  }
}

/** Положить на скамейку покемона из колоды. */
export function benchFromDeck(s: GameState, pl: PlayerId, name: string): InstanceId {
  const id = pull(s, pl, name);
  const p = s.players[pl];
  p.hand.splice(p.hand.indexOf(id), 1);
  const i = p.bench.findIndex((b) => b === null);
  p.bench[i] = { top: id, under: [], energy: [], tools: [], damage: 0, conditions: [], playedTurn: 0, abilitiesUsed: [] };
  return id;
}

export function activeName(s: GameState, pl: PlayerId): string | undefined {
  const a = s.players[pl].active;
  return a ? s.cards[a.top]!.card.name : undefined;
}

export function played(r: Runner): Played {
  return { state: r.state, log: r.log, events: r.events };
}

/** Подменить данные карты активного покемона (урон и энергия остаются). */
export function become(r: Runner, pl: PlayerId, c: BattleCard): InstanceId {
  const id = r.state.players[pl].active!.top;
  r.state.cards[id] = { owner: pl, card: c };
  return id;
}

/** Подставить общий ГПСЧ так, чтобы следующие монетки выпали как `flips` (true — орёл). */
export function forceCoins(r: Runner, ...flips: boolean[]): void {
  for (let i = 0; i < 100000; i++) {
    const probe = rngFrom(`force-${i}`);
    const start = [...probe] as typeof probe;
    if (flips.every((want) => flipCoin(probe) === want)) {
      r.state.coin = start;
      return;
    }
  }
  throw new Error('forceCoins: не нашлось зерна');
}
