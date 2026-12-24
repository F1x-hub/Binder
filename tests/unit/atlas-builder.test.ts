import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { packAtlas, type AtlasCardInput } from '@/lib/atlas/format';
import { artistName, emptyCard, emptySet, tidy } from '@/lib/atlas/input';
import { typenullKind, typenullName } from '@/lib/ko-catalog';
import type { Product } from '@/lib/atlas/product';
import { compare } from '../../scripts/atlas/compare';
import { secretsOf } from '../../scripts/atlas/collections';
import { completeProducts, settleFacts, settleStages } from '../../scripts/atlas/facts';
import { inKoreanOrder } from '../../scripts/atlas/korea';
import { addParts, addSlot, attachRest, draftOf, fillFromOfficial, finish, settleByEnglish, settleNames, settleRarities, twinCard, type Draft } from '../../scripts/atlas/merge';
import { registerSpecies, speciesIn, Translator, withSpeciesOf } from '../../scripts/atlas/names';
import { pairNames } from '../../scripts/atlas/pairs';
import { pagesByNumber, pagesToRead } from '../../scripts/atlas/places';
import { plain } from '../../scripts/atlas/read';
import { complete, japanesePrints, ranges, settleSecrets, type Print } from '../../scripts/atlas/secrets';
import { settleArtists } from '../../scripts/atlas/toplo';

/** Сборка списков карт (scripts/atlas): откуда у карты английское имя. Таблицы видов здесь свои, выгрузки не нужны. */
registerSpecies('en', new Map([[6, 'Charizard'], [88, 'Grimer'], [89, 'Muk'], [94, 'Gengar'], [105, 'Marowak'], [104, 'Cubone'], [126, 'Magmar'], [282, 'Gardevoir'], [343, 'Baltoy'], [654, 'Braixen'], [719, 'Diancie']]));
registerSpecies('ja', new Map([[6, 'リザードン'], [94, 'ゲンガー'], [105, 'ガラガラ'], [104, 'カラカラ'], [150, 'ミュウツー'], [151, 'ミュウ'], [282, 'サーナイト']]));
registerSpecies('ko', new Map([[126, '마그마'], [282, '가디안'], [343, '오뚝군'], [719, '디안시']]));
registerSpecies('zh-tw', new Map([[88, '臭泥'], [89, '臭臭泥'], [6, '噴火龍'], [654, '長尾火狐']]));

const trainer = (name: string, illustrator: string, kind = 'Item', english: string | null = null): AtlasCardInput =>
  emptyCard({ id: name, source: 'catalog', number: '1', name, category: 'Trainer', kind, illustrator, english });
const pokemon = (name: string, english: string | null, fields: Partial<AtlasCardInput> = {}): AtlasCardInput =>
  emptyCard({ id: name, source: 'catalog', number: '1', name, category: 'Pokemon', hp: 100, english, ...fields });
const finished = (card: AtlasCardInput): string | null => {
  const draft = draftOf(emptySet({ id: 'A', name: 'A' }), 'тест');
  addSlot(draft, { card });
  return finish(draft).cards[0]!.english;
};

describe('виды в имени карты', () => {
  const dex = (name: string, lang: string) => speciesIn(name, lang).map((hit) => hit.dex);

  it('длинное имя раньше короткого внутри него', () => {
    expect([dex('ミュウツーex', 'ja'), dex('ミュウex', 'ja'), dex('リザードン&ゲンガーGX', 'ja')]).toEqual([[150], [151], [6, 94]]);
  });

  it('две карты одного вида в паре — не чужой вид внутри имени', () => {
    expect(dex('臭臭泥&阿羅拉 臭臭泥GX', 'zh-tw')).toEqual([89]);
  });

  it('корейские команды и «мега» не принимаются за покемонов', () => {
    expect([dex('마그마단의 오뚝군', 'ko'), dex('마그마', 'ko'), dex('메가디안시 ex', 'ko'), dex('메가가디안 ex', 'ko')]).toEqual([[343], [126], [719], [282]]);
  });
});

