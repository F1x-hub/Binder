import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { limitlessImage } from '@/lib/limitless';
import { limitlessInput, limitlessKind, limitlessSet, limitlessSets, mergeSetLists, parseSetList, parseSetRows, printedName } from '@/lib/limitless-set';

/** Строки таблицы сета, как их отдаёт limitlesstcg.com/cards/jp/MBG?display=list. */
function row(set: string, number: string, name: string, { query = '', kind = '<span class="ptcg-symbol">D</span> Stage 2', rarity = '' } = {}): string {
  return `<tr data-hover="https://cdn/tpc/${set}/${set}_${number}_R_JP_XS.png">
    <td><span class="card-set" data-tooltip="スターターセットMEGA"><img class="set" alt="${set}">${set}</span></td>
    <td><a href="/cards/jp/${set}/${number}${query}">${number}</a></td>
    <td><a href="/cards/jp/${set}/${number}${query}">${name}</a></td>
    <td class="md-only"><a href="/cards/jp/${set}/${number}${query}">${kind}</a></td>
    <td class="md-only"><a href="/cards/jp/${set}/${number}${query}">${rarity}</a></td>
  </tr>`;
}

const page = (rows: string) => `<table class="data-table"><tr><th>Set</th><th>No</th><th>Name</th></tr>${rows}</table>`;
const translated = { query: '?translate=en' };

const JP = page(row('MBG', '1', 'ゴース') + row('MBG', '3', 'メガゲンガーex', { rarity: 'Double Rare' }) + row('MBG', '2', 'ゴースト') + row('MBG', '19', 'アイリスの闘志', { kind: 'Supporter' }));
const EN = page(row('MBG', '1', 'Gastly', translated) + row('MBG', '2', 'Haunter', translated) + row('MBG', '3', 'Mega Gengar ex', translated) + row('MBG', '19', 'Iris&#039;s Fighting Spirit', translated));
const DARK = { type: 'Darkness', stage: 'Stage 2', rarity: null };

describe('таблица сета Limitless', () => {
  it('из строки берутся код сета, номер, имя, вид и редкость; заголовок и пустые ссылки пропускаются', () => {
    expect(parseSetList(JP, 'MBG')).toEqual([
      { set: 'MBG', number: '1', name: 'ゴース', ...DARK },
      { set: 'MBG', number: '3', name: 'メガゲンガーex', ...DARK, rarity: 'Double Rare' },
      { set: 'MBG', number: '2', name: 'ゴースト', ...DARK },
      { set: 'MBG', number: '19', name: 'アイリスの闘志', type: null, stage: 'Supporter', rarity: null },
    ]);
  });

  it('код сета без учёта регистра, но в ответе — как у Limitless; строки чужого сета отбрасываются', () => {
    const html = page(row('SV2a', '94', 'ゲンガー') + row('SV2', '5', 'ほか'));
    expect(parseSetList(html, 'SV2A').map(({ set, number }) => [set, number])).toEqual([['SV2a', '94']]);
  });

  it('английские имена — по номеру, сущности HTML раскрываются, порядок — по номеру', () => {
    expect(mergeSetLists(parseSetList(JP, 'MBG'), parseSetList(EN, 'MBG')).map(({ number, name, englishName }) => [number, name, englishName])).toEqual([
      ['1', 'ゴース', 'Gastly'],
      ['2', 'ゴースト', 'Haunter'],
      ['3', 'メガゲンガーex', 'Mega Gengar ex'],
      ['19', 'アイリスの闘志', "Iris's Fighting Spirit"],
    ]);
    expect(mergeSetLists(parseSetList(JP, 'MBG'), [])[0]!.englishName).toBeNull();
  });

  it('Mega эпохи XY записана только в стадии — в имени она появляется', () => {
    const kind = '<span class="ptcg-symbol">P</span> Mega Evolution';
    const [card] = mergeSetLists(parseSetList(page(row('XY4', '35', 'ゲンガーEX', { kind })), 'XY4'), parseSetList(page(row('XY4', '35', 'Gengar-EX', { kind })), 'XY4'));
    expect(card).toMatchObject({ name: 'MゲンガーEX', englishName: 'M Gengar-EX', stage: 'MEGA', type: 'Psychic' });
  });

  it('у двухтиповой карты два знака типа: берётся первый, в стадию второй не попадает', () => {
    const kind = '<span class="ptcg-symbol">M</span> <span class="ptcg-symbol">F</span> Mega Evolution';
    const [card] = mergeSetLists(parseSetList(page(row('XY11b', '33', 'ハガネールEX', { kind })), 'XY11b'), []);
    expect(card).toMatchObject({ name: 'MハガネールEX', stage: 'MEGA', type: 'Metal' });
  });

  it('вид карты — из стадии: покемон по знаку типа, остальные по словам', () => {
    expect(limitlessKind({ type: 'Fire', stage: 'Stage 1' })).toEqual({ category: 'Pokemon', kind: 'Stage1' });
    expect(limitlessKind({ type: 'Fire', stage: 'BREAK Evolution' })).toEqual({ category: 'Pokemon', kind: 'BREAK' });
    expect(limitlessKind({ type: 'Fire', stage: null })).toEqual({ category: 'Pokemon', kind: null });
    expect(limitlessKind({ type: null, stage: 'Item (Tool)' })).toEqual({ category: 'Trainer', kind: 'Tool' });
    expect(limitlessKind({ type: null, stage: 'Basic Energy' })).toEqual({ category: 'Energy', kind: 'Normal' });
    expect(limitlessKind({ type: null, stage: null })).toEqual({ category: null, kind: null });
  });

  it('базовая энергия — под кодом, как на карте, а её скан лежит под буквой', () => {
    const energy = { kind: 'Basic Energy' };
    const [card] = mergeSetLists(parseSetList(page(row('M6a', 'G', '基本草エネルギー', energy)), 'M6a'), []);
    expect(card).toMatchObject({ number: 'GRA', name: '基本草エネルギー' });
    expect(limitlessImage({ region: 'jp', set: 'M6a', number: 'GRA' }, 'SM')).toMatch(/\/M6a_G_R_JP_SM\.png$/);
  });

  it('машинное имя TCGdex уступает напечатанному, но уточнение в скобках остаётся', () => {
    expect([printedName('蝶', 'バタフリー'), printedName('博士の研究（オーキド博士）', '博士の研究'), printedName('ピカチュウex', 'ピカチュウex')]).toEqual(['バタフリー', '博士の研究（オーキド博士）', 'ピカチュウex']);
  });

  it('карта для списка расширения: номер из трёх знаков, ID — с кодом Limitless', () => {
    const [card] = mergeSetLists(parseSetList(JP, 'MBG'), parseSetList(EN, 'MBG'));
    expect(limitlessInput(card!, 'MBG')).toMatchObject({ id: 'lt:MBG-1', source: 'limitless', number: '001', name: 'ゴース', english: 'Gastly', types: ['Darkness'], category: 'Pokemon', kind: 'Stage2', scans: 2 });
  });
});

