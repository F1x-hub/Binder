import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { Atlas, ATLAS_VERSION } from '@/lib/atlas/format';
import type { TcgdexLanguage } from '@/lib/languages';
import { rarityOf } from '@/lib/rarity';

/** Списки, которые едут внутри расширения (public/atlas): целы ли они и есть ли в них карты, на которых поиск уже ошибался. */
const open = (lang: string) => new Atlas(JSON.parse(gunzipSync(readFileSync(new URL(`../../public/atlas/${lang}.gz`, import.meta.url))).toString('utf8')));

/** Карт не меньше, чем в декабре 2026: пересборка из неполной выгрузки не должна молча потерять сеты. */
const AT_LEAST: Record<TcgdexLanguage, { cards: number; sets: number; scans: number }> = {
  en: { cards: 25_700, sets: 228, scans: 0.97 },
  ja: { cards: 28_350, sets: 454, scans: 0.97 },
  ko: { cards: 20_550, sets: 286, scans: 0.999 },
  'zh-tw': { cards: 14_950, sets: 135, scans: 1 },
  'zh-cn': { cards: 13_550, sets: 231, scans: 1 },
  th: { cards: 13_750, sets: 99, scans: 1 },
  id: { cards: 14_100, sets: 95, scans: 1 },
};

/** Язык, ID, имя, номер, HP: настоящие карты участников и карты из каждого источника. */
const CARDS: Array<[TcgdexLanguage, string, string, string, number | null]> = [
  ['zh-cn', '30thSCZSLH-028', '太阳伊布ex', '028', 260],
  ['zh-cn', '30thSCZSLH-029', '月亮伊布ex', '029', 270],
  ['ja', 'tp:612915', 'フライゴン', '011', 100],
  ['ja', 'tp:611291', 'ナックラー δ', '009', 40],
  ['ja', 'tp:611292', 'ビブラーバ δ', '010', 70],
  ['ja', 'tp:613602', 'フライゴン', '033', 120],
  ['ja', 'SV6a-072', 'ゾロア', '072', 70],
  ['ja', 'PCG5-065', 'ビブラーバ', '065', 80],
  ['en', 'sv03-125', 'Charizard ex', '125', 330],
  ['ko', 'SV2a-006', '리자몽 ex', '006', 330],
  // Промо 2007 года: сборщик приписывал их чужому сету, где под теми же номерами были карты с тем же HP
  ['ja', 'al:PPP-005', 'ディアルガ', '005', 100],
  // Вторая колода корейского набора «Мьюту против Дженосекта» лежит в файлах, похожих на зеркальные печати первой
  ['ko', 'al:MG-2-001', '뮤츠', '001', 120],
  ['ko', 'MG-001', '덩쿠리', '001', 70],
  // Юбилейные «Мью» с номером-цветом: у Limitless под буквами G и R лежат базовые энергии
  ['ja', 'M6a-G', 'ミュウ', 'G', 60],
  ['ja', 'M6a-R', 'ミュウ', 'R', 60],
  // В TCGdex под этим именем лежали HP, вид и художник чужой карты (Пикси), а у 050 — травяного покемона с HP 70
  ['zh-tw', 'SV-P-092', '寶可夢交替', '092', null],
  ['zh-tw', 'SV-P-050', '名偵探皮卡丘', '050', 90],
  // Карта из двух или четырёх частей занимает несколько номеров, а в базах записан первый
  ['id', 'al:MA7-169', 'Palung Laut Legendaris', '169', null],
  ['zh-tw', 'al:M6-072', '傳說的海溝', '072', null],
  ['ko', 'al:SP5-002', '개굴닌자 V-UNION', '002', 300],
  // На странице индонезийского сайта стоит текст соседней карты, а под номерами 159 и 160 — промо 345 и 346
  ['id', 'al:AS4b-036', 'Alolan Sandshrew', '036', 60],
  ['id', 'al:S-P-159', 'Charizard V', '159', 220],
  ['id', 'al:S-P-345', 'Marnie', '345', null],
  ['ja', 'SM8b-248', 'ルナアーラGX', '248', 230],
  ['ja', 'SM12a-197', 'ホミカ', '197', null],
  // Секретные карты и промо, которых нет на официальных сайтах
  ['id', 'al:S12-123', 'Lugia VSTAR', '123', 280],
  ['id', 'al:SV-P-205', 'Charizard ex', '205', 330],
  ['th', 'al:S12a-228', 'ดาร์กไรVSTAR', '228', 270],
  ['th', 'al:AS1a-151', 'รารันเทส GX', '151', 210],
  ['zh-tw', 'al:S6a-095', '月亮伊布VMAX', '095', 310],
  ['zh-tw', 'al:AC1a-170', '噴火龍GX', '170', 250],
  ['zh-tw', 'al:AS6a-246', '貴重球', '246', null],
  ['zh-tw', 'al:M6a-R', '夢幻', 'R', 60],
  ['th', 'al:MA6-B', 'มิว', 'B', 60],
  ['ko', 'al:S6a-095', '블래키 VMAX', '095', 310],
  ['ko', 'al:sm3n-060', '마샤도 GX', '060', 150],
  // Корейские тренеры стоят по корейскому алфавиту: номера у них не японские, у части карт открытой выгрузки номер неверный
  ['ko', 'al:S6a-096', '마쿠와', '096', null],
  ['ko', 'al:S2-114', '툴스크래퍼', '114', null],
  ['ko', 'al:S2-115', '회수네트', '115', null],
  ['ko', 'al:SM11b-073', '릴리에의 삐삐인형', '073', null],
  ['ko', 'al:S6K-094', '안개의 수정', '094', null],
  ['ko', 'al:S8-123', '팟과 덴트와 콘', '123', null],
  ['ko', 'sm4plus-088', '아쿠아패치', '094', null],
  ['ko', 'cp4-101', '개조해머', '100', null],
  ['ko', 'al:SM-P-078', '네크로즈마 GX', '078', 180],
  ['ko', 'al:SM-P-079', '마샤도', '079', 70],
  ['ko', 'SMI-111', '부스터 GX', '001', 210],
  // Корейские сеты и промо, которых не было ни в одной открытой выгрузке
  ['ko', 'al:base1-004', '리자몽', '004', 120],
  ['ko', 'al:ADV1-001', '또가스', '001', 50],
  ['ko', 'al:CLF-003', '이상해꽃', '003', 100],
  ['ko', 'al:20th-001', '이상해꽃 EX', '001', 180],
  ['ko', 'al:S8a-P-001', '리자몽', '001', 120],
  ['ko', 'al:M7-078', '파이팅 아레나', '078', null],
  ['ko', 'al:M7-079', '모다피', '079', 60],
  ['ko', 'al:MF-001', '트로피우스', '001', 120],
  ['ko', 'al:MEGA-MG-001', '리아코', '001', 80],
  ['ko', 'al:M-P-089', '메가엘레이드 ex', '089', 350],
  ['ko', 'al:SV-P-108', '알로라 나시 ex', '108', 300],
  ['ko', 'al:BW-P-051', '레쿠쟈 EX', '051', 170],
];