describe('перевод имён', () => {
  it('приставка и механика переводятся отдельно от вида', () => {
    const toEnglish = new Translator('ja', 'en');
    toEnglish.learn('わるいリザードン', 'Dark Charizard');
    toEnglish.learn('メガゲンガーex', 'Mega Gengar ex');
    expect([toEnglish.translate('わるいゲンガー'), toEnglish.translate('メガリザードンex'), toEnglish.translate('サーナイトGX'), toEnglish.translate('ひかるゲンガー')]).toEqual(['Dark Gengar', 'Mega Charizard ex', 'Gardevoir GX', null]);
  });

  it('пара покемонов складывается из видов', () => {
    expect(new Translator('zh-tw', 'en').translate('噴火龍&長尾火狐GX')).toBe('Charizard & Braixen-GX');
  });

  it('вид в английском имени — тот же, что в напечатанном', () => {
    expect(withSpeciesOf('わるいガラガラ', 'ja', 'Dark Cubone')).toBe('Dark Marowak');
    expect(withSpeciesOf('ガラガラ', 'ja', 'Marowak')).toBeNull();
  });
});

describe('механика в английском имени', () => {
  it.each([
    ['ライボルトex', 'Manectric EX', null, 'Manectric ex'],
    ['ライボルトEX', 'Manectric ex', null, 'Manectric EX'],
    ['MサーナイトEX', 'Gardevoir EX', 'MEGA', 'M Gardevoir EX'],
    ['ゲンシカイオーガEX', 'Primal Kyogre EX', 'MEGA', 'Primal Kyogre EX'],
    ['メガゲンガーex', 'Mega Gengar ex', 'Stage2', 'Mega Gengar ex'],
    ['リザードン', 'Charizard', null, 'Charizard'],
  ])('%s: %s → %s', (name, english, kind, wanted) => {
    expect(finished(pokemon(name, english, { kind }))).toBe(wanted);
  });
});

describe('согласие имён', () => {
  it('одно напечатанное имя тренера — одно английское: решает большинство', () => {
    const draft = draftOf(emptySet({ id: 'A', name: 'A' }), 'тест');
    const cards = ['Nest Ball', 'Nest Ball', 'Switch', null].map((english) => trainer('ネストボール', 'A', 'Item', english));
    for (const card of cards) addSlot(draft, { card });
    expect(settleNames([draft], 'ja')).toBe(2);
    expect(cards.map((card) => card.english)).toEqual(['Nest Ball', 'Nest Ball', 'Nest Ball', 'Nest Ball']);
  });

  it('имя, выведенное из английского, видом не проверяется', () => {
    const draft = draftOf(emptySet({ id: 'A', name: 'A' }), 'тест');
    const card = pokemon('カラカラ', 'Marowak');
    addSlot(draft, { card, japaneseNamed: false });
    expect(settleNames([draft], 'ja', (slot) => Boolean(slot.japaneseNamed))).toBe(0);
    expect(card.english).toBe('Marowak');
  });
});

