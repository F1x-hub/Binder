/**
 * Движок правил боя Binder (шаг 6.1). Чистый TypeScript: без React,
 * Firebase, сети и интерфейса. Вход — `BattleAction`, выход — `BattleEvent`.
 *
 * Устройство подсмотрено у ryuu-play (keeshii/ryuu-play, MIT): состояние,
 * действия, запросы выбора. Код оттуда не переносился.
 */
export { apply, replay, ReplayError } from './engine';
export { createGame, SetupError, type CreateResult } from './setup';
export { legalActions } from './legal';
export { viewFor, eventsFor, type BattleView, type SideView } from './view';
export { normalizeEffectText } from './effects/normalize';
export { parseAttackText } from './effects/templates';
export {
  registerAttackScript,
  registerCardScript,
  clearScripts,
  attackEffectFor,
  isAttackAutomated,
} from './effects/registry';
export type { AttackContext, AttackEffect, CardContext, CardEffect } from './effects/types';
export * from './state';
