import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseCatalogState } from '@/app/pages/catalog/catalog-state';
import { stillAhead } from '@/app/pages/catalog/useCopies';
import { languageToAdd } from '@/app/pages/catalog/useListLanguage';
import type { Atlas } from '@/lib/atlas/format';
import { atlasNow, openAtlas, setAtlasReader } from '@/lib/atlas/load';
import { searchLists } from '@/lib/atlas/query';
import type { OwnedCard } from '@/lib/collection';
import { CATALOG_LANGUAGES } from '@/lib/languages';
import { readAtlas } from '../atlas';

let lists: Atlas[];
beforeAll(async () => {
  setAtlasReader(readAtlas);
  lists = (await Promise.all(CATALOG_LANGUAGES.map(openAtlas))) as Atlas[];
});
afterAll(() => setAtlasReader(() => Promise.reject(new Error('списка нет'))));

describe('поиск сразу по всем спискам', () => {
  const found = (query: string, count = 3) =>
    searchLists(lists, query)
      .cards.slice(0, count)
      .map(({ atlas, index }) => `${atlas.lang} ${atlas.idOf(index)}`);

  it.each(['028/30th-P', 'espeon ex 028/30th-P', 'espeon ex 028/30', '太阳伊布ex 028'])('карта с фото владельца: «%s»', (query) =>
    expect(found(query, 1)).toEqual(['zh-cn 30thSCZSLH-028']),
  );

  it('номер с числом карт важнее просто номера', () => {
    expect(found('125/197', 1)).toEqual(['en sv03-125']);
  });

  it('целиком ничего не подошло — похожие, и это видно', () => {
    const typo = searchLists(lists, 'Umbreom ex 029');
    expect(typo.similar).toBe(true);
    expect(typo.cards.slice(0, 5).every(({ atlas, index }) => /umbreon/i.test(atlas.englishOf(index) ?? atlas.nameOf(index)))).toBe(true);
    expect(searchLists(lists, 'umbreon ex 029').similar).toBe(false);
    expect(searchLists(lists, 'zzzzqqqq 5000')).toEqual({ cards: [], sets: [], similar: true });
  });

  it('сет находится на всех языках, где он вышел', () => {
    const sets = searchLists(lists, 'SV2a').sets.map(({ atlas, set }) => `${atlas.lang} ${set.id}`);
    expect(sets).toEqual(expect.arrayContaining(['ja SV2a', 'ko SV2a', 'zh-tw SV2a']));
  });
});

describe('«+» и «−» видны сразу, а запись идёт следом', () => {
  it('обещанные копии гаснут, когда альбом их догоняет', () => {
    expect(stillAhead(1, 1)).toBe(0);
    // Нажато три раза, пришла первая запись
    expect(stillAhead(3, 1)).toBe(2);
    // Пришло сразу всё, и ещё копия из другого окна
    expect(stillAhead(2, 3)).toBe(0);
    // «+» не записан, а в другом окне копию убрали: обещанное остаётся
    expect(stillAhead(1, -1)).toBe(1);
    expect(stillAhead(-2, -1)).toBe(-1);
    expect(stillAhead(0, 5)).toBe(0);
  });
});

describe('что выбрано в каталоге', () => {
  it('чужое и старое содержимое хранилища не ломает страницу', () => {
    const empty = { query: '', lang: null, mine: false, only: null };
    expect(parseCatalogState(null)).toEqual(empty);
    expect(parseCatalogState('мусор')).toEqual(empty);
    expect(parseCatalogState({ query: 5, lang: 'fr', mine: 'yes', only: 'xx' })).toEqual(empty);
    expect(parseCatalogState({ query: 'x'.repeat(200), lang: 'ja', mine: true, only: 'ko' })).toEqual({ query: 'x'.repeat(80), lang: 'ja', mine: true, only: 'ko' });
  });
});

describe('на каком языке «+» добавляет карту', () => {
  const card = (docId: string, lang: OwnedCard['lang']) =>
    ({ docId: lang === 'en' ? docId : `${docId}_${lang}`, cardId: docId, catalog: 'en', setId: docId.split('-')[0]!, lang, count: 1, printed: null }) as OwnedCard;

  it('как у карт этого сета в альбоме, потом как у всех английских', () => {
    const en = atlasNow('en')!;
    const album = [card('sv08-001', 'de'), card('sv03-125', 'fr'), card('sv03-006', 'fr')];
    expect(languageToAdd(en, en.set('sv08')!, album)).toBe('de');
    expect(languageToAdd(en, en.set('sv07')!, album)).toBe('fr');
    expect(languageToAdd(en, null, album)).toBe('fr');
    expect(languageToAdd(en, null, [])).toBe('en');
    const ja = atlasNow('ja')!;
    expect(languageToAdd(ja, ja.set('SV2a')!, album)).toBe('ja');
  });
});