describe('вид карты', () => {
  const drafted = (...cards: AtlasCardInput[]) => {
    const draft = draftOf(emptySet({ id: 'A', name: 'A' }), 'тест');
    for (const card of cards) addSlot(draft, { card });
    return draft;
  };

  it('у одного имени вид один: решает большинство, а сведения чужой карты стираются', () => {
    const wrong = pokemon('寶可夢交替', 'Switch', { hp: 30, types: ['Psychic'], dexIds: [173], illustrator: 'Tika Matsuno' });
    const draft = drafted(wrong, trainer('寶可夢交替', 'A', 'Item', 'Switch'), trainer('寶可夢交替', 'B', 'Item', 'Switch'));
    settleNames([draft], 'zh-tw');
    expect(wrong).toMatchObject({ category: 'Trainer', kind: 'Item', hp: null, types: [], dexIds: [], illustrator: null });
  });

  it('имена, которые отличает только дакутен, — разные карты', () => {
    const paras = pokemon('パラ', 'Paras', { hp: 40 });
    settleNames([drafted(paras, trainer('ハラ', 'A', 'Supporter', 'Hala'), trainer('ハラ', 'B', 'Supporter', 'Hala'))], 'ja', () => false);
    expect(paras).toMatchObject({ category: 'Pokemon', hp: 40 });
  });

  it('официальная база говорит «тренер», а TCGdex «покемон» — верим официальной', () => {
    const card = pokemon('巢穴球', null, { hp: 70, types: ['Lightning'], dexIds: [848] });
    fillFromOfficial({ card }, { path: '', name: '巢穴球', number: '091', card_type: 'Item', author: ['Studio Bora Inc.'] } as never, 'zh-tw');
    expect(card).toMatchObject({ category: 'Trainer', hp: null, types: [], dexIds: [], illustrator: 'Studio Bora Inc.' });
  });

  it('у тренера с HP пара находится и там, где HP не записан', () => {
    const twin = drafted(trainer('古びたかいの化石', 'A'));
    twin.slots[0]!.card.hp = 60;
    expect(twinCard({ card: trainer('陳舊的貝殼化石', 'A') }, twin)).toBe(twin.slots[0]);
    expect(twinCard({ card: pokemon('臭泥', null, { hp: null }) }, drafted(pokemon('ベトベター', 'Grimer')))).toBeNull();
  });

  it('товар ложится по одному номеру, если остальные товары группы — тот же сет', () => {
    const product = (id: number, name: string, number: string, hp: number | null = null): Product => ({
      id, name, number, total: null, hp, types: [], stage: null, rarity: 'Uncommon', kind: hp ? 'Fire' : 'Supporter', attacks: [], damages: '', retreat: null, image: true, text: null,
    });
    const at = (card: AtlasCardInput, number: string) => ({ ...card, id: `A-${number}`, number });
    const draft = drafted(at(pokemon('A', 'Charizard'), '1'), at(pokemon('B', 'Gengar'), '2'), at(trainer('C', 'X', 'Supporter', 'Limitless Name'), '3'));
    const products = [product(1, 'Charizard', '1', 100), product(2, 'Gengar', '2', 100), product(3, 'Official Name', '3')];
    expect(attachRest([[draft, products]])).toBe(3);
    expect(draft.slots.map(({ card }) => card.product)).toEqual([1, 2, 3]);
    // Та же группа у чужого сета: HP под теми же номерами другой
    const other = drafted(at(pokemon('A', 'Muk', { hp: 60 }), '1'), at(pokemon('B', 'Grimer', { hp: 50 }), '2'), at(trainer('C', 'X'), '3'));
    expect(attachRest([[other, products]])).toBe(0);
  });
});

/** Сет из этих карт: номера подряд, если у карты нет своего. */
const drafted = (id: string, cards: AtlasCardInput[], date: string | null = null): Draft => {
  const draft = draftOf(emptySet({ id, name: id, date }), 'тест');
  for (const card of cards) addSlot(draft, { card });
  return draft;
};

describe('HP, тип и стадия — по японской карте', () => {
  const card = (name: string, hp: number, attacks: string[], fields: Partial<AtlasCardInput> = {}) =>
    pokemon(name, 'Scizor GX', { hp, types: ['Metal'], kind: 'Stage1', illustrator: 'PLANETA Tsuji', attacksEnglish: attacks, ...fields });

  it('ошибка сайта исправляется, а атаку GX японские базы пропускают', () => {
    const wrong = card('巨鉗螳螂GX', 90, ['Steel Wing', 'Cross Poison', 'Dangerous Rogue GX'], { types: ['Grass'], kind: 'Basic' });
    expect(settleFacts([drafted('AC1b', [wrong], '2019-05')], [drafted('SM6b', [card('ハッサムGX', 210, ['Steel Wing', 'Cross Poison'])], '2018-05')], 'zh-tw')).toHaveLength(3);
    expect(wrong).toMatchObject({ hp: 210, types: ['Metal'], kind: 'Stage1' });
  });

  it('другой художник или другие атаки — другая карта', () => {
    const [other, same] = [card('巨鉗螳螂GX', 90, ['Steel Wing'], { illustrator: 'sadaji' }), card('巨鉗螳螂GX', 90, ['Bullet Punch'])];
    expect(settleFacts([drafted('AC1b', [other, same], '2019-05')], [drafted('SM6b', [card('ハッサムGX', 210, ['Steel Wing'])], '2018-05')], 'zh-tw')).toEqual([]);
  });

  it('у японских печатей этой карты бывает и такой HP — карта остаётся как есть', () => {
    // Magmar из CP6: в 1996 году у него было 50, в 2016-м — 80
    const magmar = card('마그마', 80, ['Fire Punch', 'Flamethrower']);
    const japan = [drafted('PMCG3', [card('ブーバー', 50, ['Fire Punch', 'Flamethrower'])]), drafted('CP6', [card('ブーバー', 80, ['Fire Punch', 'Fire Blast'])], '2016-09')];
    expect(settleFacts([drafted('cp6', [magmar], '2016-10')], japan, 'ko')).toEqual([]);
  });

  it('далёкая по годам печать, у которой атак не знаем, чужой HP не подтверждает', () => {
    const pikachu = card('Pikachu', 50, [], { attacks: ['Thunder Shock'] });
    const japan = [drafted('SV-P', [card('ピカチュウ', 70, ['Thunder Shock'])], '2025-01'), drafted('M6a', [card('ピカチュウ', 50, [])], '2026-10')];
    expect(settleFacts([drafted('svp', [pikachu], '2025-02')], japan, 'en')).toEqual([expect.stringContaining('50 → 70')]);
  });

  it('японские карты, вышедшие позже чем через четыре года, — перепечатка', () => {
    expect(settleFacts([drafted('AC1b', [card('巨鉗螳螂GX', 90, ['Steel Wing'])], '2019-05')], [drafted('M1', [card('ハッサムGX', 210, ['Steel Wing'])], '2025-05')], 'zh-tw')).toEqual([]);
  });
});

