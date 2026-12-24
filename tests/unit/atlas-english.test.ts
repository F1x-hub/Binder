import { beforeEach, describe, expect, it } from 'vitest';
import { nameByJapanese, translator } from '@/lib/atlas/english';
import { Atlas, packAtlas, type AtlasCardInput, type AtlasSetInput } from '@/lib/atlas/format';
import { emptyCard, emptySet } from '@/lib/atlas/input';
import { setAtlasReader } from '@/lib/atlas/load';
import { fitsName } from '@/lib/atlas/sources';

/** Английские имена картам, которые браузер дочитал сам: азиатские каталоги их не знают. */

const SPECIES = ['ナゾノクサ|Oddish|43', 'イーブイ|Eevee|133', 'レディバ|Ledyba|165', 'カビゴン|Snorlax|143', 'ピカチュウ|Pikachu|25', 'ラプラス|Lapras|131'].map((row) => row.split('|') as [string, string, string]);
const pokemon = (set: string, at: number, { name, english, number = at + 1 }: { name?: string; english?: string | null; number?: number } = {}): AtlasCardInput => {
  const [japanese, spoken, dex] = SPECIES[at % SPECIES.length]!;
  return emptyCard({
    id: `${set}-${number}`, source: 'catalog', number: String(number).padStart(3, '0'), name: name ?? japanese, english: english === undefined ? spoken : english,
    hp: 50 + 10 * at, category: 'Pokemon', dexIds: [Number(dex)], types: ['Grass'], illustrator: 'sowsow',
  });
};
const trainer = (set: string, number: number, name: string, english: string | null, illustrator = 'Yuu Nishida', kind = 'Supporter'): AtlasCardInput =>
  emptyCard({ id: `${set}-${number}`, source: 'catalog', number: String(number).padStart(3, '0'), name, english, category: 'Trainer', kind, illustrator });

/** Японский список: два бустера, в каждом шесть покемонов и тренеры. */
const JAPAN = [
  emptySet({ id: 'M1L', name: 'メガブレイブ', cards: [...SPECIES.map((_, at) => pokemon('M1L', at)), trainer('M1L', 7, 'ヒカリ', 'Dawn'), trainer('M1L', 8, 'スペシャルレッドカード', 'Special Red Card', 'Studio Bora Inc.', 'Item')] }),
  emptySet({ id: 'M1S', name: 'メガシンフォニア', cards: [...SPECIES.map((_, at) => pokemon('M1S', at + 6, { number: at + 1 })), trainer('M1S', 7, 'リーリエの決心', "Lillie's Determination", 'Atsushi Furusawa'), trainer('M1S', 8, 'ふしぎなアメ', 'Rare Candy', 'Studio Bora Inc.', 'Item')] }),
];

beforeEach(() => setAtlasReader(async (lang) => (lang === 'ja' ? packAtlas('ja', JAPAN, '2026-12-01') : Promise.reject(new Error('нет списка')))));

const named = async (cards: AtlasCardInput[], id = 'MA1') => {
  const set: AtlasSetInput = emptySet({ id, name: 'Baru', cards });
  await nameByJapanese('id', [set]);
  return set.cards.map((card) => card.english);
};

describe('перевод имени по остальным картам списка', () => {
  const translate = translator(
    new Atlas(
      packAtlas('id', [
        emptySet({
          id: 'SV1S', name: 'Lama',
          cards: [
            trainer('SV1S', 1, 'Energi Dasar Api', 'Basic Fire Energy'), trainer('SV1S', 2, 'Perintah Bos (Ghetsis)', "Boss's Orders (Ghetsis)"), trainer('SV1S', 3, 'Perintah Bos (Giovanni)', "Boss's Orders (Giovanni)"),
            trainer('SV1S', 4, 'Registeel EX', 'Registeel EX'), trainer('SV1S', 5, 'Bola (Kecil)', 'Small Ball'), trainer('SV1S', 6, 'Bola (Besar)', 'Big Ball'),
          ],
        }),
      ], '2026-12-01'),
    ),
  );

  it('знаки и уточнение в скобках имени не меняют', () => {
    expect(translate('Energi Dasar Api')).toBe('Basic Fire Energy');
    expect(translate('Energi Dasar {Api}')).toBe('Basic Fire Energy');
    expect(translate('Perintah Bos (Giovanni)')).toBe("Boss's Orders (Giovanni)");
    expect(translate('Perintah Bos (Corvin)')).toBe("Boss's Orders");
  });

  it('«ex» и «EX» — разные механики, а под одним началом с разными именами имени нет', () => {
    expect(translate('Registeel ex')).toBeNull();
    expect(translate('Bola (Sedang)')).toBeNull();
    expect(translate('Kartu Baru')).toBeNull();
  });
});