/** Английские имена — официальные: у Limitless японские тренеры переведены заранее и часто не так, у старых карт TCGdex имя машинное. */
const ENGLISH: Array<[TcgdexLanguage, string, string, string]> = [
  ['ja', 'lt:S2-92', 'ボスの指令', "Boss's Orders"],
  ['ja', 'SV3-102', 'リベンジパンチ', 'Vengeful Punch'],
  ['ja', 'SM9a-045', 'ポケギア3.0', 'Pokégear 3.0'],
  ['ja', 'SM7b-033', 'ゼルネアス◇', 'Xerneas ◇'],
  ['ja', 'neo4-025', 'ひかるリザードン', 'Shining Charizard'],
  // «ex» эпохи ADV и «EX» эпохи XY — разные механики, у Мега-эволюции XY в имени «M»
  ['ja', 'PCG2-033', 'ライボルトex', 'Manectric ex'],
  ['ja', 'lt:XY6-49', 'MラティオスEX', 'M Latios EX'],
  ['ja', 'M6a-156', 'MサーナイトEX', 'M Gardevoir EX'],
  ['ko', 'bs1-60', '포켓몬 교체', 'Switch'],
  ['ko', 'bgr-014', '하이퍼볼', 'Ultra Ball'],
  ['zh-tw', 'al:MTH-019', '老大的指令（烏羽）', "Boss's Orders"],
  ['zh-cn', 'CS1aC-131', '老大的指令', "Boss's Orders"],
  ['id', 'al:SVTH-017', 'Perintah Bos (Ghetsis)', "Boss's Orders"],
  // Имена, которые базы переводят по звучанию или путают с соседней картой
  ['ja', 'MC-702', 'ガイ', 'Urbain'],
  ['ja', 'S10P-064', 'カイ', 'Irida'],
  ['th', 'al:M-P-110', 'กรี', 'Grisham'],
  ['th', 'al:S-P-035', 'มิตสึบะ', 'Honey'],
  ['th', 'al:S11-072', 'โดฮิโดอิเดะ', 'Toxapex'],
  ['th', 'al:S10P-043', 'ฮิซุย โอนิวลา', 'Hisuian Sneasler'],
  ['zh-tw', 'al:AS6a-179', '麗棗&哈奇酷俠', 'Bellelba & Brycen-Man'],
  ['ko', 'al:base1-075', '아가씨', 'Lass'],
];