describe('стадия по виду покемона', () => {
  const magmar = (kind: string, fields: Partial<AtlasCardInput> = {}) => pokemon('ブーバー', 'Magmar', { dexIds: [126], kind, ...fields });
  const many = (kind: string) => Array.from({ length: 20 }, () => magmar(kind));

  it('две карты спорят с двумя десятками — правы десятки', () => {
    const [wrong, dark] = [magmar('Stage1'), magmar('Stage1', { name: 'わるいブーバー', english: 'Dark Magmar' })];
    expect(settleStages([drafted('A', [...many('Basic'), wrong, dark])])).toHaveLength(2);
    expect([wrong.kind, dark.kind]).toEqual(['Basic', 'Basic']);
  });

  it('карта официальной базы и карта с именем хозяина остаются как есть', () => {
    const draft = drafted('A', many('Stage1'));
    const [official, owned] = [magmar('Basic'), magmar('Basic', { english: "Blaine's Magmar" })];
    addSlot(draft, { card: official, official: { path: '' } as never });
    addSlot(draft, { card: owned });
    expect(settleStages([draft])).toEqual([]);
  });

  it('согласия нет — не трогаем', () => {
    expect(settleStages([drafted('A', [...many('Basic'), ...many('Stage1').slice(0, 3)])])).toEqual([]);
  });
});

describe('карты, известные только TCGplayer', () => {
  const shop = (types: string[], hp: number | null = 100) => ({ ...pokemon('マグマ団のグラードン', "Team Magma's Groudon", { hp, types, attacksEnglish: ['Linear Attack', 'Pulverize'] }), id: 'tp:612807' });
  const english = (types: string[], hp = 100) => pokemon("Team Magma's Groudon", "Team Magma's Groudon", { hp, types, attacks: ['Linear Attack', 'Pulverize'] });

  it('второй тип — у английской карты с теми же атаками, HP — только если его нет', () => {
    const [one, bare] = [shop(['Fighting'], 80), shop([], null)];
    expect(completeProducts([drafted('A', [one, bare])], [english(['Fighting']), english(['Fighting', 'Darkness'])])).toHaveLength(2);
    expect([one, bare].map(({ hp, types }) => [hp, types])).toEqual([[80, ['Fighting', 'Darkness']], [100, ['Fighting', 'Darkness']]]);
  });

  it('другой тип при тех же атаках — не второй', () => {
    expect(completeProducts([drafted('A', [shop(['Fighting'])])], [english(['Fire'])])).toEqual([]);
  });
});

describe('вид тренера и энергии по английскому имени', () => {
  it('решает большинство, у записей TCGplayer голоса нет', () => {
    const wrong = trainer('Komunikator', 'A', 'Special', 'Pokémon Communication');
    wrong.category = 'Energy';
    const shop = Array.from({ length: 3 }, (_, at) => ({ ...trainer('x', 'A', 'Tool', 'Pokémon Communication'), id: `tp:${at}` }));
    settleByEnglish([drafted('A', [wrong, ...shop, trainer('ポケモン通信', 'A', 'Item', 'Pokémon Communication'), trainer('ポケモン通信', 'B', 'Item', 'Pokémon Communication')])]);
    expect([wrong, ...shop].map(({ category, kind }) => `${category} ${kind}`)).toEqual(Array.from({ length: 4 }, () => 'Trainer Item'));
  });

  it('базовую энергию выдаёт имя, а «Metal Energy» без «Basic» бывает и особой', () => {
    const energy = (english: string, kind: string) => emptyCard({ id: english, source: 'catalog', number: '1', name: english, english, category: 'Energy', kind });
    const cards = [energy('Basic Fire Energy', 'Special'), energy('Fire Energy', 'Special'), energy('Metal Energy', 'Special'), energy('Double Turbo Energy', 'Normal')];
    settleByEnglish([drafted('A', cards)]);
    expect(cards.map(({ kind }) => kind)).toEqual(['Normal', 'Normal', 'Special', 'Special']);
  });
});

