import { afterEach, describe, expect, it, vi } from 'vitest';
import { findQuerySet } from '@/lib/catalog';
import type { TcgdexLanguage } from '@/lib/languages';
import { candidateSet, knownSetName, printedSet, setNames, setSearchNames, type SetRef } from '@/lib/set-names';
import { ASIA_CODES, CN_CODES, JA_CODES, JA_TCGDEX, KO_CODES } from '@/lib/set-names-data';
import { limitlessSetsFrom, liveSetName, needsLiveSetName, pikaqianSetsFrom } from '@/lib/set-names-live';
import { TCGDEX_JA_TO_TCGPLAYER } from '@/lib/tcgplayer';

afterEach(() => vi.unstubAllGlobals());

const inCatalog = (catalog: TcgdexLanguage, setId: string, setName: string): SetRef => ({ catalog, lang: catalog, setId, setName });

describe('имя сета для показа', () => {
  it('английское главным, оригинальное вторым, с языком', () => {
    expect(setNames(inCatalog('ja', 'PCG5', 'まぼろしの森'))).toEqual({ primary: 'Mirage Forest', secondary: 'まぼろしの森', secondaryLang: 'ja' });
    expect(setNames(inCatalog('zh-cn', 'CSV1C', '补充包 亘古开来'))).toEqual({
      primary: 'Eternal Birth',
      secondary: '补充包 亘古开来',
      secondaryLang: 'zh-Hans',
    });
    expect(setNames(inCatalog('zh-tw', 'SC2a', '無極力量 SET A'))).toEqual({
      primary: 'Infinite Power Set A',
      secondary: '無極力量 SET A',
      secondaryLang: 'zh-Hant',
    });
    expect(setNames(inCatalog('ko', 'sm8b', '썬&문 하이클래스팩 「GX 울트라샤이니」'))).toMatchObject({ primary: 'GX Ultra Shiny', secondaryLang: 'ko' });
    expect(setNames(inCatalog('th', 'SV9s', 'สายใยแห่งโชคชะตา'))).toMatchObject({ primary: 'Bonds of Destiny', secondaryLang: 'th' });
    expect(setNames(inCatalog('id', 'SV3s', 'Kilau Hitam'))).toMatchObject({ primary: 'Black Shine', secondaryLang: 'id' });
  });

  it('у английского сета имя одно', () => {
    expect(setNames(inCatalog('en', 'sv08', 'Surging Sparks'))).toEqual({ primary: 'Surging Sparks', secondary: null });
  });

  it('одинаковые имена не повторяются', () => {
    expect(setNames(inCatalog('ja', 'M6a', '30th CELEBRATION')).secondary).toBeNull();
    expect(setNames(inCatalog('zh-tw', 'S10b', 'Pokémon GO')).secondary).toBeNull();
  });

  it('нет в таблице — остаётся оригинальное, с языком; с именем из сети оно вторым', () => {
    const fresh = inCatalog('ja', 'M99', '未来のセット');
    expect(setNames(fresh)).toEqual({ primary: '未来のセット', lang: 'ja', secondary: null });
    expect(setNames({ ...fresh, setEnglish: 'Future Set' })).toEqual({ primary: 'Future Set', secondary: '未来のセット', secondaryLang: 'ja' });
    // Имя сета не пришло, виден только код: это не японский текст
    expect(setNames(inCatalog('ja', 'M99', 'M99')).lang).toBeUndefined();
  });

  it('у карты вне базы второе — код с карты, без языка', () => {
    expect(setNames(printedSet('ja', 'MBG'))).toEqual({ primary: 'MEGA Starter Set Mega Gengar ex', secondary: 'MBG', secondaryLang: undefined });
    expect(setNames(printedSet('ja', 'PCG-P'))).toEqual({ primary: 'PCG-P Promotional Cards', secondary: null });
    expect(setNames(printedSet('fr', 'OBF'))).toEqual({ primary: 'OBF', lang: undefined, secondary: null });
    expect(setNames({ catalog: null, lang: 'ja', setId: 'x', setName: 'Без сета', printed: { setCode: null } }).primary).toBe('Без сета');
    // Код с карты — произвольная строка
    expect(setNames(printedSet('ja', 'constructor')).primary).toBe('constructor');
  });

  it('исправленное оригинальное имя: в TCGdex у сета стоит имя другого', () => {
    expect(setNames(inCatalog('ja', 'CP5', '冷酷の反逆者'))).toMatchObject({
      primary: 'Mythical & Legendary Dream Shine Collection',
      secondary: '幻・伝説ドリームキラコレクション',
    });
    expect(setNames(inCatalog('zh-tw', 'S11', '三連音爆'))).toMatchObject({ primary: 'Lost Abyss', secondary: '迷途深淵' });
  });
});

