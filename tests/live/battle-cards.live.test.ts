import { beforeAll, describe, expect, it } from 'vitest';
import { toBattleCard } from '@/battle/cards/to-battle-card';
import { setAtlasReader } from '@/lib/atlas/load';
import { readAtlas } from '../atlas';

/**
 * Боевые карты на настоящих базах: npm run test:live. TCGdex (английская и японская карточки),
 * Limitless (перевод и карта вне TCGdex), выгрузка КНР с GitHub (4 МБ). Английское имя китайской карты — из списка карт.
 * TCGdex иногда минуту не отвечает: если упало несколько тестов с ошибкой базы, прогон повторяют.
 */
beforeAll(() => setAtlasReader(readAtlas));

describe('toBattleCard на настоящих данных', () => {
  it('английская ex: Charizard ex из Obsidian Flames', async () => {
    const card = await toBattleCard('sv03-125');
    expect(card).toMatchObject({ name: 'Charizard ex', category: 'Pokemon', source: 'tcgdex', hp: 330, stage: 'Stage2', ruleBox: 'ex', prizeValue: 2 });
    expect(card.attacks![0]).toMatchObject({ name: 'Burning Darkness', damage: 180, damageMod: '+', cost: ['Fire', 'Fire'] });
    expect(card.abilities![0]!.name).toBe('Infernal Reign');
    expect(card.image!.high).toMatch(/\/high\.webp$/);
  });

  it('японская из TCGdex: リザードンex SV2a 006 с английским текстом Limitless', async () => {
    const card = await toBattleCard('SV2a-006_ja');
    expect(card).toMatchObject({ name: 'Charizard ex', printedName: 'リザードンex', source: 'tcgdex', hp: 330, ruleBox: 'ex' });
    expect(card.attacks!.map((attack) => attack.name)).toEqual(['Brave Wing', 'Explosive Whirlpool']);
    expect(card.attacks![0]!.text).toMatch(/damage counters/);
    expect(card.attacks![0]!.printedName).toBe('ブレイブウイング');
  });

  it('японская вне TCGdex: メガゲンガーex MBG 003 из Limitless после сверки имени', async () => {
    const printed = { name: 'メガゲンガーex', englishName: 'Mega Gengar ex', number: '003', total: '021', setCode: 'MBG' };
    const card = await toBattleCard('x-ja-MBG-3', { printed });
    expect(card).toMatchObject({ name: 'Mega Gengar ex', source: 'limitless', hp: 350, ruleBox: 'Mega ex', prizeValue: 3, types: ['Darkness'] });
    expect(card.attacks![0]).toMatchObject({ name: 'Void Gale', damage: 230, cost: ['Darkness', 'Darkness'] });
    expect(card.abilities![0]!.text).toMatch(/fewer Prize/);
    expect(card.image!.high).toContain('MBG_3_R_JP_LG.png');
  });

  it('японская вне TCGdex с чужим кодом сета: M1L вместо MBG — данных нет', async () => {
    const printed = { name: 'メガゲンガーex', englishName: 'Mega Gengar ex', number: '003', total: '021', setCode: 'M1L' };
    const card = await toBattleCard('x-ja-M1L-3', { printed });
    expect(card.source).toBe('none');
  });

  it('китайская КНР: тексты по-китайски из выгрузки официальной базы', async () => {
    const card = await toBattleCard('CSV1C-008_zh-cn');
    expect(card).toMatchObject({ name: 'Decidueye ex', printedName: '狙射树枭ex', source: 'cn', category: 'Pokemon', ruleBox: 'ex', prizeValue: 2 });
    expect(card.hp).toBeGreaterThan(0);
    expect(card.attacks!.length).toBeGreaterThan(0);
    expect(card.attacks![0]!.text).toMatch(/[一-鿿]/);
    expect(card.image!.high).toMatch(/\.png$/);
  }, 120_000);

  it('тренер ACE SPEC: Secret Box', async () => {
    const card = await toBattleCard('sv06-163');
    expect(card).toMatchObject({ name: 'Secret Box', category: 'Trainer', trainerType: 'Item', aceSpec: true, source: 'tcgdex' });
    expect(card.effectKey).toMatch(/^you can use this card only if you discard 3 other cards/);
  });

  it('Radiant: Radiant Blastoise — один приз', async () => {
    const card = await toBattleCard('swsh10.5-018');
    expect(card).toMatchObject({ ruleBox: 'Radiant', prizeValue: 1 });
  });
});