describe('готовый сет', () => {
  const at = (number: string, card: AtlasCardInput) => ({ ...card, id: `L-${number}`, number });

  it('у карты из двух и четырёх частей есть все номера, картинка — первой части', () => {
    const cards = [
      at('022', pokemon('ディアルガ&パルキアLEGEND', 'Dialga & Palkia LEGEND', { path: 'https://x/22.png' })), at('024', pokemon('ピカチュウ', 'Pikachu')),
      at('030', pokemon('ミュウツーV-UNION', 'Mewtwo V-UNION')), at('040', trainer('頂への雪道', 'A', 'Stadium', 'Legendary Summit')), at('041', trainer('頂への雪道', 'A', 'Stadium', 'Legendary Summit')),
    ];
    const draft = drafted('L', cards);
    expect(addParts([draft])).toBe(4);
    expect(finish(draft).cards.map(({ id }) => id)).toEqual(['L-022', 'al:L-023', 'L-024', 'L-030', 'al:L-031', 'al:L-032', 'al:L-033', 'L-040', 'L-041']);
    expect(draft.numbers.get('23')![0]!.card).toMatchObject({ name: 'ディアルガ&パルキアLEGEND', path: 'https://x/22.png', product: null });
  });

  it('число карт — без приписок; у базовых энергий с буквами вместо номера его нет', () => {
    const cards = [at('001', { ...pokemon('A', 'Charizard'), total: '184 (Top Right)' }), at('002', { ...pokemon('B', 'Gengar'), total: null }), at('GRA', { ...trainer('草', 'A', 'Normal'), category: 'Energy', total: '184' })];
    expect(finish(drafted('S', cards)).cards.map(({ total }) => total)).toEqual(['184', '184', null]);
  });

  it('промо без редкости — промо, а в названиях атак нет приписок баз', () => {
    const card = pokemon('ライチュウ', 'Raichu', { rarity: null, attacksEnglish: ['Tag Bolt {GX}', 'Razor Leaf [50]', '[Ability] Static', 'Ability — Surge', 'Attack 1', '] Sand Tomb', 'Mach Claw (60]'] });
    expect(finish(drafted('SV-P', [card])).cards[0]).toMatchObject({ rarity: 'Promo', attacksEnglish: ['Tag Bolt GX', 'Razor Leaf', 'Sand Tomb', 'Mach Claw'] });
  });

  it('«Common» у каждой карты колоды — знак базы, а не карты', () => {
    const cards = ['001', '002', '003', '004', '005'].map((number) => at(number, pokemon(number, 'Muk', { rarity: 'Common', total: '005' })));
    expect(finish(drafted('SVK', cards.map((card) => ({ ...card })))).cards.map(({ rarity }) => rarity)).toEqual([null, null, null, null, null]);
    const mixed = cards.map((card, index) => ({ ...card, rarity: index === 0 ? 'Rare' : 'Common' }));
    expect(finish(drafted('SV1S', mixed)).cards.map(({ rarity }) => rarity)).toEqual(['Rare', 'Common', 'Common', 'Common', 'Common']);
  });

  it('атаки, которых нет у радужной печати, — от обычной печати той же карты, если та одна', () => {
    const usual = at('050', pokemon('ゲンガーVMAX', 'Gengar VMAX', { hp: 320, attacks: ['キョダイゲンエイ'], attacksEnglish: ['G-Max Swallow Up'] }));
    const rainbow = at('120', pokemon('ゲンガーVMAX', 'Gengar VMAX', { hp: 320 }));
    const other = at('121', pokemon('ゲンガーVMAX', 'Gengar VMAX', { hp: 330 }));
    const cards = finish(drafted('S8', [usual, rainbow, other])).cards;
    expect(cards.map(({ attacksEnglish }) => attacksEnglish)).toEqual([['G-Max Swallow Up'], ['G-Max Swallow Up'], []]);
  });
});

