import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Atlas } from '@/lib/atlas/format';
import { cardFacts, listedDeckInfo, listedFacet, listedFacts, listedProduct, productOf, setSize } from '@/lib/atlas/listed';
import { openAtlas, setAtlasReader } from '@/lib/atlas/load';
import { twinOf } from '@/lib/atlas/twin';
import { createCardData } from '@/lib/card-data';
import { recordView } from '@/lib/card-view';
import { customCard, type OwnedCard, type PrintedCard } from '@/lib/collection';
import type { CardLanguage, TcgdexLanguage } from '@/lib/languages';
import { setNames } from '@/lib/set-names';
import { readAtlas } from '../atlas';

/** Что экраны берут из списков карт вместо запросов: имя, сет, сканы, тип, товар TCGplayer, японская пара. */
const lists = {} as Record<TcgdexLanguage, Atlas>;
beforeAll(async () => {
  setAtlasReader(readAtlas);
  for (const lang of ['en', 'ja', 'ko', 'zh-tw', 'zh-cn', 'id', 'th'] as const) lists[lang] = (await openAtlas(lang))!;
});
afterAll(() => setAtlasReader(() => Promise.reject(new Error('списка нет'))));

const base = { count: 1, addedAt: null, updatedAt: null };
const inCatalog = (cardId: string, setId: string, catalog: TcgdexLanguage, lang: CardLanguage = catalog): OwnedCard => ({
  ...base,
  docId: lang === 'en' ? cardId : `${cardId}_${lang}`,
  cardId,
  catalog,
  setId,
  lang,
  printed: null,
});
const asPrinted = (lang: CardLanguage, printed: PrintedCard): OwnedCard => {
  const { docId, setId } = customCard(lang, printed);
  return { ...base, docId, cardId: null, catalog: null, setId, lang, printed };
};

describe('карта альбома по списку', () => {
  it('японская карта каталога: напечатанное и английское имя, сет, число карт', () => {
    const card = inCatalog('PCG5-065', 'PCG5', 'ja');
    const facts = listedFacts(card);
    expect(facts).toMatchObject({
      name: 'ビブラーバ',
      englishName: 'Vibrava',
      localId: '065',
      setName: 'まぼろしの森',
      printedTotal: 86,
      listed: 'PCG5-065',
    });
    expect(setNames({ ...recordView(card), ...facts }).primary).toBe('Mirage Forest');
  });

  it('у английской карты второго имени нет, а скан есть', () => {
    const facts = listedFacts(inCatalog('sv03-125', 'sv03', 'en'))!;
    expect(facts).toMatchObject({ name: 'Charizard ex', englishName: null, printedTotal: 197 });
    expect(facts.image).toContain('sv03/125');
  });

  it('добавленная как напечатана, а теперь известная каталогу — карта каталога, ID записи прежний', () => {
    const card = asPrinted('ja', { name: 'メガゲンガーex', englishName: 'Mega Gengar ex', number: '003', total: '021', setCode: 'MBG' });
    expect(listedFacts(card)).toMatchObject({ cardId: 'MBG-003', catalog: 'ja', setId: 'MBG', printed: null, name: 'メガゲンガーex' });
    expect(card.docId).toBe('x-ja-MBG-3');
  });

  it('карта колоды, которой нет в каталоге, лежит в альбоме со своей колодой', () => {
    const card = asPrinted('ja', { name: 'フライゴン', englishName: 'Flygon', number: '011', total: '019', setCode: null });
    const facts = listedFacts(card)!;
    expect(facts).toMatchObject({ group: 'ja:tp24125', listed: 'tp:612915', printedTotal: 19 });
    expect(facts.printed).toBeUndefined();
  });

  it('чужое имя под тем же номером — карты в списке нет', () => {
    expect(listedFacts(asPrinted('ja', { name: 'ピカチュウ', englishName: 'Pikachu', number: '011', total: '019', setCode: null }))).toBeNull();
    expect(listedFacts(asPrinted('other', { name: 'Flygon', englishName: 'Flygon', number: '011', total: '019', setCode: null }))).toBeNull();
  });

  it('китайские промо 30th-P: после дроби — код, а не число', () => {
    const facts = listedFacts(inCatalog('30thSCZSLH-028', '30thSCZSLH', 'zh-cn'))!;
    expect(facts).toMatchObject({ name: '太阳伊布ex', englishName: 'Espeon ex', localId: '028', total: '30th-P', printedTotal: null });
  });

  it('число карт у старых сетов, где его не печатали, — последний номер', () => {
    const size = (id: string) => setSize(lists.ja, lists.ja.set(id)!);
    expect(size('PMCG1')).toBe(102);
    expect(size('SV2a')).toBe(165);
    expect(size('tp24125')).toBe(19);
  });

  it('тип и редкость для фильтров, категория и стадия для колоды — без запросов', () => {
    expect(listedFacet(inCatalog('sv03-125', 'sv03', 'en'))).toEqual({ types: ['darkness'], rarity: 'Double Rare' });
    expect(listedFacet(inCatalog('CSV1C-161', 'CSV1C', 'zh-cn'))).toMatchObject({ types: ['trainer'] });
    expect(listedDeckInfo(inCatalog('sv03-125', 'sv03', 'en'), 'Charizard ex')).toMatchObject({ category: 'pokemon', basicPokemon: false });
    expect(listedDeckInfo(inCatalog('MBG-001', 'MBG', 'ja'), 'Gastly')).toMatchObject({ category: 'pokemon', basicPokemon: true });
  });

  it('карта списка описывается одинаково в альбоме и на странице сета', () => {
    const { ja } = lists;
    expect(cardFacts(ja, ja.find('PCG5-065'))).toEqual(listedFacts(inCatalog('PCG5-065', 'PCG5', 'ja')));
  });
});

