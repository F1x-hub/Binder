import { beforeAll, describe, expect, it, vi } from 'vitest';
import { listedByStats } from '@/lib/atlas/candidates';
import { setAtlasReader } from '@/lib/atlas/load';
import { readingsFromLog } from '@/lib/deepseek';
import type { Candidate, DetectedCard } from '@/lib/matching';
import { applyLikeness, chances, nameMisread, search, searchByWords } from '@/scan/identify';
import { readAtlas } from '../atlas';
import { FIXTURES, PAGES, cardAt } from '../fixtures/scan/pages';

/**
 * Поиск по спискам карт (public/atlas) на настоящих чтениях модели: 51 записанный прогон страниц владельца и все
 * чтения, на которых сканер уже ошибался. Сеть запрещена: карта из списка находится без неё. Сходства с фото здесь
 * нет, поэтому ждём, что нужная печать узнана или стоит в вариантах, а чужая сама не выбирается никогда.
 */
const network = vi.fn(async () => {
  throw new Error('сеть здесь не нужна');
});

beforeAll(() => {
  vi.stubGlobal('fetch', network);
  setAtlasReader(readAtlas);
});

const describeList = (list: readonly Candidate[]) =>
  list
    .slice(0, 12)
    .map((card) => `${card.cardId} HP${card.hp ?? '?'}${card.statMismatch ? '✗' : ''}${card.weak ? '~' : ''} ${card.score.toFixed(3)}`)
    .join('; ');

describe('записанные прогоны страниц', () => {
  it.each(FIXTURES.map((fixture) => [`${fixture.page}, прогон ${fixture.run}`, fixture] as const))('%s', async (_, fixture) => {
    const cards = readingsFromLog(fixture.firstPass, fixture.secondPass);
    for (const [row, line] of PAGES[fixture.page].entries()) {
      for (const [col, cell] of line.entries()) {
        if (cell.mode === 'back') continue;
        const { decision, candidates, listed } = await search(cardAt(cards, row, col)!);
        const text = `${cell.label}: ${describeList(candidates)}`;
        expect(listed).toBe(true);
        if (decision.status === 'ready') {
          expect(cell.accept, text).toContain(decision.pick.cardId);
          continue;
        }
        const place = candidates.findIndex(({ cardId }) => cell.accept!.includes(cardId));
        expect(place, text).toBeGreaterThanOrEqual(0);
        // Столько обложек сравнивается с фото в первой волне
        expect(place, text).toBeLessThan(24);
        expect(candidates[place]!.statMismatch, text).toBeFalsy();
      }
    }
  });

  // Фото владельца 22 декабря 2026: второй проход прочитал номер «028/30th-P» как «030/044 CSV1C» и «030/190 CS6bC»
  it('китайские промо 30th-P узнаются первыми в каждом прогоне', async () => {
    for (const { firstPass, secondPass } of FIXTURES.filter(({ page }) => page === '30th')) {
      const cards = readingsFromLog(firstPass, secondPass);
      for (const [col, id] of ['30thSCZSLH-028', '30thSCZSLH-029'].entries()) {
        const { candidates } = await search(cardAt(cards, 0, col)!);
        expect(candidates[0]?.cardId, describeList(candidates)).toBe(id);
        expect(candidates[0]!.score, describeList(candidates)).toBeGreaterThan(0.6);
      }
    }
  });
});

const read = (card: Partial<DetectedCard> & Pick<DetectedCard, 'name'>): DetectedCard => ({
  englishName: null,
  number: null,
  total: null,
  setCode: null,
  holo: false,
  language: 'ja',
  box: null,
  confidence: 0.8,
  ...card,
});
const english = (name: string, card: Partial<DetectedCard>) => read({ name, englishName: name, language: 'en', ...card });
const gengar = (setCode: string | null) => read({ name: 'メガゲンガーex', englishName: 'Mega Gengar ex', number: '003', total: '021', setCode, confidence: 0.95 });
const pikachu = (card: Partial<DetectedCard>) => english('Pikachu ex', { total: '128', confidence: 0.9, ...card });