describe('тексты баз', () => {
  it('невидимые знаки и двойные пробелы убираются, а дакутен остаётся', () => {
    expect([tidy('Cassiopeia\u200b'), tidy('驚き！  タイムマシン')]).toEqual(['Cassiopeia', '驚き！ タイムマシン']);
    expect(plain('ハラ')).not.toBe(plain('パラ'));
    expect(plain('Pokégear 3.0')).toBe(plain('pokegear 3.0'));
  });

  it('художник — латиницей, как на карте', () => {
    expect(artistName('Kagemaru Him기본 에너지o')).toBe('Kagemaru Himeno');
    expect(artistName('Kai, Ishikawa')).toBe('Kai Ishikawa');
    expect(artistName('Shinji Higuchi + Noriko Takaya')).toBe('Shinji Higuchi, Noriko Takaya');
    expect([artistName('313'), artistName('n/a'), artistName(null)]).toEqual(['0313', null, null]);
  });
});

describe('редкость', () => {
  it('знак с карты важнее слова TCGdex, у ◇ он всегда один', () => {
    const draft = drafted('A', []);
    const [official, table, prism, unknown] = ['Ultra Rare', 'Character Super Rare', 'Rare', 'Holo Something'].map((rarity, index) => pokemon(index === 2 ? 'ゼルネアス◇' : 'A', null, { rarity }));
    addSlot(draft, { card: official!, official: { path: '', rarity: 'rare_sr_c' } as never });
    addSlot(draft, { card: table!, mark: 'SR', official: { path: '', rarity: 'CSR' } as never });
    addSlot(draft, { card: { ...prism!, rarity: null } });
    addSlot(draft, { card: unknown! });
    settleRarities([draft]);
    expect(draft.slots.map(({ card }) => card.rarity)).toEqual(['Super Rare', 'Super Rare', 'Prism Rare', 'Holo Something']);
  });
});