describe('цена карты альбома', () => {
  it('спрошена по карте с экрана, а видна по записи альбома — как бы карта ни была записана', async () => {
    const data = createCardData({
      prices: async () => new Map(),
      versions: async () => new Map(),
      japanese: async () => new Map(),
      rate: async () => null,
      product: listedProduct,
      group: async () => ({ usd: 5.29, kind: 'market', note: 'рынок' }),
      find: async () => null,
      facts: async () => null,
      load: async () => undefined,
      save: async () => undefined,
    });
    const cards = [
      inCatalog('PCG5-065', 'PCG5', 'ja'),
      asPrinted('ja', { name: 'メガゲンガーex', englishName: 'Mega Gengar ex', number: '003', total: '021', setCode: 'MBG' }),
      asPrinted('ja', { name: 'フライゴン', englishName: 'Flygon', number: '011', total: '019', setCode: null }),
      asPrinted('zh-cn', { name: '太阳伊布ex', englishName: null, number: '028', total: '30th-P', setCode: '30thSCZSLH' }),
      asPrinted('ja', { name: 'ピカチュウ', englishName: 'Pikachu', number: '999', total: '998', setCode: 'NEW' }),
    ];
    const views = cards.map((card) => ({ ...recordView(card), ...listedFacts(card) }));
    expect(views.map((view) => view.catalog)).toEqual(['ja', 'ja', null, 'zh-cn', null]);
    await data.refresh(views);
    expect(cards.map((card) => data.get(card)?.price?.u)).toEqual(cards.map(() => 5.29));
    expect(cards.some((card) => data.isSearching(card))).toBe(false);
  });
});

