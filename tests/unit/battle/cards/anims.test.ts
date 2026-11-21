import { describe, expect, it } from 'vitest';
import { ATTACK_ANIMS_SIZE, archetypeFor } from '@/battle/cards/anims';
import { archetypeByName, attackNameKey } from '@/battle/cards/archetypes';
import table from '@/battle/cards/attack-anims.json';

const ARCHETYPES = new Set([
  'punch', 'kick', 'bite', 'slash', 'tackle', 'tail', 'peck', 'fire', 'water', 'ice', 'lightning', 'grass', 'poison',
  'psychic', 'dark', 'rock', 'metal', 'dragon', 'wind', 'beam', 'projectile', 'sound', 'fairy', 'sleep', 'heal', 'buff',
  'summon', 'energy', 'finisher',
]);

describe('таблица анимаций', () => {
  it('собрана: тысячи имён, ключи нормализованы, значения — архетипы контракта', () => {
    expect(ATTACK_ANIMS_SIZE).toBeGreaterThan(6000);
    for (const [key, archetype] of Object.entries(table as Record<string, string>)) {
      expect(attackNameKey(key)).toBe(key);
      expect(ARCHETYPES.has(archetype)).toBe(true);
    }
  });

  it('частые имена, которые черновой словарь не узнавал', () => {
    expect(archetypeFor({ name: 'Quick Attack' })).toBe('tackle');
    expect(archetypeFor({ name: 'Pound' })).toBe('punch');
    expect(archetypeFor({ name: 'Rollout' })).toBe('tackle');
    expect(archetypeFor({ name: 'Hammer In' })).toBe('punch');
    expect(archetypeFor({ name: 'Hidden Power' })).toBe('energy');
  });

  it('форма удара важнее стихии, финишеры — первыми', () => {
    expect(archetypeFor({ name: 'Fire Punch' })).toBe('punch');
    expect(archetypeFor({ name: 'Thunder Fang' })).toBe('bite');
    expect(archetypeFor({ name: 'Blaze Kick' })).toBe('kick');
    expect(archetypeFor({ name: 'Flamethrower' })).toBe('fire');
    expect(archetypeFor({ name: 'Hydro Pump' })).toBe('water');
    expect(archetypeFor({ name: 'G-Max Wildfire' })).toBe('finisher');
    expect(archetypeFor({ name: 'Tag Bolt GX' })).toBe('finisher');
  });

  it('граница слова: «ram» не узнаёт «Ramble», «ball» — «Balloon»', () => {
    expect(archetypeByName('Ram')).toBe('tackle');
    expect(archetypeByName('Ramble')).toBeNull();
    expect(archetypeByName('Balloon Tackle')).toBe('tackle');
  });

  it('регистр и пробелы в имени не важны', () => {
    expect(archetypeFor({ name: '  FLAMETHROWER ' })).toBe('fire');
  });

  it('имя без английского перевода — по иероглифам', () => {
    expect(archetypeFor({ name: '狩猎之矢' })).toBe('projectile');
    expect(archetypeFor({ name: 'ヴォイドゲイル' })).toBe('typeGeneric');
    expect(archetypeFor({ name: 'Void Gale', printedName: 'ヴォイドゲイル' })).toBe('dark');
    expect(archetypeFor({ name: '火焰旋涡' })).toBe('fire');
  });

  it('не узнанное — общая анимация по типу', () => {
    expect(archetypeFor({ name: 'Zepto Turn' })).toBe('typeGeneric');
    expect(archetypeFor({ name: '' })).toBe('typeGeneric');
  });
});
