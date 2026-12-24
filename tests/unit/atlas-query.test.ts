import { beforeAll, describe, expect, it } from 'vitest';
import { Atlas } from '@/lib/atlas/format';
import { findCards, findSets, fold, queryTerms, searchLists } from '@/lib/atlas/query';
import { readAtlas } from '../atlas';

let ja: Atlas;
let en: Atlas;
beforeAll(async () => {
  ja = new Atlas(await readAtlas('ja'));
  en = new Atlas(await readAtlas('en'));
});
const ids = (atlas: Atlas, query: string, count = 5) => findCards(atlas, query).slice(0, count).map(({ index }) => atlas.idOf(index));

describe('слова запроса', () => {
  it.each([
    ['Flabébé', 'flabebe'],
    ['Farfetch’d', 'farfetchd'],
    ['Ho-Oh ex', 'ho oh ex'],
    ['ぴかちゅう', 'ピカチュウ'],
    ['ＳＶ２ａ', 'sv2a'],
  ])('«%s» → «%s»', (value, folded) => expect(fold(value)).toBe(folded));

  it('номер с дробью и без, буквенный номер и код сета', () => {
    expect(queryTerms('#028/30th-P')).toEqual([{ text: '028', number: '28', total: '30TH-P', digits: true }]);
    expect(queryTerms('SV2a 25').map(({ number, digits }) => [number, digits])).toEqual([['SV2A', false], ['25', true]]);
  });
});

describe('карты', () => {
  it('имя, номер и сет в любом порядке', () => {
    expect(ids(en, 'charizard ex 125/197')[0]).toBe('sv03-125');
    expect(ids(en, '125 obsidian flames')[0]).toBe('sv03-125');
    expect(ids(ja, 'SV2a ピカチュウ 25')[0]).toBe('SV2a-025');
    expect(ids(ja, 'pikachu 25 sv2a')[0]).toBe('SV2a-025');
  });

  it('точное имя раньше длинного: «Mew» — не Mewtwo', () => {
    const names = findCards(en, 'mew').slice(0, 20).map(({ index }) => en.nameOf(index));
    expect(names.every((name) => name === 'Mew')).toBe(true);
  });

  it('«151» — сначала карты с номером 151, потом сет с таким именем', () => {
    const hits = findCards(ja, '151').map(({ index }) => ja.card(index));
    const last = hits.findLastIndex((card) => card.number === '151');
    expect(hits.slice(0, last + 1).every((card) => card.number === '151')).toBe(true);
    expect(hits.slice(last + 1).some((card) => card.set.id === 'SV2a')).toBe(true);
    expect(ids(ja, 'charizard ex 151', 20)).toContain('SV2a-006');
  });

  it('каждое слово обязательно, пустой запрос — пустой ответ', () => {
    expect(findCards(en, 'charizard blorptastic')).toEqual([]);
    expect(findCards(en, '   ')).toEqual([]);
  });

  it.each<[string, 'en' | 'ja', string]>([
    ['Pikahcu 149', 'en', '30th-149'],
    ['Charzard ex obsidain 125', 'en', 'sv03-125'],
    ['ゲンガ一 MBG', 'ja', 'MBG-003'],
    ['メガゲンガ一ex 003/021', 'ja', 'MBG-003'],
    ['Pikahcu 25/156 SV2a', 'ja', 'SV2a-025'],
  ])('«%s» (%s): опечатка не мешает, нужная карта первая', (query, lang, id) => {
    const atlas = lang === 'ja' ? ja : en;
    expect(findCards(atlas, query)).toEqual([]);
    const { cards, similar } = searchLists([atlas], query);
    expect([atlas.idOf(cards[0]!.index), similar]).toEqual([id, true]);
  });

  it('имя верное, а номера такого нет — все карты с этим именем', () => {
    const all = findCards(en, 'pikachu').length;
    expect(searchLists([en], 'pikachu 5000')).toMatchObject({ cards: { length: all }, similar: true });
  });
});

describe('сеты', () => {
  it.each([
    ['surging sparks', 'sv08'],
    ['SSP', 'sv08'],
    ['sv08', 'sv08'],
  ])('«%s» — %s', (query, id) => expect(findSets(en, query)[0]?.set.id).toBe(id));

  it('опечатка в имени сета', () => {
    const { sets, similar } = searchLists([en], 'surgng sparks');
    expect([sets[0]?.set.id, similar]).toEqual(['sv08', true]);
  });

  it('японский — по английскому и напечатанному имени', () => {
    expect(findSets(ja, 'mirage forest').map(({ set }) => set.id)).toContain('PCG5');
    expect(findSets(ja, 'まぼろしの森').map(({ set }) => set.id)).toContain('PCG5');
  });
});