describe('тот сет, а не похожий', () => {
  it('один код — разные сеты у TCGdex и на карте (Limitless)', () => {
    expect(knownSetName(inCatalog('ja', 'XY8b', '赤い閃光'))).toBe('Red Flash');
    expect(knownSetName(printedSet('ja', 'XY8b'))).toBe('Blue Shock');
    expect(knownSetName(inCatalog('ja', 'BW1b', 'ホワイトコレクション'))).toBe('White Collection');
    expect(knownSetName(printedSet('ja', 'BW1b'))).toBe('Black Collection');
  });

  it('в списке карт у этих сетов имена с самих карт: под именем из TCGdex стоял соседний сет', () => {
    expect(knownSetName(inCatalog('ja', 'BW1b', 'ブラックコレクション'))).toBe('Black Collection');
    expect(knownSetName(inCatalog('ja', 'XY8b', '青い衝撃'))).toBe('Blue Shock');
    expect(knownSetName(inCatalog('ja', 'XY11b', '爆熱の闘士'))).toBe('Fever-Burst Fighter');
    expect(knownSetName(inCatalog('ja', 'XY11b', '冷酷の反逆者'))).toBe('Cruel Traitor');
  });

  it('один ID на два сета у TCGdex', () => {
    expect(knownSetName(inCatalog('ja', 'BW8a', 'ラセンフォース'))).toBe('Spiral Force');
    expect(knownSetName(inCatalog('ja', 'BW8a', 'ライデンナックル'))).toBe('Thunder Knuckle');
    expect(knownSetName(inCatalog('ja', 'BW8a', 'что-то другое'))).toBeNull();
  });

  it('у азиатских изданий под тем же кодом бывает другой товар', () => {
    expect(knownSetName(printedSet('ja', 'SVK'))).toBe('Stellar Miracle Deck Build Box');
    expect(knownSetName(printedSet('zh-tw', 'SVK'))).toBe('Paradise Dragona Deck Build Box');
    expect(knownSetName(printedSet('id', 'SVK'))).toBe('Stellar Guidance Deck Build Box');
    // «SCd» в Японии — набор Grimmsnarl, «SCD» на Тайване — колода Strength
    expect(knownSetName(inCatalog('zh-tw', 'SCD', '強大'))).toBe('Strength V Starter Deck');
    expect(knownSetName(printedSet('ja', 'SCd'))).toBe('Grimmsnarl Starter Set VMAX');
  });

  it('корейский код другого товара и код без учёта регистра', () => {
    expect(knownSetName(inCatalog('ko', 'SMK', '…'))).toBe('Starmie-GX Starter Set');
    expect(knownSetName(inCatalog('ko', 'xy11b', '…'))).toBe('Fever-Burst Fighter');
    expect(knownSetName(inCatalog('ko', 'm6', '…'))).toBe('Storm Emeralda');
    // Код «MG» напечатан на картах двух корейских наборов: который из них, говорит сет списка
    expect(knownSetName({ ...printedSet('ko', 'MG'), group: 'ko:MEGA-MG' })).toMatch(/Special Deck Set$/);
    expect(knownSetName(inCatalog('ko', 'MG', '…'))).toBe('Mewtwo vs Genesect Deck Kit (Genesect)');
  });

  it('имена сетов до BW — те же, что у сетов TCGplayer, из которых берутся карты', () => {
    const slug = (name: string) =>
      name
        .normalize('NFKD')
        .replace(/[̀-ͯ']/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
    for (const [id, url] of Object.entries(TCGDEX_JA_TO_TCGPLAYER)) {
      expect(url.replace(/^(l\d|ll)-/, ''), id).toBe(slug(JA_TCGDEX[id] ?? ''));
    }
  });
});

describe('таблица', () => {
  const tables = { JA_CODES, JA_TCGDEX, KO_CODES, ASIA_CODES, CN_CODES };
  it.each(Object.entries(tables))('%s: имена латиницей, без пустых и без остатков разметки', (_, table) => {
    for (const [code, name] of Object.entries(table)) {
      expect(name.trim(), code).toBe(name);
      expect(name, code).toMatch(/^[A-Za-z0-9]/);
      expect(name, code).not.toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]|&[a-z#]+;/u);
    }
  });

  it('коды не расходятся только регистром', () => {
    for (const table of [JA_CODES, KO_CODES, ASIA_CODES, CN_CODES]) {
      const codes = Object.keys(table).map((code) => code.toLowerCase());
      expect(new Set(codes).size).toBe(codes.length);
    }
  });
});

describe('поиск и сканер', () => {
  it('для поиска — все имена сета и код', () => {
    expect(setSearchNames(inCatalog('ja', 'PCG5', 'まぼろしの森'))).toEqual(['Mirage Forest', 'まぼろしの森', 'PCG5']);
    expect(setSearchNames(inCatalog('ja', 'CP5', '冷酷の反逆者'))).toContain('冷酷の反逆者');
  });

  it('вариант сканера: каталог, Limitless, Pokémon Asia, TCGplayer', () => {
    const candidate = (source: 'tcgdex' | 'limitless' | 'asia' | 'tcgplayer', lang: TcgdexLanguage, setId: string, setName: string) =>
      setNames(candidateSet({ source, lang, setId, setName })).primary;
    expect(candidate('tcgdex', 'ja', 'PCG3', 'ロケット団の逆襲')).toBe('Rocket Gang Strikes Back');
    expect(candidate('limitless', 'ja', 'MBG', 'MBG')).toBe('MEGA Starter Set Mega Gengar ex');
    expect(candidate('asia', 'zh-tw', 'MTL', 'MTL')).toBe('Tactics Deck Mega Charizard X ex');
    expect(candidate('asia', 'zh-tw', '', 'Без сета')).toBe('Без сета');
    expect(candidate('tcgplayer', 'ja', 'Flygon Constructed Starter Deck', 'Flygon Constructed Starter Deck')).toBe('Flygon Constructed Starter Deck');
  });

  it('свой поиск сканера находит сет по английскому имени', () => {
    const sets = [
      { id: 'PCG5', name: 'まぼろしの森', cardCount: { official: 86, total: 86 } },
      { id: 'SV2a', name: 'ポケモンカード151', cardCount: { official: 165, total: 210 } },
    ];
    const english = (set: { id: string; name: string }) => knownSetName(inCatalog('ja', set.id, set.name));
    expect(findQuerySet(['Mirage', 'Forest'], sets, english)).toMatchObject({ set: { id: 'PCG5' }, rest: [] });
    expect(findQuerySet(['まぼろしの森'], sets, english)).toMatchObject({ set: { id: 'PCG5' }, rest: [] });
    expect(findQuerySet(['Mirage', 'Forest'], sets).set).toBeNull();
  });
});

describe('имя нового сета из сети', () => {
  const row = (code: string, name: string) =>
    `<td><a href="/cards/jp/${code}?translate=en"><img class="set" alt="${code}" src="x.png"> ${name} <span class="code annotation">${code}</span></a></td>`;

  it('разбор страницы Limitless и списка PikaQian', () => {
    expect(limitlessSetsFrom(row('M99', 'Fire &amp; Ice') + row('M6', 'Storm Emeralda'))).toEqual([
      ['m99', 'Fire & Ice'],
      ['m6', 'Storm Emeralda'],
    ]);
    expect(
      pikaqianSetsFrom({ 'routes/sets._index': { data: { sets: [{ id: 'csv99c', english_name: 'New Set' }, { id: 'x', english_name: null }, null] } } }),
    ).toEqual([['csv99c', 'New Set']]);
    expect(pikaqianSetsFrom(null)).toEqual([]);
  });

  it('спрашивается только у сетов, которых нет в таблице; у азиатских — только бустеры', async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        asked.push(url);
        return new Response(row('M99', 'Fire &amp; Ice') + row('SVZZ', 'Japanese Deck'));
      }),
    );
    expect(needsLiveSetName(inCatalog('ja', 'PCG5', 'まぼろしの森'))).toBe(false);
    expect(needsLiveSetName(inCatalog('en', 'sv08', 'Surging Sparks'))).toBe(false);
    expect(await liveSetName(inCatalog('ja', 'PCG5', 'まぼろしの森'))).toBeNull();
    expect(await liveSetName(inCatalog('zh-tw', 'SVZZ', '新')).catch(() => 'ошибка')).toBeNull();
    expect(asked).toEqual([]);
    expect(await liveSetName(inCatalog('ja', 'M99', '未来'))).toBe('Fire & Ice');
    expect(await liveSetName(inCatalog('zh-tw', 'M99', '未來'))).toBe('Fire & Ice');
    expect(asked.every((url) => url.startsWith('https://limitlesstcg.com/'))).toBe(true);
  });

  it('сеть не ответила — имени нет, ошибки нет', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 503 })));
    expect(await liveSetName(inCatalog('zh-cn', 'CSV99C', '补充包'))).toBeNull();
  });
});