describe('чтения, на которых сканер ошибался', () => {
  it.each<[string, DetectedCard, string]>([
    ['Walking Wake ex', english('Walking Wake ex', { number: '215', total: '162', hp: 220, type: 'Water', dexId: 1009 }), 'sv05-215'],
    ['Sawsbuck', english('Sawsbuck', { number: '166', total: '162', hp: 130, type: 'Grass', dexId: 586 }), 'sv05-166'],
    ['Trapinch с уровнем в имени', read({ name: 'Trapinch LV.9', englishName: 'Trapinch', number: '115', total: '132', language: 'en', hp: 50, type: 'Fighting', dexId: 328 }), 'dp3-115'],
    ['ゾロア', read({ name: 'ゾロア', englishName: 'Zorua', number: '072', total: '064', setCode: 'SV6a', hp: 70, type: 'Darkness', dexId: 570 }), 'SV6a-072'],
    ['コダック', read({ name: 'コダック', englishName: 'Psyduck', number: '199', total: '193', setCode: 'M2a', hp: 70, type: 'Water', dexId: 54 }), 'M2a-199'],
    ['ビブラーバ', read({ name: 'ビブラーバ', englishName: 'Vibrava', number: '071', total: '064', setCode: 'sv7a', hp: 90, type: 'Fighting', dexId: 329 }), 'SV7a-071'],
    ['フライゴン', read({ name: 'フライゴン', englishName: 'Flygon', number: '088', total: '080', setCode: 'M2', hp: 150, type: 'Fighting', dexId: 330 }), 'M2-088'],
    // Колоды и старые сеты, которых нет в TCGdex или где нет сканов
    ['フライゴン из стартовой колоды', read({ name: 'フライゴン', englishName: 'Flygon', number: '011', total: '019', hp: 100, type: 'Colorless', dexId: 330, confidence: 0.6 }), 'tp:612915'],
    ['ビブラーバ PCG5', read({ name: 'ビブラーバ', englishName: 'Vibrava', number: '065', total: '086', hp: 80, type: 'Colorless', dexId: 329, confidence: 0.6 }), 'PCG5-065'],
    // Код сета прочитан неверно: по коду и номеру нашлась бы чужая メガフシギバナex из M1L
    ...['MBG', 'M1L', 'M1S', 'M2', null].map((code): [string, DetectedCard, string] => [`メガゲンガーex, код ${code}`, gengar(code), 'MBG-003']),
    ['Pikachu ex 149/128', pikachu({ number: '149' }), '30th-149'],
    ['Pikachu ex 150/128', pikachu({ number: '150' }), '30th-150'],
    ['Pikachu ex с опечаткой в имени', pikachu({ name: 'Pikahcu ex', englishName: 'Pikahcu ex', number: '149' }), '30th-149'],
    ['немецкая карта — по переводу имени', read({ name: 'Glurak-ex', englishName: 'Charizard ex', number: '125', total: '197', language: 'de' }), 'sv03-125'],
  ])('%s: узнана', async (_, card, id) => {
    const { decision, candidates } = await search(card);
    expect(decision, describeList(candidates)).toMatchObject({ status: 'ready', pick: { cardId: id } });
  });

  it.each<[string, DetectedCard, string, number]>([
    ['Walking Wake ex «203/162 SV5a»', english('Walking Wake ex', { number: '203', total: '162', setCode: 'SV5a', hp: 220, type: 'Water', confidence: 0.55 }), 'sv05-215', 5],
    ['かがやくリザードン «059/062»', read({ name: 'かがやくリザードン', englishName: 'Radiant Charizard', number: '059', total: '062', hp: 160, type: 'Fire', dexId: 6, confidence: 0.6 }), 'S12a-015', 8],
    ['Bulbasaur «151»', english('Bulbasaur', { number: '151', hp: 80, type: 'Grass', dexId: 1, confidence: 0.6 }), 'mep-037', 3],
    ['Bulbasaur «001/165», вспомнен сет 151', english('Bulbasaur', { number: '001', total: '165', setCode: 'MEW', hp: 80, type: 'Grass', dexId: 1, confidence: 0.6 }), 'mep-037', 3],
    ['Charmander «004/165», вспомнен сет 151', english('Charmander', { number: '004', total: '165', setCode: 'MEW', hp: 80, type: 'Fire', dexId: 4, confidence: 0.6 }), 'mep-038', 3],
    ['«ソロア»: потерян знак озвончения', read({ name: 'ソロア', englishName: 'Zorua', hp: 70, type: 'Darkness', confidence: 0.4 }), 'SV6a-072', 23],
    ['ビブラーバ δ без номера', read({ name: 'ビブラーバ δ-デルタ種', hp: 70, type: 'Psychic', dexId: 329, confidence: 0.4 }), 'tp:611292', 2],
    ['ナックラー δ колоды без номера', read({ name: 'ナックラー', englishName: 'Trapinch', hp: 40, type: 'Psychic', dexId: 328, confidence: 0.4 }), 'tp:611291', 2],
    ['ナックラー δ, тип прочитан неверно', read({ name: 'ナックラー', englishName: 'Trapinch', hp: 40, type: 'Fighting', dexId: 328, confidence: 0.4 }), 'PCG9-035', 3],
    ['フライゴン «033/086»: промо ADV-P', read({ name: 'フライゴン', englishName: 'Flygon', number: '033', total: '086', hp: 120, type: 'Colorless', dexId: 330, confidence: 0.6 }), 'tp:613602', 1],
    ['ビブラーバ «063/086», номер прочитан неверно', read({ name: 'ビブラーバ', englishName: 'Vibrava', number: '063', total: '086', hp: 80, type: 'Colorless', dexId: 329, confidence: 0.85 }), 'PCG5-065', 1],
    ['Pikachu ex «276/217» с уверенностью 0.55', pikachu({ number: '276', total: '217', confidence: 0.55 }), '30th-149', 3],
  ])('%s: на выбор, нужная среди первых', async (_, card, id, among) => {
    const { decision, candidates } = await search(card);
    expect(decision.status, describeList(candidates)).toBe('choose');
    expect(candidates.slice(0, among).map(({ cardId }) => cardId), describeList(candidates)).toContain(id);
    expect(nameMisread(card, candidates)).toBe(false);
  });

  // Экран сканера владельца 24 декабря 2026 (сборка 0.2.1 без списков: «Этой карты нет в базе»)
  it('太阳伊布ex «CSV7C 030/190»: номер и код сета от другого набора, 028/30th-P выбирает фото', async () => {
    const card = read({ name: '太阳伊布ex', englishName: 'Espeon ex', number: '030', total: '190', setCode: 'CSV7C', hp: 260, language: 'zh-cn' });
    const { decision, candidates } = await search(card);
    expect(decision.status, describeList(candidates)).toBe('choose');
    expect(candidates.slice(0, 2).map(({ cardId }) => cardId).sort(), describeList(candidates)).toEqual(['30thDC-014', '30thSCZSLH-028']);
    // Сходство двух обложек с этой картой на фото владельца, измерено на стенде 23 декабря
    const { auto } = applyLikeness({ status: 'choose', options: candidates, manual: false }, { '30thDC-014': 0.082, '30thSCZSLH-028': 0.539 });
    expect(auto?.cardId).toBe('30thSCZSLH-028');
  });

  it('прочитанные атаки отделяют печать колоды от PCG9-036', async () => {
    const attacks = [
      { name: 'かみつく', englishName: 'Bite' },
      { name: 'ソニックノイズ', englishName: 'Sonic Noise' },
    ];
    const { candidates } = await search(read({ name: 'ビブラーバ δ-デルタ種', hp: 70, type: 'Psychic', dexId: 329, confidence: 0.4, attacks }));
    expect(candidates[0], describeList(candidates)).toMatchObject({ cardId: 'tp:611292' });
    expect(candidates[0]!.score).toBeGreaterThan(0.85);
    expect(candidates.find(({ cardId }) => cardId === 'PCG9-036')?.attackMismatch).toBe(true);
  });

  it('«ソルロック» HP 70: имя прочитано неверно, а по HP, типу и атакам находится ゾロア SV6a-072', async () => {
    const card = read({ name: 'ソルロック', englishName: 'Solrock', hp: 70, type: 'Darkness', dexId: 338, confidence: 0.4 });
    expect(nameMisread(card, (await search(card)).candidates)).toBe(true);
    expect((await listedByStats(card))?.map(({ cardId }) => cardId)).toContain('SV6a-072');
  });

  it('карты с таким именем нет ни в одном списке — не нашлась, а не выбор из похожих', async () => {
    const { decision } = await search(english('Blorptastic ex', { number: '999', total: '998' }));
    expect(decision.status).toBe('not-found');
  });

  it('язык не узнан: похожая карта есть, но сама не выбирается', async () => {
    const { decision, candidates } = await search(read({ name: 'Glurak ex', englishName: 'Charizard ex', number: '125', total: '197', language: 'other' }));
    expect(decision.status).toBe('choose');
    expect(candidates[0]).toMatchObject({ cardId: 'sv03-125', approximate: true });
  });

  it('ни один поиск выше не ходил в сеть', () => expect(network).not.toHaveBeenCalled());
});