describe('японская пара', () => {
  const twin = (lang: 'ko' | 'zh-tw' | 'zh-cn' | 'id' | 'th', id: string) => {
    const index = lists[lang].find(id);
    if (index < 0) throw new Error(`в списке ${lang} нет ${id}`);
    const at = twinOf(lists[lang], index, lists.ja);
    return at < 0 ? null : lists.ja.idOf(at);
  };

  it('тот же сет, номер и карта', () => {
    expect(twin('ko', 'SV2a-001')).toBe('SV2a-001');
    expect(twin('zh-tw', 'SI-001')).toBe('lt:SI-1');
  });

  it('тот же код, но другой товар: тайваньская SCD — не японская SCd, корейская bd — не Bd. Пара — печать с тем же рисунком', () => {
    expect(twin('zh-tw', 'SCD-001')).toBe('S8-001');
    expect(twin('ko', 'bd-001')).toBe('lt:BGS-5');
  });

  it('вторая половина карты из двух частей и карта с другим именем в другой базе', () => {
    expect(twin('zh-tw', 'al:M6-072')).toBe('M6-072');
    expect(twin('id', 'al:MA7-169')).toBe('M6-071');
    expect(twin('ko', 'al:SP5-002')).toBe('lt:SP5-2');
    expect(twin('zh-tw', 'SI-245')).toBe('lt:SI-245');
  });

  it('тренеры корейских сетов стоят по своему алфавиту: пара — по имени, а не по номеру', () => {
    expect(twin('ko', 'SV2a-162')).toBe('SV2a-161'); // Erika's Invitation
    expect(twin('ko', 'SV2a-161')).toBe('SV2a-163'); // Daisy's Help
    expect(twin('ko', 'SV2a-164')).toBe('SV2a-164'); // Bill's Transfer: номер случайно тот же
  });

  it('два покемона одного вида у разных хозяев поменялись местами', () => {
    expect(twin('ko', 'cp1-016')).toBe('CP1-017'); // Team Magma's Poochyena
    expect(twin('ko', 'cp1-017')).toBe('CP1-016'); // Team Aqua's Poochyena
  });

  it('индонезийский сет из двух японских: карта берётся из того, где она есть', () => {
    expect(twin('id', 'SV9s-001')).toBe('SV9-001');
    expect(twin('id', 'SV9s-006')).toBe('SV9a-002');
    expect(twin('id', 'SV9s-081')).toBe('SV9-059'); // N's Purrloin
    expect(twin('id', 'SV9s-082')).toBe('lt:SVOM-1'); // Marnie's Purrloin: в этих двух сетах её нет, она из колоды
  });

  it('редкой карте — печать той же редкости: у золотой, радужной и с особым рисунком цены свои', () => {
    expect(twin('id', 'SV9s-140')).toBe('SV9a-064'); // Yanma, Art Rare
    expect(twin('id', 'SV9s-160')).toBe('SV9a-076');
    expect(twin('id', 'SV9s-173')).toBe('SV9a-083');
    expect(twin('id', 'SV4s-118')).toBe('SV4K-059');
    expect(twin('id', 'al:SV7s-214')).toBe('SV7-128');
    expect(twin('id', 'al:AS2a-217')).toBe('SM2L-062');
    expect(twin('id', 'al:AS1b-123')).toBe('SM4S-043');
    expect(twin('id', 'al:AS3b-190')).toBe('SM7-099');
    expect(twin('th', 'al:MA1-131')).toBe('M1S-065');
    expect(twin('zh-tw', 'SC1a-167')).toBe('lt:S2-105');
    expect(twin('zh-tw', 'SC1b-160')).toBe('lt:S1W-62');
    expect(twin('zh-tw', 'al:AC1a-181')).toBe('SM8b-244'); // Tapu Bulu GX
    expect(twin('zh-tw', 'al:AS6a-235')).toBe('SM11-108'); // Mewtwo & Mew GX, радужная
  });

  it('одну карту рисовали для сета дважды — у пары тот же рисунок', () => {
    expect(twin('zh-tw', 'al:AS5a-177')).toBe('SM9a-053');
    expect(twin('zh-tw', 'al:AS5a-186')).toBe('SM9-097');
    expect(twin('zh-tw', 'al:AS5a-193')).toBe('SM9-100');
  });

  it('обычная карта сборника — первая печать рисунка, а не перепечатка из колоды или другого сборника', () => {
    expect(twin('id', 'al:AC3b-001')).toBe('SM10-007'); // есть и в SM12a
    expect(twin('th', 'al:AS1a-001')).toBe('SM3p-001');
    expect(twin('zh-tw', 'al:AC1a-001')).toBe('SM3p-001'); // есть и в SM8b, откуда блестящие карты этого сета
    // А у колоды, которая повторяет японскую, — карта той же колоды
    expect(twin('zh-tw', 'al:SVK-001')).toBe('SVK-006');
  });

  it('промо других изданий: номера свои, рисунок японского', () => {
    expect(twin('zh-tw', 'SV-P-050')).toBe('SV-P-098');
    expect(twin('zh-tw', 'SV-P-098')).toBe('SV-P-119');
    expect(twin('zh-tw', 'al:AS5a-204')).toBe('lt:SMP-297');
  });

  it('корейские секретные тренеры: номер по своему алфавиту, пара — по имени', () => {
    expect(twin('ko', 'al:S6a-095')).toBe('tp:570557'); // Umbreon VMAX, радужная
    expect(twin('ko', 'al:S6a-096')).toBe('tp:570559'); // Gordie
    expect(twin('ko', 'sm2plus-057')).toBe('SM2p-057');
    // У японской карты в одной из баз записан другой художник
    expect(twin('ko', 'smxy-173')).toBe('lt:XY-173');
    expect(twin('ko', 'smxy-182')).toBe('lt:XY-184');
  });

  it('у карт для КНР сеты свои: пара — печать с тем же рисунком', () => {
    // Те самые карты: юбилейный набор, а не первые Espeon ex и Umbreon ex из SV8a, которые дешевле в двадцать раз
    expect(twin('zh-cn', '30thSCZSLH-028')).toBe('MF-043');
    expect(twin('zh-cn', '30thSCZSLH-029')).toBe('MF-044');
    expect(twin('zh-cn', 'CSV1C-001')).toBe('SV1V-001');
    expect(twin('zh-cn', '30th-P-02-004')).toBe('M-P-104'); // Chikorita; у источника художник — «Illus.Saboteri»
    expect(twin('zh-cn', '30th-P-03-009')).toBe('M-P-109'); // Mudkip: художник с ошибкой («Sekioji»), пара — по тексту карты
  });

  it('КНР: промо — японское промо, а не карта сета с тем же текстом', () => {
    expect(twin('zh-cn', '30thKPZSTTZ1-032')).toBe('lt:MP-151'); // Greninja ex есть и в M6a, рисунок там другой
    expect(twin('zh-cn', '30thKPZSTTZ2-033')).toBe('lt:MP-153'); // Sylveon ex
  });

  it('КНР: карту печатали много раз — берётся печать своей эпохи', () => {
    expect(twin('zh-cn', 'CSM1aC-130')).toBe('SM1S-057'); // Exp. Share
    expect(twin('zh-cn', 'CSV1C-115')).toBe('SV1S-072');
  });

  it('КНР: из печатей одного рисунка берётся та, что в сете-близнеце', () => {
    expect(twin('zh-cn', 'CSV9.5C-055')).toBe('SV8a-049'); // Walking Wake ex есть и в SV5K
    expect(twin('zh-cn', '30thC-164')).toBe('M6a-164'); // Arceus VSTAR из S9 — та же картинка
  });

  it('КНР: редкой карте — редкая печать, блестящей — из сета блестящих', () => {
    expect(twin('zh-cn', 'CSV1C-161')).toBe('SV1V-104'); // Arven, Special Art Rare
    expect(twin('zh-cn', 'CSM1cC-154')).toBe('SM8b-170'); // Quagsire, Shiny Rare
    expect(twin('zh-cn', '151C-186')).toBe('SV4a-336'); // Shiny Super Rare: печать своего класса, а не первая
    expect(twin('zh-cn', 'CSM2bC-188')).toBe('SM12a-222');
    expect(twin('zh-cn', 'CSM1cC-197')).toBe('SM8b-226');
    expect(twin('zh-cn', 'CS1bC-192')).toBe('tp:568586'); // Zacian V, золотой
    // Редкая карта с рисунком, которого в Японии не было: пары нет, чужая цена хуже, чем никакой
    expect(twin('zh-cn', 'CSV8C-255')).toBeNull(); // Carmine
  });

  it('КНР: у радужных и золотых карт японский художник неизвестен — пара по тексту карты', () => {
    expect(twin('zh-cn', 'CS1aC-203')).toBe('tp:568695'); // Toxtricity VMAX, Hyper Rare
    expect(twin('zh-cn', 'CS1aC-197')).toBe('lt:S4a-315'); // она же, Shiny
    expect(twin('zh-cn', 'CSM1aC-207')).toBe('SM2K-060'); // Field Blower, золотая
  });

  it('КНР: редких печатей одного рисунка в сете две — порядок у изданий общий', () => {
    expect(twin('zh-cn', 'CS6.1C-009')).toBe('S9-113');
    expect(twin('zh-cn', 'CS6.1C-018')).toBe('S9-121');
  });

  it('товар TCGplayer: свой у английских и японских, у остальных азиатских — японской пары', async () => {
    const product = (lang: TcgdexLanguage, id: string) => productOf(lists[lang], lists[lang].find(id));
    expect(await product('en', 'sv03-125')).toEqual({ productId: 509879, groupId: 23228, category: 3 });
    expect(await product('ja', 'PCG5-065')).toEqual({ productId: 611787, groupId: 24101, category: 85 });
    expect(await product('ko', 'SV2a-001')).toEqual({ productId: 566346, groupId: 23599, category: 85 });
    expect(await product('zh-cn', '30thSCZSLH-028')).toEqual({ productId: 716780, groupId: 24856, category: 85 });
    expect(await product('zh-cn', 'CSV8C-255')).toBeNull();
  });
});