/** Строка общего списка сетов. */
const setRow = (code: string, name: string, date: string, count: string) => `<tr>
  <td><a href="/cards/jp/${code}"><img class="set" alt="${code}"> ${name} <span class="code annotation">${code}</span></a></td>
  <td><a href="/cards/jp/${code}">${date}</a></td><td class="md-only"><a href="/cards/jp/${code}">${count}</a></td></tr>`;

describe('список сетов Limitless', () => {
  it('код, имя, дата и сколько карт; у только что вышедшего сета числа ещё нет', () => {
    expect(parseSetRows(`<table><tr><th>Name</th></tr>${setRow('M7', 'Fire &amp; Ice', '27 Nov 26', '')}${setRow('SV2a', 'Pokemon Card 151', '9 Jun 23', '210')}</table>`)).toEqual([
      { code: 'M7', english: 'Fire & Ice', date: '2026-11-27', count: null },
      { code: 'SV2a', english: 'Pokemon Card 151', date: '2023-06-09', count: 210 },
    ]);
  });
});

describe('загрузка из Limitless', () => {
  let requests: string[] = [];
  let pages: Record<string, string | number> = {};

  beforeEach(() => {
    requests = [];
    pages = {};
    vi.stubGlobal('fetch', async (input: string | URL) => {
      const url = String(input);
      requests.push(url);
      const body = pages[url.includes('translate=en') ? 'en' : 'jp'] ?? 404;
      return typeof body === 'number' ? new Response('', { status: body }) : new Response(body, { status: 200 });
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('два запроса на сет — с японскими и английскими именами', async () => {
    pages = { jp: JP, en: EN };
    const set = await limitlessSet('MBG');
    expect(set).toMatchObject({ name: 'スターターセットMEGA' });
    expect(set?.cards.map((card) => `${card.number} ${card.englishName}`)).toEqual(['1 Gastly', '2 Haunter', '3 Mega Gengar ex', "19 Iris's Fighting Spirit"]);
    expect(requests).toEqual([
      'https://limitlesstcg.com/cards/jp/MBG?display=list&show=all',
      'https://limitlesstcg.com/cards/jp/MBG?display=list&show=all&translate=en',
    ]);
  });

  it('перевод не пришёл — список с японскими именами; сета нет — null; не отвечает — ошибка', async () => {
    pages = { jp: JP, en: 503 };
    expect((await limitlessSet('MBG'))?.cards[0]).toMatchObject({ name: 'ゴース', englishName: null });
    pages = { jp: page('') };
    expect(await limitlessSet('ZZZ')).toBeNull();
    pages = { jp: 503 };
    await expect(limitlessSet('MBG')).rejects.toThrow();
  });

  it('страница сетов другой формы — ошибка, а не «сетов нет»; странный код — без запроса', async () => {
    pages = { jp: '<html>Checking your browser</html>' };
    await expect(limitlessSets()).rejects.toThrow();
    requests = [];
    expect(await limitlessSet('../etc')).toBeNull();
    expect(requests).toHaveLength(0);
  });
});