describe('решение по фото', () => {
  const at = { status: 'choose' as const, manual: false };
  const flygon = (id: string, localId: string, score: number): Candidate => ({
    cardId: id,
    setId: 'ADV-P',
    name: 'フライゴン',
    englishName: 'Flygon',
    localId,
    setName: 'ADV-P',
    printedTotal: null,
    setCode: 'ADV-P',
    releaseDate: null,
    lang: 'ja',
    approximate: false,
    source: 'tcgplayer',
    chance: true,
    weak: true,
    score,
  });

  // Стенд, прогон f2 страницы Trapinch: на 033/ADV-P (голо) модель прочитала «032/088», а 032/ADV-P — та же картинка без голо
  it('та же картинка у печати с другим номером: спросить, а не выбрать', () => {
    const options = [flygon('tp:613601', '032', 0.97), flygon('tp:613602', '033', 0.02)];
    const seen = applyLikeness({ ...at, options }, { 'tp:613601': 0.794, 'tp:613602': 0.77 });
    expect(seen.auto).toBeNull();
    expect(seen.options.map(({ cardId }) => cardId)).toEqual(['tp:613601', 'tp:613602']);
  });

  it('номер подтверждён числом карт: выбирается и при такой же картинке', () => {
    const options = [{ ...flygon('tp:613602', '033', 0.97), weak: undefined }, flygon('tp:613601', '032', 0.02)];
    expect(applyLikeness({ ...at, options }, { 'tp:613601': 0.794, 'tp:613602': 0.77 }).auto?.cardId).toBe('tp:613602');
  });

  it('у остальных печатей другая картинка: похожая выбирается сама', () => {
    const options = [flygon('tp:1', '010', 0.4), flygon('tp:2', '020', 0.4)];
    expect(applyLikeness({ ...at, options }, { 'tp:1': 0.75, 'tp:2': 0.1 }).auto?.cardId).toBe('tp:1');
  });

  it('обложка второй печати не сравнена: картинка может быть та же, сама не выбирается', () => {
    const options = [flygon('tp:1', '010', 0.4), flygon('tp:2', '020', 0.4)];
    expect(applyLikeness({ ...at, options }, { 'tp:1': 0.75 }).auto).toBeNull();
    expect(chances(options, { 'tp:1': 0.75 })[1]!.score).toBeGreaterThan(0.2);
  });
});

