import { describe, expect, it } from 'vitest';
import { emptyCard, fromCatalogCard, fromLimitless, guessCategory } from '@/battle/cards/build';
import { factsOf } from '@/lib/cn-catalog';
import {
  CHARIZARD_EX_EN,
  CHARIZARD_EX_JA,
  CHARIZARD_EX_LIMITLESS_EN,
  DECIDUEYE_EX_CN_DETAILS,
  HELIOLISK_EN,
  MEGA_GENGAR_LIMITLESS_EN,
  MEGA_GENGAR_LIMITLESS_JP,
  RADIANT_BLASTOISE_EN,
  SECRET_BOX_EN,
} from './fixtures';

describe('fromCatalogCard: английская карта TCGdex', () => {
  const card = fromCatalogCard(CHARIZARD_EX_EN, { docId: 'sv03-125', source: 'tcgdex' });

  it('покемон ex: здоровье, тип, стадия, два приза', () => {
    expect(card).toMatchObject({
      docId: 'sv03-125',
      name: 'Charizard ex',
      category: 'Pokemon',
      source: 'tcgdex',
      hp: 330,
      types: ['Darkness'],
      stage: 'Stage2',
      evolvesFrom: 'Charmeleon',
      ruleBox: 'ex',
      prizeValue: 2,
      retreat: 2,
      weakness: [{ type: 'Grass', value: '×2' }],
      resistance: [],
    });
    expect(card.printedName).toBeUndefined();
  });

  it('атака: стоимость, урон с модификатором, текст, ключ и анимация', () => {
    expect(card.attacks).toEqual([
      {
        name: 'Burning Darkness',
        cost: ['Fire', 'Fire'],
        damage: 180,
        damageMod: '+',
        text: 'This attack does 30 more damage for each Prize card your opponent has taken.',
        effectKey: 'this attack does 30 more damage for each prize card your opponent has taken',
        archetype: 'fire',
      },
    ]);
  });

  it('способность с ключом, где «{R}» записан словом', () => {
    expect(card.abilities).toHaveLength(1);
    expect(card.abilities![0]).toMatchObject({ kind: 'Ability', name: 'Infernal Reign' });
    expect(card.abilities![0]!.effectKey).toContain('basic fire energy cards');
  });

  it('атака без текста и с «+»: пустой текст, без ключа', () => {
    const heliolisk = fromCatalogCard(HELIOLISK_EN, { docId: 'sm12-180', source: 'tcgdex' });
    expect(heliolisk.attacks![1]).toEqual({ name: 'Zap Kick', cost: ['Colorless', 'Colorless', 'Colorless'], damage: 80, text: '', archetype: 'kick' });
    expect(heliolisk.ruleBox).toBeNull();
    expect(heliolisk.prizeValue).toBe(1);
  });

  it('Radiant по редкости: правило Radiant, один приз', () => {
    const blastoise = fromCatalogCard(RADIANT_BLASTOISE_EN, { docId: 'swsh10.5-018', source: 'tcgdex' });
    expect(blastoise).toMatchObject({ ruleBox: 'Radiant', prizeValue: 1, stage: 'Basic' });
    expect(blastoise.attacks![0]!.effectKey).toBe("during your next turn, this pokemon can't use torrential cannon");
  });

  it('тренер ACE SPEC', () => {
    const box = fromCatalogCard(SECRET_BOX_EN, { docId: 'sv06-163', source: 'tcgdex' });
    expect(box).toMatchObject({ category: 'Trainer', trainerType: 'Item', aceSpec: true, name: 'Secret Box' });
    expect(box.text).toContain('discard 3 other cards');
    expect(box.attacks).toBeUndefined();
  });

  it('энергия: базовая даёт свой тип, особая — без разбора', () => {
    const basic = fromCatalogCard({ category: 'Energy', name: 'Fire Energy', energyType: 'Normal' }, { docId: 'sve-002', source: 'tcgdex' });
    expect(basic).toMatchObject({ energyKind: 'Basic', provides: ['Fire'], aceSpec: false });
    const special = fromCatalogCard(
      { category: 'Energy', name: 'Legacy Energy', energyType: 'Special', rarity: 'ACE SPEC Rare', effect: 'As long as this card is attached…' },
      { docId: 'sv06-167', source: 'tcgdex' },
    );
    expect(special).toMatchObject({ energyKind: 'Special', aceSpec: true });
    expect(special.provides).toBeUndefined();
  });
});

