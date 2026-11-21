/**
 * Состояние партии. Чистые данные: всё сериализуется в JSON, без классов,
 * функций и времени. Движок никогда не меняет переданное состояние — `apply`
 * работает с копией.
 */
import type {
  BattleAction,
  BattleCard,
  BattleEvent,
  InstanceId,
  PlayerId,
  SpecialCondition,
} from '../contract';
import type { RngState } from './rng';

export const HAND_SIZE = 7;
export const PRIZE_COUNT = 6;
export const BENCH_SIZE = 5;
/** Меньше нельзя: 7 в руку, 6 призов и хотя бы одна карта на первый ход. */
export const MIN_DECK = 14;

/** Покемон в игре: верхняя карта, стопка эволюции под ней и прикреплённое. */
export interface Slot {
  /** ID верхней карты — им покемона называют действия и события. */
  top: InstanceId;
  /** Прежние стадии, снизу вверх. */
  under: InstanceId[];
  energy: InstanceId[];
  tools: InstanceId[];
  /** В единицах урона: 10 = один счётчик. */
  damage: number;
  conditions: SpecialCondition[];
  /** Номер хода, когда покемон вышел в игру или последний раз эволюционировал. */
  playedTurn: number;
  /** Ход, в который его парализовали: проходит после следующего хода хозяина. */
  paralyzedTurn?: number;
  /** Индексы способностей «once during your turn», уже использованных в этом ходу. */
  abilitiesUsed: number[];
}

export interface PlayerState {
  /** Верх колоды — индекс 0. */
  deck: InstanceId[];
  hand: InstanceId[];
  /** Ровно PRIZE_COUNT ячеек, взятый приз — null. */
  prizes: (InstanceId | null)[];
  discard: InstanceId[];
  lostZone: InstanceId[];
  active: Slot | null;
  /** Ровно benchSize ячеек: место на скамейке не сдвигается, когда соседа убрали. */
  bench: (Slot | null)[];
  benchSize: number;
  /** ГПСЧ колоды из секретного зерна игрока. */
  rng: RngState;
  /** Сколько своих ходов игрок начал (первый ход — 1). */
  turnsTaken: number;
  energyAttached: boolean;
  supporterPlayed: boolean;
  stadiumPlayed: boolean;
  retreated: boolean;
  vstarUsed: boolean;
  gxUsed: boolean;
  /** Подготовка. */
  mulligans: number;
  /** Сколько карт игрок ещё может взять за лишние муллиганы соперника. */
  mulliganBonus: number;
  ready: boolean;
}

export type PromptKind = 'chooseFirst' | 'promote' | 'mulliganDraw';

/**
 * Запрос выбора игроку. Ответ — действие `choose` с этим `id` и `picks`
 * из `options`. Варианты — строки: ID карт или служебные значения
 * (`first`/`second`, число карт).
 */
export interface Prompt {
  id: string;
  player: PlayerId;
  kind: PromptKind;
  text: string;
  options: string[];
  min: number;
  max: number;
}

export type GameOverReason = Extract<BattleEvent, { t: 'gameOver' }>['reason'];

export interface GameResult {
  winner: PlayerId | null;
  reason: GameOverReason;
}

/** Что осталось сделать между ходами, когда игроки ответят на запросы. */
export type PendingStep = 'checkup' | 'nextTurn';

export interface OwnedCard {
  owner: PlayerId;
  card: BattleCard;
}

export interface GameState {
  version: 1;
  phase: 'setup' | 'play' | 'over';
  /** Номер хода партии: 0 — подготовка, 1 — первый ход первого игрока. */
  turn: number;
  current: PlayerId;
  first: PlayerId | null;
  /** Номер последнего принятого действия. */
  seq: number;
  /** Данные карт партии. Движок их только читает: новые состояния делят этот объект со старыми. */
  cards: Record<InstanceId, OwnedCard>;
  players: Record<PlayerId, PlayerState>;
  stadium: { id: InstanceId; owner: PlayerId } | null;
  /** Общий ГПСЧ монеток. */
  coin: RngState;
  prompt: Prompt | null;
  pending: PendingStep[];
  /**
   * Атака уже была, но у неё ручной эффект: ход не кончается сам, игрок
   * делает эффект ящиком инструментов и завершает ход. Другие действия нельзя.
   */
  afterAttack: boolean;
  result: GameResult | null;
}

export interface GameConfig {
  decks: Record<PlayerId, BattleCard[]>;
  /** Секретные зёрна колод и общее зерно монеток. */
  seeds: { p1: string; p2: string; coin: string };
}

/** Запись журнала: кто и что сделал. */
export interface LoggedAction {
  by: PlayerId;
  action: BattleAction;
}

export type ApplyResult =
  | { ok: true; state: GameState; events: BattleEvent[]; prompt?: Prompt }
  | { ok: false; error: string };

export const PLAYERS: readonly PlayerId[] = ['p1', 'p2'];

export function other(p: PlayerId): PlayerId {
  return p === 'p1' ? 'p2' : 'p1';
}
