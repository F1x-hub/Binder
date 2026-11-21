/**
 * Партия на одном компьютере: состояние движка, журнал и кто сейчас ходит. Без React и сцены.
 * Соперник — бот (p2 ходит сам) или «управляю сам» (за обоих играет один человек, обе руки
 * открыты). Сторона игрока на столе — всегда p1, снизу.
 */
import type { BattleAction, BattleCard, BattleEvent, EventBatch, LegalAction, LoggedAction, PlayerId } from '../contract';
import { apply, createGame, eventsFor, legalActions, type GameState } from '../engine';
import { botAction } from './bot';

export type Opponent = 'bot' | 'self';

export interface SessionConfig {
  decks: Record<PlayerId, BattleCard[]>;
  opponent: Opponent;
  /** Зерно партии; без него — случайное. */
  seed?: string;
}

export type ActResult = { ok: true; batch: EventBatch; shown: BattleEvent[] } | { ok: false; error: string };

function randomSeed(): string {
  const a = new Uint32Array(2);
  crypto.getRandomValues(a);
  return `${a[0]!.toString(36)}${a[1]!.toString(36)}`;
}

export class GameSession {
  state: GameState;
  readonly log: LoggedAction[] = [];
  readonly opponent: Opponent;
  readonly seed: string;
  /** События раздачи (номер 0) глазами стола. */
  readonly intro: BattleEvent[];

  constructor(config: SessionConfig) {
    this.opponent = config.opponent;
    this.seed = config.seed ?? randomSeed();
    const created = createGame({
      decks: config.decks,
      seeds: { p1: `${this.seed}:p1`, p2: `${this.seed}:p2`, coin: `${this.seed}:coin` },
    });
    this.state = created.state;
    this.intro = this.shown(created.events);
  }

  /** Чьими глазами смотрит стол: против бота — p1, за обоих — обе руки открыты. */
  get viewer(): PlayerId | 'both' {
    return this.opponent === 'bot' ? 'p1' : 'both';
  }

  /** Кто управляется человеком. */
  isHuman(player: PlayerId): boolean {
    return player === 'p1' || this.opponent === 'self';
  }

  /**
   * Кто сейчас должен действовать: тот, кому адресован запрос; в подготовке — первый
   * ещё не готовый (против бота — только p1, бот готовится сам); в ходе — чей ход.
   */
  actor(): PlayerId | null {
    const s = this.state;
    if (s.phase === 'over') return null;
    if (s.prompt) return s.prompt.player;
    if (s.phase === 'setup') {
      const waiting = (['p1', 'p2'] as const).filter((pl) => !s.players[pl].ready);
      if (this.opponent === 'bot') return waiting.includes('p1') ? 'p1' : (waiting[0] ?? null);
      return waiting[0] ?? null;
    }
    return s.current;
  }

  /** Действие человека, которого сейчас ждут (или null, если ход бота или конец партии). */
  humanActor(): PlayerId | null {
    const a = this.actor();
    if (a && this.isHuman(a)) return a;
    // В подготовке против бота p1 может готовиться, пока бот ещё не выложился
    return null;
  }

  legal(player: PlayerId): LegalAction[] {
    return legalActions(this.state, player);
  }

  /** Следующий ход бота, если он сейчас должен что-то сделать. */
  botMove(): BattleAction | null {
    if (this.opponent !== 'bot') return null;
    return botAction(this.state, 'p2');
  }

  act(by: PlayerId, action: BattleAction): ActResult {
    const r = apply(this.state, by, action);
    if (!r.ok) return r;
    this.state = r.state;
    this.log.push({ seq: r.state.seq, by, action });
    const batch: EventBatch = { seq: r.state.seq, by, events: r.events };
    return { ok: true, batch, shown: this.shown(r.events) };
  }

  shown(events: BattleEvent[]): BattleEvent[] {
    return eventsFor(this.state, events, this.viewer);
  }
}
