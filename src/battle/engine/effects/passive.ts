/**
 * Постоянные эффекты карт без розыгрыша: инструмент даёт здоровье, стадион выключает инструменты.
 * Отдельный модуль без зависимостей от ядра: здоровье покемона считают и движок, и интерфейс.
 */
import type { BattleCard } from '../../contract';
import { normalizeEffectText } from './normalize';

export interface PassiveEffect {
  /** Сколько здоровья даёт инструмент покемону (0 — не даёт). */
  hpBonus?(pokemon: BattleCard): number;
  /** Стадион выключает все инструменты в игре. */
  disablesTools?: boolean;
}

const passives = new Map<string, PassiveEffect>();

function keyOf(card: BattleCard): string {
  return normalizeEffectText(card.effectKey ?? card.text ?? '');
}

export function registerPassive(key: string, effect: PassiveEffect): void {
  passives.set(normalizeEffectText(key), effect);
}

export function clearPassives(): void {
  passives.clear();
}

export function passiveOf(card: BattleCard | null | undefined): PassiveEffect | null {
  if (!card || (!card.text && !card.effectKey)) return null;
  return passives.get(keyOf(card)) ?? null;
}

/**
 * Прибавка здоровья от инструментов. `stadium` — карта стадиона в игре: стадион вроде
 * Jamming Tower выключает инструменты.
 */
export function hpBonusOf(pokemon: BattleCard, tools: readonly BattleCard[], stadium: BattleCard | null | undefined): number {
  if (passiveOf(stadium)?.disablesTools) return 0;
  return tools.reduce((sum, tool) => sum + (passiveOf(tool)?.hpBonus?.(pokemon) ?? 0), 0);
}