describe('имена по японскому списку', () => {
  /** Индонезийский MA1 — это M1L и M1S подряд. */
  const composite = () => [...Array.from({ length: 12 }, (_, at) => pokemon('MA1', at, { name: `Kartu ${at}`, english: null }))];

  it('покемоны — по приметам, тренеры — по виду и художнику в сетах, из которых сет собран', async () => {
    const cards = [...composite(), trainer('MA1', 13, 'Kartu Merah Spesial', null, 'Studio Bora Inc.', 'Item'), trainer('MA1', 14, 'Permen Langka', 'Rare Candy', 'Studio Bora Inc.', 'Item'), trainer('MA1', 15, 'Ketetapan Hati Lillie', null, 'Atsushi Furusawa')];
    expect(await named(cards)).toEqual([...SPECIES, ...SPECIES].map(([, english]) => english).concat('Special Red Card', 'Rare Candy', "Lillie's Determination"));
  });

  it('из двух подходящих тренеров не выбирается ни один', async () => {
    const cards = [...composite(), trainer('MA1', 13, 'Kartu Merah Spesial', null, 'Studio Bora Inc.', 'Item'), trainer('MA1', 14, 'Permen Langka', null, 'Studio Bora Inc.', 'Item')];
    expect((await named(cards)).slice(12)).toEqual([null, null]);
  });

  it('сет, который из этих только отчасти, тренеров по ним не называет', async () => {
    const other = Array.from({ length: 6 }, (_, at) => ({ ...pokemon('MA1', at + 12, { name: `Lain ${at}`, english: null }), illustrator: 'Kouki Saitou' }));
    const cards = [...composite().slice(0, 6), ...other, trainer('MA1', 13, 'Ketetapan Hati Lillie', null, 'Yuu Nishida')];
    expect((await named(cards)).at(-1)).toBeNull();
  });

  it('у карты с английским именем оно и есть английское, как бы ни был записан сам знак', async () => {
    expect(await named([trainer('MATL', 1, 'Dawn', null, 'Somebody'), trainer('MATL', 2, 'Spesial RedCard', null)], 'MATL')).toEqual(['Dawn', null]);
  });

  it('те же вид, HP и художник бывают у «Pikachu» и «Pikachu ☆»: знаки имени должны совпасть', async () => {
    setAtlasReader(async () => packAtlas('ja', [emptySet({ id: 'PCG4', name: '金の空、銀の海', cards: [pokemon('PCG4', 4, { name: 'ピカチュウ☆', english: 'Pikachu ☆' })] })], '2026-12-01'));
    expect(await named([pokemon('MATL', 4, { name: 'Pikachu', english: null })], 'MATL')).toEqual([null]);
    expect(await named([pokemon('MATL', 4, { name: 'Pikachu ★', english: null })], 'MATL')).toEqual(['Pikachu ☆']);
  });
});

describe('механика в имени', () => {
  const fits = (name: string, english: string, kind: string | null = 'Basic') => fitsName({ name, kind }, english);

  it('одна и та же на обоих языках, хозяин в скобках не мешает', () => {
    expect(fits('Dudunsparce <Dafin> ex', "Larry's Dudunsparce ex")).toBe(true);
    expect(fits('리자몽 EX', 'Charizard ex')).toBe(false);
    expect(fits('피카츄 V', 'Pikachu VMAX')).toBe(false);
    expect(fits('Shiny', 'Pikachu')).toBe(true);
  });

  it('карта без стадии — это пропущенная в имени LV.X, LEGEND или BREAK, а не V', () => {
    expect(fits('펄기아', 'Palkia LV.X', null)).toBe(true);
    expect(fits('펄기아', 'Palkia LV.X')).toBe(false);
    expect(fits('펄기아', 'Palkia V', null)).toBe(false);
  });
});
