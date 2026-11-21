import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CatalogError } from '@/lib/tcgdex';
import {
  CHARIZARD_EX_EN,
  CHARIZARD_EX_JA,
  CHARIZARD_EX_LIMITLESS_EN,
  MEGA_GENGAR_LIMITLESS_EN,
  MEGA_GENGAR_LIMITLESS_JP,
  SECRET_BOX_EN,
} from './fixtures';

const cards = new Map<string, unknown>();
const catalogCard = vi.fn(async (id: string, lang: string) => {
  const found = cards.get(`${lang}:${id}`);
  if (found === 'offline') throw new CatalogError('unavailable');
  if (!found) throw new CatalogError('not-found');
  return structuredClone(found);
});
const texts = new Map<string, { original: Record<string, unknown>; english: Record<string, unknown> | null }>();
const japaneseCardText = vi.fn(async (set: string, number: string) => texts.get(`${set}:${Number(number)}`) ?? null);
const findJapaneseCard = vi.fn(async (set: string, number: string) =>
  set === 'MBG' && Number(number) === 3 ? { set: 'MBG', number: '3', name: 'メガゲンガーex', englishName: 'Mega Gengar ex' } : null,
);
const cnEnglishName = vi.fn(async () => 'Decidueye ex');

vi.mock('@/lib/catalog', () => ({ catalog: { card: (id: string, lang: string) => catalogCard(id, lang) } }));
vi.mock('@/lib/cn-catalog', () => ({ cnCatalog: { englishName: () => cnEnglishName() } }));
vi.mock('@/lib/limitless', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/limitless')>()),
  japaneseCardText: (set: string, number: string) => japaneseCardText(set, number),
  findJapaneseCard: (set: string, number: string) => findJapaneseCard(set, number),
}));

// Общий загрузчик карточек — свой на каждый тест, иначе карточка из прошлого теста осталась бы в памяти
const details = await import('@/lib/card-details');
let store = details.createDetailStore();
vi.mock('@/lib/card-details', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/card-details')>();
  return {
    ...actual,
    get cardDetails() {
      return store;
    },
  };
});

const { parseDocId, resetBattleCardsForTests, sameShape, toBattleCard } = await import('@/battle/cards/to-battle-card');

beforeEach(() => {
  store = details.createDetailStore();
  cards.clear();
  texts.clear();
  vi.clearAllMocks();
  resetBattleCardsForTests();
});

describe('parseDocId', () => {
  it.each([
    ['sv03-125', 'en', false, 'sv03-125'],
    ['sv03.5-006_fr', 'fr', false, 'sv03.5-006'],
    ['SV2a-094_ja', 'ja', false, 'SV2a-094'],
    ['CSV1C-161_zh-cn', 'zh-cn', false, 'CSV1C-161'],
    ['PROMO-SVP.11_zh-cn', 'zh-cn', false, 'PROMO-SVP.11'],
    ['x-ja-MBG-3', 'ja', true, 'MBG-3'],
    ['x-zh-tw-SV2A-94', 'zh-tw', true, 'SV2A-94'],
    ['sv03-125_other', 'other', false, 'sv03-125'],
  ] as const)('%s', (docId, lang, custom, cardId) => {
    expect(parseDocId(docId)).toEqual({ lang, custom, cardId });
  });
});

