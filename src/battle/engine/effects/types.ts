import type { BattleAttack, InstanceId, PlayerId } from '../../contract';
import type { Game, SlotRef } from '../core';

/** Всё, что видит эффект атаки. `damage` — урон по активному сопернику до слабости и сопротивления. */
export interface AttackContext {
  g: Game;
  player: PlayerId;
  opponent: PlayerId;
  attacker: SlotRef;
  defender: SlotRef | null;
  attack: BattleAttack;
  /** Цели из действия: покемоны скамейки, энергия для сброса и т. п. */
  targets: InstanceId[];
  damage: number;
  /** Атака ничего не делает (решка у «if tails, this attack does nothing»). */
  cancelled: boolean;
}

/**
 * Сценарий атаки. `validate` вызывается до атаки и возвращает причину отказа
 * (например, не выбрана цель на скамейке). `beforeDamage` — монетки и
 * подсчёт урона, `afterDamage` — состояния, сброс, урон по скамейке, отдача.
 */
export interface AttackEffect {
  /** Откуда эффект: сценарий по ключу или разборщик шаблонов. */
  source: 'script' | 'template';
  /** Какие цели нужны, чтобы перечислить допустимые действия. */
  needs?: 'opponentBench';
  validate?(ctx: AttackContext): string | null;
  beforeDamage?(ctx: AttackContext): void;
  afterDamage?(ctx: AttackContext): void;
}

/** Тренер или способность. */
export interface CardContext {
  g: Game;
  player: PlayerId;
  opponent: PlayerId;
  /** Сыгранная карта или покемон со способностью. */
  source: InstanceId;
  targets: InstanceId[];
}

export interface CardEffect {
  validate?(ctx: CardContext): string | null;
  run(ctx: CardContext): void;
}
