import { describe, expect, it } from 'vitest';
import { findByStats } from '@/lib/catalog';
import { mergeReread } from '@/lib/deepseek';
import { byScore, kanaVariants, type Candidate, type DetectedCard } from '@/lib/matching';
import { scanReport } from '@/scan/scan-report';
import { applyLikeness, breakLookTies, keptExtras, nameMisread, orderOptions } from '@/scan/identify';
import { languageOf, toNewCard, type Photo, type ScanItem } from '@/scan/useScan';
import { ART_SOURCES, viewArt } from '@/lib/card-art';

/**
 * Регрессия после сверки по HP (пересканированная страница Walking Wake, 22 ноября 2026):
 * かがやくリザードン «059/062 · HP 160» и Bulbasaur «151 · HP 80» получили варианты чужих имён с тем же HP.
 * Причина — TCGdex ищет `dexId=6` вхождением (6, 16, 60…), и «печати с тем же HP» были случайными
 * картами. Здесь — правила, которые держат печати прочитанного имени выше находок по HP.
 */
const card = (cardId: string, extra: Partial<Candidate> = {}): Candidate =>
  ({ cardId, name: cardId, setId: 'S', localId: '1', setName: 'S', printedTotal: null, setCode: null, releaseDate: null, lang: 'ja', approximate: false, source: 'tcgdex', score: 0.5, ...extra }) as Candidate;

const detected = (extra: Partial<DetectedCard> = {}): DetectedCard => ({
  name: 'かがやくリザードン',
  englishName: 'Radiant Charizard',
  number: '059',
  total: '062',
  setCode: null,
  holo: true,
  language: 'ja',
  box: null,
  confidence: 0.6,
  hp: 160,
  type: 'Fire',
  ...extra,
});

describe('печати имени — выше находок по HP', () => {
  it('печать имени с тем же HP первой, даже если находка по HP похожа на фото больше', () => {
    const radiant = card('S12a-015', { hp: 160, types: ['Fire'] });
    const extra = card('M4-013', { hp: 160, types: ['Fire'], byStats: true });
    const options = orderOptions([radiant], [extra], { 'S12a-015': 0.4, 'M4-013': 0.9 });
    expect(options.map((option) => option.cardId)).toEqual(['S12a-015', 'M4-013']);
  });

  it('порядок групп: печати имени, находки по HP, печати с другим HP', () => {
    const wrong = card('X-1', { hp: 120, statMismatch: true });
    const right = card('X-2', { hp: 160 });
    const extra = card('X-3', { byStats: true });
    expect(orderOptions([wrong, right], [extra], { 'X-1': 0.9, 'X-2': 0.1, 'X-3': 0.5 }).map((option) => option.cardId)).toEqual(['X-2', 'X-3', 'X-1']);
  });

  it('«имя прочитано неверно» — только если у всех печатей имени HP известен и расходится', () => {
    expect(nameMisread(detected(), [card('A', { hp: 120, types: ['Fire'] }), card('B', { hp: null })])).toBe(false);
    expect(nameMisread(detected(), [card('A', { hp: 120, types: ['Fire'] })])).toBe(true);
    // Без типа поиск по одному HP бессмыслен
    expect(nameMisread(detected({ type: null }), [card('A', { hp: 120 })])).toBe(false);
    expect(nameMisread(detected({ hp: null }), [card('A', { hp: 120 })])).toBe(false);
  });

  it('поиск по HP без типа не идёт', async () => {
    expect(await findByStats(detected({ type: null }))).toEqual([]);
  });

  it('печать с другим HP — после остальных при любой оценке', () => {
    const list = [card('A', { score: 0.6, statMismatch: true }), card('B', { score: 0.05 })].sort(byScore);
    expect(list.map((option) => option.cardId)).toEqual(['B', 'A']);
  });

  it('находки по HP, непохожие на фото, в варианты не попадают; печати имени остаются', () => {
    const radiant = card('S12a-015', { hp: 160 });
    const next = applyLikeness({ status: 'choose', options: [radiant], manual: false }, { 'S12a-015': 0.2, 'M4-013': 0.3 }, [card('M4-013', { byStats: true })]);
    expect(next.options.map((option) => option.cardId)).toEqual(['S12a-015']);
  });
});

