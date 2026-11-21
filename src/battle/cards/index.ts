/** Слой боевых карт: карта альбома → BattleCard из контракта, таблица анимаций атак. */
export { toBattleCard, parseDocId, type BattleCardOptions } from './to-battle-card';
export { fromCatalogCard, fromLimitless, emptyCard } from './build';
export { effectKey, SELF } from './effect-key';
export { archetypeFor, ATTACK_ANIMS_SIZE } from './anims';
export { attackNameKey, archetypeByName, archetypeByPrintedName } from './archetypes';
export { attackEnergy, parseDamage, ruleBoxOf } from './parse';