/** Промо, которые есть только в этом издании. */
const REGIONAL = ["Taipei's Pikachu", 'Batik Shirt Pikachu', 'Pokémon RUN Pikachu'];

describe.each(Object.keys(AT_LEAST) as TcgdexLanguage[])('список карт %s', (lang) => {
  const atlas = open(lang);
  const least = AT_LEAST[lang];

  it('полный, той же версии, ID не повторяются', () => {
    expect(atlas.data.v).toBe(ATLAS_VERSION);
    expect(atlas.lang).toBe(lang);
    expect(atlas.size).toBeGreaterThanOrEqual(least.cards);
    expect(atlas.sets.length).toBeGreaterThanOrEqual(least.sets);
    expect(new Set(Array.from({ length: atlas.size }, (_, index) => atlas.idOf(index))).size).toBe(atlas.size);
    expect(new Set(atlas.sets.map((set) => set.id)).size).toBe(atlas.sets.length);
  });

  it('у карт есть имена, а у покемонов HP и тип', () => {
    const cards = Array.from({ length: atlas.size }, (_, index) => atlas.card(index));
    const pokemon = cards.filter((card) => card.category === 'Pokemon');
    expect(cards.filter((card) => !card.name)).toEqual([]);
    expect(cards.filter((card) => card.english).length / cards.length).toBeGreaterThan(0.95);
    expect(pokemon.filter((card) => card.hp && card.types.length > 0 && card.dexIds.length > 0).length / pokemon.length).toBeGreaterThan(0.98);
    expect(cards.filter((card) => card.scans || card.path).length / cards.length).toBeGreaterThanOrEqual(least.scans);
  });

  it.each(CARDS.filter(([of]) => of === lang))('%s: есть %s', (_, id, name, number, hp) => {
    const card = atlas.card(atlas.find(id));
    expect([card.name, card.number, card.hp]).toEqual([name, number, hp]);
  });

  it('английские имена официальные и согласны между собой', () => {
    for (const [of, id, name, english] of ENGLISH) if (of === lang) expect([atlas.nameOf(atlas.find(id)), atlas.englishOf(atlas.find(id))]).toEqual([name, english]);
    const cards = Array.from({ length: atlas.size }, (_, index) => atlas.card(index));
    // Одно напечатанное имя тренера — одно английское. Корейские карты до 2006 года переводили другими словами
    const isEarly = ({ set }: (typeof cards)[number]) => lang === 'ko' && (set.date ?? '') < '2006';
    const trainers = Map.groupBy(cards.filter((card) => card.category === 'Trainer' && card.english && !isEarly(card)), (card) => card.name);
    expect([...trainers].flatMap(([name, same]) => (new Set(same.map((card) => card.english)).size > 1 ? [name] : []))).toEqual([]);
    // «EX» и «ex» — как на карте
    const mark = (name: string) => /(?:EX|ex)$/.exec(name)?.[0];
    expect(cards.filter((card) => card.hp && card.english && mark(card.name) && mark(card.name) !== mark(card.english)).map((card) => `${card.name} — ${card.english}`)).toEqual([]);
    expect(cards.filter((card) => !card.english).length).toBeLessThan(15);
  });
});