describe('язык выбранной карты', () => {
  it.each<[DetectedCard['language'], Partial<Candidate>, DetectedCard['language'], string]>([
    ['fr', { lang: 'en' }, 'fr', 'французская карта сверяется с английским списком и остаётся французской'],
    ['ja', { lang: 'zh-tw' }, 'zh-tw', 'модель ошиблась языком, карта выбрана в другом списке'],
    ['other', { lang: 'en', approximate: true }, 'other', 'язык не определён, карта английского списка — только похожая'],
    ['other', { lang: 'en' }, 'en', 'язык не определён, а в поиске выбран английский список'],
  ])('%s → %o: %s (%s)', (language, pick, expected) => {
    expect(languageOf({ detected: detected({ language }), pick: card('sv03-125', pick) })).toBe(expected);
  });
});

describe('отчёт скана', () => {
  const photo: Photo = { id: 'p1', file: new File([], 'page.jpg'), status: 'done' };
  const item = {
    id: 'i1',
    photoId: 'p1',
    detected: detected(),
    status: 'choose',
    options: [card('S12a-015', { hp: 160, image: 'https://assets.tcgdex.net/ja/S/S12a/015' })],
    pick: null,
    manual: false,
    details: {},
    price: null,
    thumb: 'data:image/webp;base64,AAAA',
    photo: 'data:image/jpeg;base64,BBBB',
    keepPhoto: false,
    searchFailed: false,
    look: null,
    likeness: { 'S12a-015': 0.62 },
    looking: false,
    bestLook: 'S12a-015',
    byLook: false,
  } as ScanItem;

  it('оба прохода модели как JSON, прочитанное, варианты со сходством и решение — без картинок', () => {
    const text = scanReport(
      [photo],
      [item],
      {
        p1: {
          firstPass: JSON.stringify({ cards: [{ name: 'かがやくリザードン', number: '059' }] }),
          secondPass: [
            { cards: [0], raw: '{"cards":[{"index":1,"name":"かがやくリザードン"}]}' },
            { cards: [1], raw: null, error: 'rate-limit' },
          ],
        },
      },
      new Date('2026-11-22T10:00:00Z'),
    );
    const report = JSON.parse(text);
    expect(report).toMatchObject({ kind: 'binder-scan-report', version: 1, at: '2026-11-22T10:00:00.000Z' });
    const [page] = report.photos;
    expect(page.firstPass).toEqual({ cards: [{ name: 'かがやくリザードン', number: '059' }] });
    expect(page.secondPass).toEqual([
      { cards: [1], raw: { cards: [{ index: 1, name: 'かがやくリザードン' }] } },
      { cards: [2], raw: null, error: 'rate-limit' },
    ]);
    expect(page.cards[0]).toMatchObject({ status: 'choose', bestLook: 'S12a-015', detected: { name: 'かがやくリザードン', hp: 160 } });
    expect(page.cards[0].options[0]).toMatchObject({ cardId: 'S12a-015', hp: 160, likeness: 0.62 });
    // Ни фото, ни вырезок, ни ссылок на сканы
    expect(text).not.toMatch(/data:image|base64|https?:\/\//);
  });

  it('ответ модели не JSON — строкой, как пришёл', () => {
    const report = JSON.parse(scanReport([photo], [], { p1: { firstPass: 'oops', secondPass: [] } }));
    expect(report.photos[0].firstPass).toBe('oops');
  });
});

describe('проходы назвали карту по-разному', () => {
  const first = detected({ name: 'ゾロア', englishName: 'Zorua', number: null, total: null, hp: 70, type: 'Darkness', dexId: 570, box: [0.6, 0.1, 0.25, 0.25] });
  it('имя второго прохода главное, чтение первого — в alt (без рамки)', () => {
    const merged = mergeReread(first, { ...detected({ name: 'ソルロック', englishName: 'Solrock', number: null, total: null, hp: 70, type: 'Fighting', dexId: 338 }), box: null });
    expect(merged).toMatchObject({ name: 'ソルロック', box: first.box, alt: { name: 'ゾロア', type: 'Darkness', dexId: 570 } });
    expect(merged!.alt).not.toHaveProperty('box');
  });
  it('то же имя другой записью («かがやくりザードン») — не другое чтение', () => {
    const merged = mergeReread(detected({ box: [0.3, 0.1, 0.25, 0.25] }), { ...detected({ name: 'かがやくりザードン' }), box: null });
    expect(merged!.alt).toBeUndefined();
  });
});

describe('устойчивость (стенд на настоящем DeepSeek, 22 ноября 2026)', () => {
  it('варианты имени с другой каной: «ソロア» даёт «ゾロア», маленькая и обычная кана', () => {
    expect(kanaVariants('ソロア')).toContain('ゾロア');
    expect(kanaVariants('ナツクラー')).toContain('ナックラー');
    expect(kanaVariants('Pikachu')).toEqual([]);
    expect(kanaVariants('バババババババババ').length).toBeLessThanOrEqual(24);
  });

  it('находка по HP с отрывом от остальных проходит от 0.35; две по 0.38 без отрыва — нет', () => {
    const extras = [card('Z', { byStats: true }), card('A', { byStats: true }), card('B', { byStats: true })];
    expect(keptExtras(extras, { Z: 0.448, A: 0.228, B: 0.1 }).map((item) => item.cardId)).toEqual(['Z']);
    expect(keptExtras(extras, { Z: 0.38, A: 0.38, B: 0.1 })).toEqual([]);
    expect(keptExtras(extras, { Z: 0.6, A: 0.5, B: 0.1 }).map((item) => item.cardId)).toEqual(['Z', 'A']);
  });

  it('отрыв считается от всех вариантов: 0.56 против 0.49 с другим HP — не «похожа больше всего» и сама не выбирается', () => {
    const delta = card('PCG9-035', { hp: 40 });
    const other = card('PCG7-001', { hp: 50, statMismatch: true });
    const next = applyLikeness({ status: 'choose', options: [delta, other], manual: false }, { 'PCG9-035': 0.56, 'PCG7-001': 0.493 });
    expect(next.bestLook).toBeNull();
    expect(next.auto).toBeNull();
  });
});

describe('печать из каталога TCGplayer', () => {
  const tp = (extra: Partial<Candidate>): Candidate =>
    card('tp:612915', { name: 'Flygon', englishName: 'Flygon', localId: '011', printedTotal: 19, setName: 'Flygon Constructed Starter Deck', setId: 'Flygon Constructed Starter Deck', setCode: null, source: 'tcgplayer', hp: 100, ...extra });
  const item = (pick: Candidate) => ({
    detected: detected({ name: 'フライゴン', englishName: 'Flygon', number: '011', total: '018', hp: 100 }),
    pick,
    details: {},
    thumb: 'data:image/webp;base64,AAAA',
  });

  it('стартовая колода: как напечатана, но номер и число карт из TCGplayer («011/019»), английское имя — оттуда же', () => {
    const { card: added } = toNewCard(item(tp({})));
    expect(added.printed).toMatchObject({ name: 'フライゴン', englishName: 'Flygon', number: '011', total: '019', setCode: null });
    expect(added.docId).toMatch(/^x-ja-/);
  });

  it('промо: код промо вместо числа карт («033/ADV-P») и как код сета', () => {
    const { card: added } = toNewCard(item(tp({ cardId: 'tp:613602', localId: '033', printedTotal: null, setCode: 'ADV-P', setId: 'ADV-P', hp: 120 })));
    expect(added.printed).toMatchObject({ number: '033', total: 'ADV-P', setCode: 'ADV-P' });
  });

  it('по записанному src/lib/card-art.ts находит обложку в TCGplayer (источник берётся за такую карту)', () => {
    for (const pick of [tp({}), tp({ cardId: 'tp:613602', localId: '033', printedTotal: null, setCode: 'ADV-P', setId: 'ADV-P' })]) {
      const printed = toNewCard(item(pick)).card.printed!;
      const art = viewArt({ lang: 'ja', catalog: null, cardId: null, setId: 'x', localId: printed.number, name: printed.name, englishName: printed.englishName, printed, printedTotal: null, setName: 'x', approximate: false, limitless: null } as never);
      const source = ART_SOURCES.find((item) => item.id === 'tcgplayer')!;
      expect(art && source.covers(art), JSON.stringify(art)).toBe(true);
    }
  });
});

describe('почти одинаковое сходство с фото', () => {
  it('при разнице меньше 0.05 выше вариант, у которого совпал прочитанный номер (033 против 032/ADV-P)', () => {
    const plain = card('tp:613601', { localId: '032', score: 0.45 });
    const holo = card('tp:613602', { localId: '033', score: 0.65 });
    expect(breakLookTies([plain, holo], { 'tp:613601': 0.807, 'tp:613602': 0.769 }).map((item) => item.cardId)).toEqual(['tp:613602', 'tp:613601']);
    // Явная разница в сходстве важнее оценки
    expect(breakLookTies([plain, holo], { 'tp:613601': 0.9, 'tp:613602': 0.7 }).map((item) => item.cardId)).toEqual(['tp:613601', 'tp:613602']);
  });
});
