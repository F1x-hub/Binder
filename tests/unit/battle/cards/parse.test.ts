import { describe, expect, it } from 'vitest';
import {
  abilityKind,
  attackEnergy,
  basicEnergyType,
  costFromLetters,
  energyType,
  modifierValue,
  parseDamage,
  parseStage,
  parseTrainerType,
  ruleBoxOf,
} from '@/battle/cards/parse';

describe('parseDamage', () => {
  it('разбирает число, «+», «×» и «-» во всех написаниях', () => {
    expect(parseDamage('180+')).toEqual({ damage: 180, damageMod: '+' });
    expect(parseDamage('30×')).toEqual({ damage: 30, damageMod: '×' });
    expect(parseDamage('30x')).toEqual({ damage: 30, damageMod: '×' });
    expect(parseDamage('20-')).toEqual({ damage: 20, damageMod: '-' });
    expect(parseDamage('20−')).toEqual({ damage: 20, damageMod: '-' });
    expect(parseDamage('60＋')).toEqual({ damage: 60, damageMod: '+' });
    expect(parseDamage(330)).toEqual({ damage: 330 });
    expect(parseDamage('230')).toEqual({ damage: 230 });
  });

  it('без урона — 0 без модификатора', () => {
    for (const value of [undefined, null, '', 'none', '?', 'n/a', '{L}{C}{C}']) expect(parseDamage(value)).toEqual({ damage: 0 });
  });
});

describe('энергии', () => {
  it('узнаёт слова, синонимы, буквы и японские знаки', () => {
    expect(energyType('Fire')).toBe('Fire');
    expect(energyType('electric')).toBe('Lightning');
    expect(energyType('darkness')).toBe('Darkness');
    expect(energyType('R')).toBe('Fire');
    expect(energyType('炎')).toBe('Fire');
    expect(energyType('none')).toBeNull();
  });

  it('стоимость Limitless буквами', () => {
    expect(costFromLetters('dd')).toEqual(['Darkness', 'Darkness']);
    expect(costFromLetters('rcc')).toEqual(['Fire', 'Colorless', 'Colorless']);
    expect(costFromLetters(null)).toEqual([]);
  });

  it('базовая энергия по имени на трёх языках', () => {
    expect(basicEnergyType('Fire Energy')).toBe('Fire');
    expect(basicEnergyType('Basic {W} Energy')).toBe('Water');
    expect(basicEnergyType('基本炎エネルギー')).toBe('Fire');
    expect(basicEnergyType('基本雷能量')).toBe('Lightning');
    expect(basicEnergyType('Double Turbo Energy')).toBeNull();
  });

  it('цвет атаки — первая цветная энергия, иначе тип покемона', () => {
    expect(attackEnergy(['Colorless', 'Fire'], ['Water'])).toBe('Fire');
    expect(attackEnergy(['Colorless'], ['Water'])).toBe('Water');
    expect(attackEnergy([])).toBe('Colorless');
  });
});

describe('стадии, тренеры, способности', () => {
  it('стадии всех баз', () => {
    expect(parseStage('Stage1')).toBe('Stage1');
    expect(parseStage('stage2')).toBe('Stage2');
    expect(parseStage('LEVEL-UP')).toBe('LevelUp');
    expect(parseStage('LV.X')).toBe('LevelUp');
    expect(parseStage('Baby')).toBe('Basic');
    expect(parseStage('RESTORED')).toBe('Restored');
    expect(parseStage('V-UNION')).toBeUndefined();
  });

  it('виды тренеров', () => {
    expect(parseTrainerType('Supporter')).toBe('Supporter');
    expect(parseTrainerType('Pokémon Tool')).toBe('Tool');
    expect(parseTrainerType('Technical Machine')).toBe('Technical Machine');
    expect(parseTrainerType("Rocket's Secret Machine")).toBeUndefined();
  });

  it('виды способностей', () => {
    expect(abilityKind('Ability')).toBe('Ability');
    expect(abilityKind('Poke-POWER')).toBe('Poké-Power');
    expect(abilityKind('Pokémon Power')).toBe('Poké-Power');
    expect(abilityKind('Poke-BODY')).toBe('Poké-Body');
    expect(abilityKind('VSTAR Power')).toBe('VSTAR Power');
    expect(abilityKind('Ancient Trait')).toBe('Other');
  });

  it('слабость и сопротивление без значения — как у современных карт', () => {
    expect(modifierValue('x2', 'weakness')).toBe('×2');
    expect(modifierValue('−30', 'resistance')).toBe('-30');
    expect(modifierValue(null, 'weakness')).toBe('×2');
    expect(modifierValue(undefined, 'resistance')).toBe('-30');
  });
});

describe('ruleBoxOf', () => {
  it.each([
    ['Charizard ex', 'ex', 2],
    ['リザードンex', 'ex', 2],
    ['狙射树枭ex', 'ex', 2],
    ['Mega Venusaur ex', 'Mega ex', 3],
    ['メガゲンガーex', 'Mega ex', 3],
    ['M Charizard-EX', 'EX', 2],
    ['Charizard-EX', 'EX', 2],
    ['Pikachu V', 'V', 2],
    ['リザードンV', 'V', 2],
    ['Charizard VMAX', 'VMAX', 3],
    ['Arceus VSTAR', 'VSTAR', 2],
    ['Mewtwo V-UNION', 'V-UNION', 3],
    ['Lucario-GX', 'GX', 2],
    ['Pikachu & Zekrom-GX', 'TAG TEAM', 3],
    ['Radiant Charizard', 'Radiant', 1],
    ['かがやくリザードン', 'Radiant', 1],
    ['光辉喷火龙', 'Radiant', 1],
  ] as const)('%s — %s, %i приза', (name, ruleBox, prizeValue) => {
    expect(ruleBoxOf(name)).toEqual({ ruleBox, prizeValue });
  });

  it('обычные покемоны — без правила и с одним призом', () => {
    for (const name of ['Haunter', 'Vulpix', 'Exeggutor', 'Alolan Exeggutor', 'Dhelmise', 'Eevee']) {
      expect(ruleBoxOf(name)).toEqual({ ruleBox: null, prizeValue: 1 });
    }
  });
});