describe('toBattleCard', () => {
  it('английская карта — карточка TCGdex, картинки high и low', async () => {
    cards.set('en:sv03-125', CHARIZARD_EX_EN);
    const card = await toBattleCard('sv03-125');
    expect(card).toMatchObject({ name: 'Charizard ex', source: 'tcgdex', prizeValue: 2 });
    expect(card.image).toEqual({
      high: 'https://assets.tcgdex.net/en/sv/sv03/125/high.webp',
      low: 'https://assets.tcgdex.net/en/sv/sv03/125/low.webp',
    });
    // Две копии одной карты — один разбор и один запрос
    await toBattleCard('sv03-125');
    expect(catalogCard).toHaveBeenCalledTimes(1);
  });

  it('французская карта — та же английская карточка', async () => {
    cards.set('en:sv06-163', SECRET_BOX_EN);
    const card = await toBattleCard('sv06-163_fr');
    expect(card).toMatchObject({ docId: 'sv06-163_fr', name: 'Secret Box', aceSpec: true, source: 'tcgdex' });
    expect(catalogCard).toHaveBeenCalledWith('sv06-163', 'en');
  });

  it('японская карта TCGdex — английские тексты из перевода Limitless', async () => {
    cards.set('ja:SV2a-006', CHARIZARD_EX_JA);
    texts.set('SV2a:6', { original: {}, english: CHARIZARD_EX_LIMITLESS_EN });
    const card = await toBattleCard('SV2a-006_ja');
    expect(card).toMatchObject({ name: 'Charizard ex', printedName: 'リザードンex', source: 'tcgdex' });
    expect(card.attacks!.map((attack) => attack.name)).toEqual(['Brave Wing', 'Explosive Whirlpool']);
    expect(japaneseCardText).toHaveBeenCalledWith('SV2a', '006');
  });

  it('японская карта TCGdex без скана — скан Limitless', async () => {
    const { image: _, ...withoutImage } = CHARIZARD_EX_JA;
    cards.set('ja:SV2a-006', withoutImage);
    const card = await toBattleCard('SV2a-006_ja');
    expect(card.image?.high).toContain('/tpc/SV2a/SV2a_6_R_JP_LG.png');
    expect(card.image?.low).toContain('/tpc/SV2a/SV2a_6_R_JP_SM.png');
  });

  it('японская карта вне TCGdex — JSON Limitless после сверки имени', async () => {
    texts.set('MBG:3', { original: MEGA_GENGAR_LIMITLESS_JP, english: MEGA_GENGAR_LIMITLESS_EN });
    const printed = { name: 'メガゲンガーex', englishName: 'Mega Gengar ex', number: '003', total: '021', setCode: 'MBG' };
    const card = await toBattleCard('x-ja-MBG-3', { printed });
    expect(card).toMatchObject({ name: 'Mega Gengar ex', source: 'limitless', ruleBox: 'Mega ex', prizeValue: 3, hp: 350 });
    expect(card.image?.high).toContain('/tpc/MBG/MBG_3_R_JP_LG.png');
  });

  it('японская карта вне TCGdex с чужим именем под этим кодом — без данных', async () => {
    texts.set('MBG:3', { original: MEGA_GENGAR_LIMITLESS_JP, english: MEGA_GENGAR_LIMITLESS_EN });
    const printed = { name: 'メガフシギバナex', englishName: 'Mega Venusaur ex', number: '003', total: '021', setCode: 'MBG' };
    const card = await toBattleCard('x-ja-MBG-3', { printed });
    expect(card).toMatchObject({ name: 'Mega Venusaur ex', printedName: 'メガフシギバナex', source: 'none' });
    expect(card.attacks).toBeUndefined();
    expect(card.image).toBeUndefined();
  });

  it('карта «как есть» без напечатанного и на другом языке — без данных', async () => {
    expect(await toBattleCard('x-ja-MBG-3')).toMatchObject({ source: 'none' });
    const printed = { name: '리자몽ex', englishName: 'Charizard ex', number: '6', total: '165', setCode: 'SV2a' };
    expect(await toBattleCard('x-ko-SV2A-6', { printed })).toMatchObject({ source: 'none', name: 'Charizard ex', printedName: '리자몽ex' });
  });

  it('корейская карта — японская пара, корейские имя и скан', async () => {
    cards.set('ko:SV2a-006', { id: 'SV2a-006', localId: '006', name: '리자몽ex', image: 'https://pokemoncard.co.kr/x.webp', category: 'Pokemon', hp: 330 });
    cards.set('ja:SV2a-006', CHARIZARD_EX_JA);
    texts.set('SV2a:6', { original: {}, english: CHARIZARD_EX_LIMITLESS_EN });
    const card = await toBattleCard('SV2a-006_ko');
    expect(card).toMatchObject({ name: 'Charizard ex', printedName: '리자몽ex', source: 'tcgdex', hp: 330 });
    expect(card.image).toEqual({ high: 'https://pokemoncard.co.kr/x.webp', low: 'https://pokemoncard.co.kr/x.webp' });
  });

  it('корейская карта без пары в TCGdex — JSON Limitless', async () => {
    cards.set('ko:MBG-3', { id: 'MBG-3', localId: '3', name: '메가팬텀ex', category: 'Pokemon', hp: 350 });
    texts.set('MBG:3', { original: MEGA_GENGAR_LIMITLESS_JP, english: MEGA_GENGAR_LIMITLESS_EN });
    const card = await toBattleCard('MBG-3_ko');
    expect(card).toMatchObject({ name: 'Mega Gengar ex', printedName: '메가팬텀ex', source: 'limitless' });
  });

  it('корейская карта с другим здоровьем у японской пары — без данных', async () => {
    cards.set('ko:MBG-3', { id: 'MBG-3', localId: '3', name: '다른카드', category: 'Pokemon', hp: 70 });
    texts.set('MBG:3', { original: MEGA_GENGAR_LIMITLESS_JP, english: MEGA_GENGAR_LIMITLESS_EN });
    expect(await toBattleCard('MBG-3_ko')).toMatchObject({ source: 'none', name: '다른카드' });
  });

  it('тайваньская карта: перевод берётся, только если форма карты совпала', async () => {
    cards.set('zh-tw:SV2a-006', { ...CHARIZARD_EX_JA, name: '噴火龍ex' });
    texts.set('SV2a:6', { original: {}, english: CHARIZARD_EX_LIMITLESS_EN });
    expect((await toBattleCard('SV2a-006_zh-tw')).name).toBe('Charizard ex');
    resetBattleCardsForTests();
    texts.set('SV2a:6', { original: {}, english: { ...CHARIZARD_EX_LIMITLESS_EN, hp: 70 } });
    const other = await toBattleCard('SV2a-006_zh-tw');
    expect(other.name).toBe('噴火龍ex');
    expect(other.attacks![0]!.name).toBe('ブレイブウイング');
  });

  it('китайская карта КНР — тексты каталога, английское имя', async () => {
    cards.set('zh-cn:CSV1C-008', {
      id: 'CSV1C-008',
      localId: '008',
      name: '狙射树枭ex',
      image: 'https://raw.githubusercontent.com/duanxr/PTCG-CHS-Datasets/main/img/1/1.png',
      category: 'Pokemon',
      hp: 320,
      types: ['Grass'],
      attacks: [{ name: '狩猎之矢', cost: ['Grass', 'Colorless'], damage: '130', effect: '给对手的1只备战宝可梦，也造成30伤害。' }],
    });
    const card = await toBattleCard('CSV1C-008_zh-cn');
    expect(card).toMatchObject({ name: 'Decidueye ex', printedName: '狙射树枭ex', source: 'cn' });
    expect(card.image!.high).toBe(card.image!.low);
    expect(card.attacks![0]).toMatchObject({ name: '狩猎之矢', damage: 130 });
  });

  it('язык other — похожая карта: имя и картинка, без данных', async () => {
    cards.set('en:sv03-125', CHARIZARD_EX_EN);
    const card = await toBattleCard('sv03-125_other');
    expect(card).toMatchObject({ name: 'Charizard ex', source: 'none', category: 'Pokemon' });
    expect(card.image).toBeDefined();
    expect(card.attacks).toBeUndefined();
  });

  it('карты нет в каталоге — без данных; нет связи — ошибка, и в следующий раз снова запрос', async () => {
    expect(await toBattleCard('sv99-001')).toMatchObject({ source: 'none', name: 'sv99-001' });
    cards.set('en:sv03-125', 'offline');
    await expect(toBattleCard('sv03-125')).rejects.toThrow(CatalogError);
    cards.set('en:sv03-125', CHARIZARD_EX_EN);
    expect(await toBattleCard('sv03-125')).toMatchObject({ source: 'tcgdex' });
  });
});

describe('sameShape', () => {
  it('сверяет категорию, здоровье, число атак и урон', () => {
    expect(sameShape(CHARIZARD_EX_JA, CHARIZARD_EX_LIMITLESS_EN)).toBe(true);
    expect(sameShape(CHARIZARD_EX_JA, { ...CHARIZARD_EX_LIMITLESS_EN, a2_dmg: '300' })).toBe(false);
    expect(sameShape(CHARIZARD_EX_JA, { ...CHARIZARD_EX_LIMITLESS_EN, card_type: 'trainer' })).toBe(false);
    // Атак в данных нет (корейская выгрузка без текстов) — только здоровье
    expect(sameShape({ category: 'Pokemon', hp: 330 }, CHARIZARD_EX_LIMITLESS_EN)).toBe(true);
  });
});