describe('поиск словами', () => {
  const find = async (query: string, language: DetectedCard['language'] = 'ja') => (await searchByWords(query, language)).found.map(({ cardId }) => cardId);

  it.each<[string, DetectedCard['language'], string]>([
    ['太阳伊布 028/30th-P', 'zh-cn', '30thSCZSLH-028'],
    ['espeon 28 30th', 'zh-cn', '30thSCZSLH-028'],
    ['げんがー MBG 3', 'ja', 'MBG-003'],
    ['charizard 125 obsidian', 'en', 'sv03-125'],
    ['flabebe', 'en', 'sv06-086'],
    ['리자몽 151 006', 'ko', 'SV2a-006'],
  ])('«%s» (%s)', async (query, language, id) => {
    expect((await find(query, language)).slice(0, 60)).toContain(id);
  });

  it('язык фото прочитан неверно: карта находится в списке другого языка', async () => {
    expect((await find('太阳伊布ex 028/30th-P', 'en'))[0]).toBe('30thSCZSLH-028');
  });

  it('опечатка в имени не мешает', async () => {
    const { found, similar } = await searchByWords('Charzard ex', 'en');
    expect([found[0]?.name, similar]).toEqual([expect.stringMatching(/^Charizard ex/), true]);
  });

  it('печатей с одним именем сотни: находятся все, и с опечаткой тоже', async () => {
    const all = await find('Pikachu');
    expect(all.length).toBeGreaterThan(500);
    expect(new Set(all).size).toBe(all.length);
    expect((await find('Pikahcu')).slice(0, 200)).toEqual(all.slice(0, 200));
  });

  it('опечатка, а язык прочитан неверно: карта с этим номером выше своего языка', async () => {
    const { found, similar } = await searchByWords('Esepon 28', 'en');
    expect([found[0]?.cardId, similar]).toEqual(['30thSCZSLH-028', true]);
    expect(found[1]).toMatchObject({ lang: 'en', name: 'Espeon' });
  });
});
