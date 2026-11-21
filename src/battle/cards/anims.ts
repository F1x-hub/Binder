import type { AttackArchetype } from '../contract';
import { archetypeByName, archetypeByPrintedName, attackNameKey, type NamedArchetype } from './archetypes';
import table from './attack-anims.json';

/**
 * Таблица «атака → анимация»: ключ — нормализованное английское имя атаки (attackNameKey),
 * значение — архетип. Собирает её scripts/battle/build-attack-anims.ts по всем английским
 * атакам TCGdex; в ней только узнанные имена.
 */
const TABLE = table as Record<string, NamedArchetype>;

/**
 * Общая анимация атаки. Порядок: таблица по английскому имени, словарь по английскому имени
 * (атаки из сетов новее таблицы), словарь по напечатанному имени (китайские карты КНР без
 * английского имени, японские без перевода), иначе общая анимация по типу энергии.
 * Цвет любой анимации берётся из типа атаки (attackEnergy в parse.ts), а не отсюда.
 */
export function archetypeFor(attack: { name: string; printedName?: string }): AttackArchetype {
  const key = attackNameKey(attack.name);
  return (
    TABLE[key] ??
    archetypeByName(attack.name) ??
    (attack.printedName ? archetypeByPrintedName(attack.printedName) : null) ??
    archetypeByPrintedName(attack.name) ??
    'typeGeneric'
  );
}

/** Сколько имён в таблице: для отчёта и тестов. */
export const ATTACK_ANIMS_SIZE = Object.keys(TABLE).length;