describe('секретные карты, которых нет на официальных сайтах', () => {
  const secret = (id: string, number: string, name: string, english: string, fields: Partial<AtlasCardInput> = {}) =>
    ({ ...pokemon(name, english, { hp: 210, total: '060', ...fields }), id: `${id}-${number}`, number });
  const print = (card: AtlasCardInput, rarity: string, name?: string): Print => ({ card, rarity, picture: `https://x/${card.number}.png`, ...(name ? { name } : {}) });

  it('таблица сборных сетов: номера идут подряд, у карты есть японская печать', () => {
    expect(secretsOf('sc1a').slice(0, 2)).toEqual([{ number: '155', rarity: 'SR', set: 'S1a', print: '74' }, { number: '156', rarity: 'SR', set: 'S2', print: '100' }]);
    expect(secretsOf('SC1a')).toHaveLength(33);
    expect(secretsOf('SV2a')).toEqual([]);
  });

  it('добавляются только номера, которых нет; имя — своё, у буквы вместо номера число карт не пишется', () => {
    const own = secret('S6a', '038', '月亮伊布VMAX', 'Umbreon VMAX', { total: '069', attacks: ['極巨黑暗'], attacksEnglish: ['Dark Signal'] });
    const draft = drafted('S6a', [own]);
    const prints = new Map([
      ['38', print(secret('S6a', '038', 'ブラッキーVMAX', 'Umbreon VMAX'), 'Triple Rare')],
      ['95', print(secret('S6a', '095', 'ブラッキーVMAX', 'Umbreon VMAX', { product: 570557, attacksEnglish: ['Dark Signal'] }), 'Hyper Rare')],
      ['R', print(secret('M6a', 'R', 'ミュウ', 'Mew', { hp: 60, total: 'RGB' }), 'RGB Rare')],
    ]);
    expect(complete(draft, prints, (english) => (english === 'Mew' ? '夢幻' : null))).toEqual(['95', 'R']);
    expect(draft.slots.slice(1).map(({ card }) => [card.id, card.name, card.total, card.rarity, card.product, card.path, card.attacks])).toEqual([
      ['al:S6a-095', '月亮伊布VMAX', '069', 'Hyper Rare', null, 'https://x/095.png', ['極巨黑暗']],
      ['al:S6a-R', '夢幻', 'RGB', 'RGB Rare', null, 'https://x/R.png', []],
    ]);
  });

  it('в сборном сете редкость и художник секретной карты — по таблице, а не из базы', () => {
    const names = [...new Set(secretsOf('SC1a').map(({ set }) => set))];
    const japan = names.map((id) => drafted(id, secretsOf('SC1a').filter(({ set }) => set === id).map((row) => ({ ...pokemon(`${id} ${row.print}`, 'Boltund V', { illustrator: 'aky CG Works' }), id: `${id}-${row.print}`, number: row.print }))));
    const wrong = { ...pokemon('逐電犬V', 'Boltund V', { rarity: 'Character Super Rare', illustrator: 'PLANETA Mochizuki' }), number: '155' };
    const draft = drafted('SC1a', [wrong]);
    settleSecrets([draft], japan);
    settleRarities([draft]);
    expect(wrong).toMatchObject({ rarity: 'Super Rare', illustrator: 'aky CG Works' });
    expect(japanesePrints(draft, japan).size).toBe(33);
  });

  it('художник, которого toplo списал с обычной печати, — от японской карты той же редкости', () => {
    const rare = (id: string, number: string, name: string, illustrator: string) => secret(id, number, name, name, { rarity: 'Art Rare', illustrator });
    const japan = [drafted('SV7', ['Muk', 'Grimer', 'Gengar', 'Magmar'].map((name, index) => rare('SV7', String(103 + index), name, `Artist ${name}`)))];
    const own = ['Muk', 'Grimer', 'Gengar', 'Magmar'].map((name, index) => rare('SV7s', String(167 + index), name, name === 'Magmar' ? 'Обычный' : `Artist ${name}`));
    const draft = draftOf(emptySet({ id: 'SV7s', name: 'SV7s' }), 'тест');
    for (const card of own) addSlot(draft, { card, mark: 'AR' });
    expect(settleArtists([draft], japan)).toEqual(['SV7s 170 Magmar: Обычный → Artist Magmar']);
    expect(own[3]!.illustrator).toBe('Artist Magmar');
  });

  it('корейские тренеры стоят по корейскому алфавиту, латиница первой, а покемоны — под японскими номерами', () => {
    const [mon, supporter, item] = [pokemon('A', 'Gengar'), trainer('B', 'X', 'Supporter'), trainer('C', 'X', 'Item')];
    const order = inKoreanOrder(new Map([
      ['95', print(mon, 'HR', '블래키 VMAX')], ['96', print(supporter, 'HR', '아로마 아가씨')], ['97', print(supporter, 'HR', '마쿠와')], ['98', print(supporter, 'HR', 'N의 계획')],
      ['99', print(item, 'UR', '회수네트')], ['100', print(item, 'UR', '툴스크래퍼')],
    ]));
    expect([...order].map(([number, { name }]) => `${number} ${name}`)).toEqual(['95 블래키 VMAX', '96 N의 계획', '97 마쿠와', '98 아로마 아가씨', '99 툴스크래퍼', '100 회수네트']);
  });

  it('номера в отчёте сборки — промежутками', () => {
    expect(ranges(['103', '101', '102', '115'])).toBe('101–103, 115');
  });
});

describe('какие страницы официального сайта читать', () => {
  /** Прочитанные страницы: номер страницы → номера карт на ней. */
  const read = (pages: Record<number, number[]>) => (page: number) => pages[page] ?? null;

  it('между прочитанными страницами номера идут подряд', () => {
    const order = [101, 102, 103, 104, 105];
    expect([...pagesByNumber(order, read({ 101: [1], 105: [5] }))]).toEqual([[2, 102], [3, 103], [4, 104]]);
    // Счёт сбит: на пять мест четыре номера — где лишняя страница, неизвестно
    expect([...pagesByNumber(order, read({ 101: [1], 105: [4] }))]).toEqual([]);
  });

  it('карта из двух частей занимает одно место и два номера', () => {
    expect([...pagesByNumber([101, 102, 103], read({ 101: [1, 2], 103: [4] }))]).toEqual([[3, 102]]);
  });

  it('сначала последняя страница, потом середины там, где счёт сбит', () => {
    const order = [101, 102, 103, 104, 105, 106];
    expect(pagesToRead(order, read({}))).toEqual([106]);
    // За последней картой с номером стоят энергии без номера: читается и предпоследняя
    expect(pagesToRead(order, read({ 106: [] }))).toEqual([105]);
    expect(pagesToRead(order, read({ 101: [1], 106: [] , 105: [4] }))).toEqual([103]);
    expect(pagesToRead(order, read({ 101: [1], 106: [6] }))).toEqual([]);
  });
});