describe('ошибки, которые уже были в списках', () => {
  it('английское имя покемона есть и у английской или японской карты', () => {
    // Было «Rotom Panas» вместо «Heat Rotom» и «Radiant Ledian» вместо «Radiant Charizard»
    const known = new Set([open('en'), open('ja')].flatMap((atlas) => Array.from({ length: atlas.size }, (_, index) => atlas.englishOf(index))));
    for (const lang of ['ko', 'zh-tw', 'zh-cn', 'id', 'th']) {
      const atlas = open(lang);
      const strange = Array.from({ length: atlas.size }, (_, index) => atlas.card(index)).filter((card) => card.category === 'Pokemon' && card.english && !known.has(card.english));
      expect(strange.filter((card) => !REGIONAL.includes(card.english!)).map((card) => `${lang} ${card.id} ${card.name} — ${card.english}`)).toEqual([]);
    }
  });

  it('код промо не попадает в номер, у LV.X он есть в имени', () => {
    for (const lang of ['ja', 'ko', 'zh-tw']) {
      const atlas = open(lang);
      const cards = Array.from({ length: atlas.size }, (_, index) => atlas.card(index));
      expect(cards.filter((card) => /\d[A-Z]+-P$/.test(card.number)).map((card) => card.id)).toEqual([]);
      expect(cards.filter((card) => card.kind === 'LEVEL-UP' && !(card.name.endsWith(' LV.X') && card.english?.endsWith(' LV.X'))).map((card) => card.id)).toEqual([]);
    }
  });

  it('сет без даты у TCGplayer не датируется днём выгрузки', () => {
    const ja = open('ja');
    expect(ja.set('tp24202')).toMatchObject({ english: 'Gym Challenge', date: '2003' });
    expect(ja.set('tp24208')?.date).toBe('1999');
    // У выгрузки TCGCSV день один на все такие группы: стольких настоящих сетов в один день не бывает
    for (const lang of ['en', 'ja']) {
      const recent = open(lang).sets.filter((set) => set.date && set.date.length === 10 && set.date > '2026-12-01');
      expect(Math.max(0, ...[...Map.groupBy(recent, (set) => set.date)].map(([, same]) => same.length))).toBeLessThan(4);
    }
  });

  it('у карт сета своё число после дроби, а не код промо, и у промо — свой код', () => {
    const totals = (lang: string, ids: string[]) => {
      const atlas = open(lang);
      return ids.map((id) => atlas.totalOf(atlas.find(id)));
    };
    expect(totals('ja', ['SM4S-001', 'SM4S-004', 'SM4S-006'])).toEqual(['050', '050', '050']);
    // Выгрузка КНР пишет «009/30th» и «086/2V-P», индонезийский сайт — «159/173»
    expect(totals('zh-cn', ['30th-P-03-009', 'PROMO21-086'])).toEqual(['30th-P', 'SV-P']);
    expect(totals('id', ['al:S-P-159', 'al:S-P-345', 'SV9s-140'])).toEqual(['S-P', 'S-P', '139']);
  });

  it('сеты полные: ни одного пустого и ни одного, чьи карты ещё надо дочитать', () => {
    for (const lang of ['en', 'ja', 'ko', 'zh-tw', 'zh-cn', 'id', 'th']) {
      const { sets } = open(lang);
      expect(sets.filter((set) => set.partial || set.to === set.from).map((set) => `${lang} ${set.id}`)).toEqual([]);
    }
  });

  it('редкость — из одного набора слов и своя у каждой печати', () => {
    const rarity = (lang: string, id: string) => {
      const atlas = open(lang);
      return atlas.card(atlas.find(id)).rarity;
    };
    expect(rarity('ja', 'MC-764')).toBe('Special Art Rare');
    // В TCGdex у этой карты класс соседней: «Character Super Rare»
    expect(rarity('zh-tw', 'SC1a-155')).toBe('Super Rare');
    expect(rarity('id', 'SV9s-140')).toBe('Art Rare');
    expect(rarity('ko', 'al:S6a-096')).toBe('Hyper Rare');
    expect(rarity('ko', 'al:M-P-089')).toBe('Promo');
    // У английских карт слова свои, а у TCGplayer есть три класса, которых на картах нет
    const own = ['Secret Rare', 'Pikachu Rare', 'Classic Collection'];
    const words = new Set(['ja', 'ko', 'zh-tw', 'zh-cn', 'id', 'th'].flatMap((lang) => open(lang).data.dict.rarities));
    expect([...words].filter((word) => rarityOf(word) !== word && !own.includes(word))).toEqual([]);
  });

  it('одна японская коробка — один сет: 18 карт с товарами TCGplayer и девять энергий без номера', () => {
    const ja = open('ja');
    const cards = ja.cardsOf(ja.set('SMB')!);
    const [energies, numbered] = [cards.filter((card) => card.kind === 'Normal'), cards.filter((card) => card.kind !== 'Normal')];
    expect([numbered.length, energies.length]).toEqual([18, 9]);
    expect(numbered.filter((card) => card.product === null).map((card) => card.id)).toEqual([]);
  });

  it('скан, который на корейском сайте не открывается, заменён японским', () => {
    const ko = open('ko');
    expect(ko.card(ko.find('SVI-010')).path).toContain('/SVI/SVI_10_R_JP');
  });

  it('базовая энергия в сете одна, и вида покемона у неё нет', () => {
    for (const lang of ['en', 'ja', 'ko', 'zh-tw', 'zh-cn', 'id', 'th']) {
      const atlas = open(lang);
      expect(Array.from({ length: atlas.size }, (_, index) => atlas.card(index)).filter((card) => card.category !== 'Pokemon' && card.dexIds.length > 0).map((card) => card.id)).toEqual([]);
    }
    // Одна база пишет энергии под буквой или «NAN1», другая — под кодом «GRA»
    const ja = open('ja');
    const twice = ja.sets.filter((set) => {
      const codes = ja.cardsOf(set).filter((card) => card.kind === 'Normal' && /^基本/.test(card.name));
      const [coded, others] = [codes.filter((card) => /^[A-Z]{3}$/.test(card.number)), codes.filter((card) => /^(?:NAN\d*|[A-Z])$/i.test(card.number))];
      return coded.some((card) => others.some((other) => other.name === card.name));
    });
    expect(twice.map((set) => set.id)).toEqual([]);
  });

  it('вид карты у одного имени один, а имя атаки — не текст карты', () => {
    for (const lang of ['en', 'ja', 'ko', 'zh-tw', 'zh-cn', 'id', 'th']) {
      const atlas = open(lang);
      const cards = Array.from({ length: atlas.size }, (_, index) => atlas.card(index));
      const kinds = Map.groupBy(cards, (card) => card.name);
      expect([...kinds].filter(([, same]) => new Set(same.map((card) => card.category)).size > 1).map(([name]) => name)).toEqual([]);
      // Одну стадию базы пишут «MegaEX», «MegaEvolution», «Mega Evolution»
      expect(cards.filter((card) => card.category === 'Pokemon' && card.kind && !/^(?:Basic|Stage[12]|MEGA|LEVEL-UP|BREAK|RESTORED|LEGEND|VMAX|VSTAR|V-UNION)$/.test(card.kind)).map((card) => `${card.id} ${card.kind}`)).toEqual([]);
      expect(cards.flatMap((card) => card.attacksEnglish).filter((name) => name.length > 40)).toEqual([]);
    }
  });

  it('«M» есть и у двухтиповых карт: у них Limitless пишет два знака типа', () => {
    const ja = open('ja');
    expect(['lt:XY11b-33', 'lt:XY11r-39'].map((id) => ja.card(ja.find(id))).map(({ name, english, types }) => [name, english, types[0]])).toEqual([
      ['MハガネールEX', 'M Steelix EX', 'Metal'],
      ['MサーナイトEX', 'M Gardevoir EX', 'Fairy'],
    ]);
  });

  it('атаки — свои, а не соседней карты', () => {
    const attacks = (lang: string, id: string) => {
      const atlas = open(lang);
      const card = atlas.card(atlas.find(id));
      return [card.attacks, card.attacksEnglish];
    };
    // У TCGplayer в SV7a атаки сдвинуты на карту: у Shiinotic стояли атаки следующей. У 041 своих там нет
    expect(attacks('ja', 'SV7a-003')).toEqual([['スパイラルラッシュ'], ['Spiral Rush']]);
    expect(attacks('ja', 'SV7a-077')).toEqual([['アイスエイジ', 'ブラックフロスト'], ['Ice Age', 'Black Frost']]);
    expect(attacks('ja', 'SV7a-041')[1]).toEqual([]);
    // У тайваньского S6H в обеих базах стояли атаки карт S6K: у Snover — «前往拿取» (Go and Collect) от Sableye
    expect(attacks('zh-tw', 'S6H-001')).toEqual([['擊倒'], ['Whap Down']]);
    // У карт для КНР английские атаки брались у другой карты того же художника
    expect(attacks('zh-cn', '30thC-033')).toEqual([['铁尾'], ['Iron Tail']]);
    // У TCGplayer атака названа чужим именем («Leech Seed»); а у Cresselia название редкое, но верное
    expect(attacks('ja', 'M-P-108')).toEqual([['つつく'], ['Peck']]);
    expect(attacks('ja', 'S7D-087')[1]).toEqual(['Crescent Glow', 'Photon Laser']);
  });

  it('товар есть и у карт, чьё имя у TCGplayer другое', () => {
    const en = open('en');
    // «Boss's Orders» — у TCGplayer «Boss's Orders (Giovanni)»
    expect(en.productOf(en.find('swsh2-154'))).toBe(213255);
  });

  it('промо без номера не получает HP тёзки', () => {
    const ja = open('ja');
    // Девять разных «ピカチュウ» с HP 60 и 70: которая из них какая, база не говорит
    expect(['lt:XYP-NAN26', 'lt:XYP-NAN91'].map((id) => ja.card(ja.find(id)).hp)).toEqual([null, null]);
    expect(ja.card(ja.find('lt:XYP-NAN52')).hp).toBe(70);
  });
});

it('у переизданий Celebrations остаётся номер, напечатанный на карте', () => {
  const atlas = open('en');
  expect(atlas.card(atlas.find('cel25cc-CC002')).printed).toBe('4/102');
});