describe('fromCatalogCard: японская карта с переводом Limitless', () => {
  const card = fromCatalogCard(CHARIZARD_EX_JA, { docId: 'SV2a-006_ja', source: 'tcgdex' }, CHARIZARD_EX_LIMITLESS_EN);

  it('имена и тексты английские, напечатанное — рядом', () => {
    expect(card).toMatchObject({ name: 'Charizard ex', printedName: 'リザードンex', ruleBox: 'ex', prizeValue: 2, hp: 330 });
    expect(card.attacks!.map((attack) => [attack.name, attack.printedName, attack.damage, attack.damageMod])).toEqual([
      ['Brave Wing', 'ブレイブウイング', 60, '+'],
      ['Explosive Whirlpool', 'ばくえんのうず', 330, undefined],
    ]);
    expect(card.attacks![0]!.text).toBe('If this Pokémon has any damage counters on it, this attack does 100 more damage.');
    expect(card.attacks![1]!.archetype).toBe('fire');
    expect(card.weakness).toEqual([{ type: 'Water', value: '×2' }]);
  });

  it('без перевода тексты остаются японскими, правило — по японскому имени', () => {
    const plain = fromCatalogCard(CHARIZARD_EX_JA, { docId: 'SV2a-006_ja', source: 'tcgdex' });
    expect(plain).toMatchObject({ name: 'リザードンex', ruleBox: 'ex', prizeValue: 2 });
    expect(plain.printedName).toBeUndefined();
    expect(plain.attacks![0]!.name).toBe('ブレイブウイング');
    expect(plain.attacks![0]!.text).toContain('ダメカン');
  });

  it('перевод с другим числом атак не накладывается', () => {
    const wrong = fromCatalogCard(CHARIZARD_EX_JA, { docId: 'SV2a-006_ja', source: 'tcgdex' }, { ...CHARIZARD_EX_LIMITLESS_EN, a2_name: null });
    expect(wrong.attacks![0]!.name).toBe('ブレイブウイング');
  });
});

describe('fromLimitless: японская карта вне TCGdex', () => {
  const context = { docId: 'x-ja-MBG-3', source: 'limitless' as const };

  it('Mega ex: три приза, стоимость буквами, слабость со значением по умолчанию', () => {
    const card = fromLimitless(MEGA_GENGAR_LIMITLESS_JP, MEGA_GENGAR_LIMITLESS_EN, context);
    expect(card).toMatchObject({
      name: 'Mega Gengar ex',
      printedName: 'メガゲンガーex',
      category: 'Pokemon',
      source: 'limitless',
      hp: 350,
      types: ['Darkness'],
      stage: 'Stage2',
      ruleBox: 'Mega ex',
      prizeValue: 3,
      retreat: 2,
      weakness: [{ type: 'Fighting', value: '×2' }],
      resistance: [],
    });
    expect(card.attacks).toEqual([
      {
        name: 'Void Gale',
        printedName: 'ヴォイドゲイル',
        cost: ['Darkness', 'Darkness'],
        damage: 230,
        text: 'Move an Energy from this Pokémon to 1 of your Benched Pokémon.',
        effectKey: 'move an energy from this pokemon to 1 of your benched pokemon',
        archetype: 'dark',
      },
    ]);
    expect(card.abilities![0]).toMatchObject({ kind: 'Ability', name: 'Shadow Hiding' });
    expect(card.abilities![0]!.effectKey).toContain('your darkness pokemon');
  });

  it('без перевода — японский текст', () => {
    const card = fromLimitless(MEGA_GENGAR_LIMITLESS_JP, null, context);
    expect(card.name).toBe('メガゲンガーex');
    expect(card.attacks![0]!.name).toBe('ヴォイドゲイル');
    expect(card.ruleBox).toBe('Mega ex');
  });
});

describe('китайская карта КНР из выгрузки официальной базы', () => {
  const raw = { id: 'CSV1C-008', localId: '008', name: '狙射树枭ex', ...factsOf(DECIDUEYE_EX_CN_DETAILS, [{ o: 11835, s: 0, i: 'img/1/1.png' }]) };

  it('атаки и тексты по-китайски, английское имя из PikaQian', () => {
    const card = fromCatalogCard(raw, { docId: 'CSV1C-008_zh-cn', source: 'cn', englishName: 'Decidueye ex' });
    expect(card).toMatchObject({
      name: 'Decidueye ex',
      printedName: '狙射树枭ex',
      source: 'cn',
      hp: 320,
      types: ['Grass'],
      stage: 'Stage2',
      ruleBox: 'ex',
      prizeValue: 2,
      weakness: [{ type: 'Fire', value: '×2' }],
      retreat: 2,
    });
    expect(card.attacks).toHaveLength(1);
    expect(card.attacks![0]).toMatchObject({ name: '狩猎之矢', cost: ['Grass', 'Colorless'], damage: 130, archetype: 'projectile' });
    expect(card.attacks![0]!.text).toContain('备战宝可梦');
    expect(card.abilities![0]!.name).toBe('无拘无束');
  });
});

describe('карта без данных', () => {
  it('категория по имени: базовая энергия, ACE SPEC, иначе неизвестна (null)', () => {
    expect(guessCategory('Fire Energy')).toBe('Energy');
    expect(guessCategory('基本炎エネルギー')).toBe('Energy');
    expect(guessCategory('Prime Catcher')).toBe('Trainer');
    expect(guessCategory('メガゲンガーex')).toBeNull();
  });

  it('source none, без атак', () => {
    expect(emptyCard({ docId: 'x-ko-SV2A-94', source: 'none', name: 'Charizard ex', printedName: '리자몽ex' })).toEqual({
      docId: 'x-ko-SV2A-94',
      name: 'Charizard ex',
      printedName: '리자몽ex',
      category: null,
      source: 'none',
    });
  });
});