describe('корейские тренеры: пара — по художнику и виду, а не по номеру', () => {
  it('из нескольких подходящих верную называют остальные сеты', () => {
    const [ball, rod, belt] = [trainer('ハイパーボール', 'Ryo Ueda'), trainer('すごいつりざお', 'Ryo Ueda'), trainer('ちからのハチマキ', 'Ryo Ueda', 'Tool')];
    const pairs = pairNames([
      { own: [trainer('대단한낚싯대', 'Ryo Ueda'), trainer('하이퍼볼', 'Ryo Ueda')], twin: [ball, rod] },
      { own: [trainer('하이퍼볼', 'Ryo Ueda')], twin: [ball] },
      // Инструмент у старых корейских карт записан предметом
      { own: [trainer('힘의머리띠', 'Ryo Ueda')], twin: [belt] },
    ]);
    expect(Object.fromEntries(pairs)).toMatchObject({ 하이퍼볼: 'ハイパーボール', 대단한낚싯대: 'すごいつりざお', 힘의머리띠: 'ちからのハチマキ' });
  });

  it('чужой художник — не пара', () => {
    expect(pairNames([{ own: [trainer('하이퍼볼', 'Ryo Ueda')], twin: [trainer('ハイパーボール', 'sadaji')] }]).size).toBe(0);
  });
});

describe('корейская выгрузка', () => {
  it('имя без пометок, Prism Star — знаком', () => {
    expect([typenullName('더스트나플라스마단'), typenullName('디안시(프리즘스타)'), typenullName('피카츄_x000D_\u200b'), typenullName('플라스마단')]).toEqual(['더스트나', '디안시 ◇', '피카츄', '플라스마단']);
  });

  it('вид карты по корейским словам', () => {
    expect(typenullKind({ card_type: '서포트', name: '박사의 연구' })).toEqual({ category: 'Trainer', trainerType: 'Supporter' });
    expect(typenullKind({ card_type: '기본 에너지', name: '풀에너지' })).toEqual({ category: 'Energy', energyType: 'Normal' });
    expect(typenullKind({ card_type: '특수 에너지', name: '더블 무색 에너지' })).toEqual({ category: 'Energy', energyType: 'Special' });
    expect(typenullKind({ card_type: '', name: '?' })).toEqual({});
    expect(typenullKind({ card_type: 'V진화', name: '리자몽 VSTAR' })).toEqual({ category: 'Pokemon', stage: 'VSTAR' });
    expect(typenullKind({ card_type: 'Pokémon', stage: 'V진화', name: '리자몽 VMAX' })).toEqual({ category: 'Pokemon', stage: 'VMAX' });
  });
});

describe('пробная сборка', () => {
  const list = (cards: AtlasCardInput[]) => packAtlas('ja', [emptySet({ id: 'A', name: 'A', cards })], '2026-12-23');
  const card = (number: string, name: string, hp: number) => emptyCard({ id: `A-${number}`, source: 'catalog', number, name, category: 'Pokemon', hp });

  it('называет пропавшие, новые и изменившиеся карты', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'binder-atlas-')), 'ja.gz');
    writeFileSync(file, gzipSync(JSON.stringify(list([card('1', 'ピカチュウ', 60), card('2', 'ライチュウ', 90)]))));
    expect(compare(file, list([card('1', 'ピカチュウ', 60), card('2', 'ライチュウ', 90)]))).toEqual(['  отличий от public/atlas нет']);
    const report = compare(file, list([card('1', 'ピカチュウ', 70), card('3', 'ピチュー', 30)])).join('\n');
    expect(report).toMatch(/ПРОПАЛО: 1\n\s+A-2 2\/ ライチュウ/);
    expect(report).toMatch(/новых: 1\n\s+A-3 3\/ ピチュー/);
    expect(report).toMatch(/hp: 1\n\s+A-1: 60 → 70/);
  });
});
