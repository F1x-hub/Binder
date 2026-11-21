/**
 * Реестр эффектов. Три слоя (BattlePlan.md, «Уровни правил»):
 * 1. сценарий по ключу — нормализованному тексту (`effectKey` карты или сам текст);
 * 2. разборщик шаблонов для частых формулировок атак;
 * 3. ручной режим — эффекта нет, движок показывает текст, игроки делают руками.
 *
 * Сценарии карт регистрируются отдельными модулями (шаг 6.3) через
 * `registerAttackScript` и `registerCardScript`; движок сам ничего не регистрирует.
 */
import type { BattleAbility, BattleAttack, BattleCard } from '../../contract';
import { normalizeEffectText } from './normalize';
import { parseAttackText } from './templates';
import type { AttackEffect, CardEffect } from './types';

const attackScripts = new Map<string, Omit<AttackEffect, 'source'>>();
const cardScripts = new Map<string, CardEffect>();

function keyOf(effectKey: string | undefined, text: string | undefined): string {
  return effectKey ? normalizeEffectText(effectKey) : normalizeEffectText(text ?? '');
}

export function registerAttackScript(key: string, effect: Omit<AttackEffect, 'source'>): void {
  attackScripts.set(normalizeEffectText(key), effect);
}

/** Сценарий тренера или способности. */
export function registerCardScript(key: string, effect: CardEffect): void {
  cardScripts.set(normalizeEffectText(key), effect);
}

/** Для тестов: забыть все сценарии. */
export function clearScripts(): void {
  attackScripts.clear();
  cardScripts.clear();
}

const templateCache = new Map<string, AttackEffect | null>();

/** Эффект атаки или null — тогда ручной режим. У атаки без текста эффекта нет и не нужно. */
export function attackEffectFor(attack: BattleAttack): AttackEffect | null {
  if (!attack.text.trim()) return null;
  const script = attackScripts.get(keyOf(attack.effectKey, attack.text));
  if (script) return { ...script, source: 'script' };
  const key = normalizeEffectText(attack.text);
  if (!templateCache.has(key)) templateCache.set(key, parseAttackText(attack.text));
  return templateCache.get(key) ?? null;
}

export function trainerEffectFor(card: BattleCard): CardEffect | null {
  if (!card.text?.trim() && !card.effectKey) return null;
  return cardScripts.get(keyOf(card.effectKey, card.text)) ?? null;
}

export function abilityEffectFor(ability: BattleAbility): CardEffect | null {
  return cardScripts.get(keyOf(ability.effectKey, ability.text)) ?? null;
}

/** Есть ли у атаки автоматический эффект (для «автоматически N из 60»). */
export function isAttackAutomated(attack: BattleAttack): boolean {
  return !attack.text.trim() || attackEffectFor(attack) !== null;
}
