import { describe, expect, it } from 'vitest';
import { findByStats, findCandidates } from '@/lib/catalog';
import { decide, type Candidate, type DetectedCard } from '@/lib/matching';
import { candidatesOf } from '@/scan/useScan';
import { nameMisread } from '@/scan/useScan';

/**
 * «Золотой» набор: две страницы биндера владельца (22 ноября 2026, `.output/scan-photos/page-*.jpg`),
 * все 17 карт, на настоящем TCGdex: npm run test:live. Любая правка сопоставления сначала проходит его.
 *
 * Чтения восстановлены по снимкам настоящих сканов (сырых ответов модели ещё нет; кнопка
 * «Скопировать отчёт скана» в сканере вкладки даст их). Где модель уже ошибалась, взято её
 * ошибочное чтение: かがやくリザードン «059/062», Bulbasaur «151», ゾロア как «ソルロック»,
 * Walking Wake «SV5a 203/162». Сходство с фото здесь не проверяется: только поиск, сверка
 * с HP и решение без него.
 */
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

const describeList = (list: Candidate[]) => list.map((card) => `${card.cardId} ${card.name} HP${card.hp ?? '?'}${card.statMismatch ? '✗' : ''} ${card.score}`).join('; ');

async function expectReady(card: DetectedCard, cardId: string) {
  const list = await findCandidates(card);
  expect(decide(list, card.confidence), describeList(list)).toMatchObject({ status: 'ready', pick: { cardId } });
}

/** Нужная печать — первой среди вариантов и не разошлась по HP: дальше её поднимет сходство с фото. */
async function expectFirst(card: DetectedCard, cardId: string) {
  const list = await findCandidates(card);
  expect(list[0]?.cardId, describeList(list)).toBe(cardId);
  expect(list[0]?.statMismatch, describeList(list)).toBeFalsy();
  expect(nameMisread(card, list), describeList(list)).toBe(false);
}

/** Печать в списке, не разошлась по HP, и путь «имя прочитано неверно» не включается. */
async function expectAmong(card: DetectedCard, cardId: string) {
  const list = await findCandidates(card);
  const found = list.find((item) => item.cardId === cardId);
  expect(found, describeList(list)).toBeDefined();
  expect(found!.statMismatch, describeList(list)).toBeFalsy();
  expect(nameMisread(card, list), describeList(list)).toBe(false);
}

/** Карты нет в базе: ни одной печати с этим HP, сама не выбирается — «добавить как напечатана». */
async function expectAbsent(card: DetectedCard) {
  const list = await findCandidates(card);
  expect(list.some((item) => item.hp === card.hp), describeList(list)).toBe(false);
  expect(decide(list, card.confidence).status, describeList(list)).not.toBe('ready');
}

const TIMEOUT = 60_000;

describe('страница Walking Wake (8 карт)', () => {
  it('1. Walking Wake ex TEF 215/162 — узнана', () =>
    expectReady(read({ name: 'Walking Wake ex', englishName: 'Walking Wake ex', number: '215', total: '162', language: 'en', hp: 220, type: 'Water', dexId: 1009 }), 'sv05-215'), TIMEOUT);

  it('1. Walking Wake ex, прочитанная как «SV5a 203/162»: TEF 215 среди вариантов, по HP сходится', () =>
    expectAmong(read({ name: 'Walking Wake ex', englishName: 'Walking Wake ex', number: '203', total: '162', setCode: 'SV5a', language: 'en', hp: 220, type: 'Water', dexId: 1009, confidence: 0.55 }), 'sv05-215'), TIMEOUT);

  it('2. かがやくリザードン «059/062 · HP 160»: печать かがやくリザードン первой, не «имя прочитано неверно»', async () => {
    const card = read({ name: 'かがやくリザードン', englishName: 'Radiant Charizard', number: '059', total: '062', hp: 160, type: 'Fire', dexId: 6, holo: true, confidence: 0.6 });
    const list = await findCandidates(card);
    expect(list[0]?.name, describeList(list)).toBe('かがやくリザードン');
    expect(list[0]?.statMismatch, describeList(list)).toBeFalsy();
    expect(nameMisread(card, list)).toBe(false);
  }, TIMEOUT);

  it('2. かがやくリザードン без типа — то же', async () => {
    const card = read({ name: 'かがやくリザードン', englishName: 'Radiant Charizard', number: '059', total: '062', hp: 160, dexId: 6, confidence: 0.6 });
    const list = await findCandidates(card);
    expect(list[0]?.name, describeList(list)).toBe('かがやくリザードン');
  }, TIMEOUT);

  it('3. ゾロア SV6a 072/064 — узнана SV6a-072', () =>
    expectReady(read({ name: 'ゾロア', englishName: 'Zorua', number: '072', total: '064', setCode: 'SV6a', hp: 70, type: 'Darkness', dexId: 570, illustrator: 'REND' }), 'SV6a-072'), TIMEOUT);

  it('3. ゾロア, прочитанная как «ソルロック» (HP 70, тьма): имя прочитано неверно, поиск по HP и типу находит SV6a-072', async () => {
    const card = read({ name: 'ソルロック', englishName: 'Solrock', hp: 70, type: 'Darkness', dexId: 338, confidence: 0.4 });
    const list = await findCandidates(card);
    expect(nameMisread(card, list), describeList(list)).toBe(true);
    expect((await findByStats(card)).map((item) => item.cardId)).toContain('SV6a-072');
  }, TIMEOUT);

  for (const [name, number, dexId, type, cardId] of [
    ['Bulbasaur', '037', 1, 'Grass', 'mep-037'],
    ['Charmander', '038', 4, 'Fire', 'mep-038'],
    ['Squirtle', '039', 7, 'Water', 'mep-039'],
  ] as const) {
    it(`4–6. ${name} (промо 30th, MEP ${number}): ${cardId} найдена по номеру, HP 80 сходится`, async () => {
      const card = read({ name, englishName: name, number, language: 'en', hp: 80, type, dexId, confidence: 0.6 });
      const list = await findCandidates(card);
      const found = list.find((item) => item.cardId === cardId);
      expect(found, describeList(list)).toBeDefined();
      expect(found!.statMismatch, describeList(list)).toBeFalsy();
      expect(found!.weak, describeList(list)).toBeFalsy();
      expect(nameMisread(card, list)).toBe(false);
    }, TIMEOUT);
  }

  it('4. Bulbasaur, прочитанная как «151 · HP 80»: печати Bulbasaur с HP 80 первыми, mep-037 среди них, карт других имён нет', async () => {
    const card = read({ name: 'Bulbasaur', englishName: 'Bulbasaur', number: '151', language: 'en', hp: 80, type: 'Grass', dexId: 1, confidence: 0.6 });
    const list = await findCandidates(card);
    expect(list.every((item) => item.name === 'Bulbasaur'), describeList(list)).toBe(true);
    expect(list.slice(0, 3).map((item) => item.cardId), describeList(list)).toContain('mep-037');
    expect(nameMisread(card, list)).toBe(false);
  }, TIMEOUT);

  it('7. Sawsbuck TEF 166/162 — узнана', () =>
    expectReady(read({ name: 'Sawsbuck', englishName: 'Sawsbuck', number: '166', total: '162', language: 'en', hp: 130, type: 'Grass', dexId: 586 }), 'sv05-166'), TIMEOUT);

  // Карта владельца — M2a 199/193 (AR, コダック в воде, しめりけ / ぶつかる 20): сверено со сканом Limitless
  it('8. コダック M2a 199/193 — узнана', () =>
    expectReady(read({ name: 'コダック', englishName: 'Psyduck', number: '199', total: '193', setCode: 'M2a', hp: 70, type: 'Water', dexId: 54 }), 'M2a-199'), TIMEOUT);
});

describe('чтения из Chrome владельца (пересканирование 22 ноября 2026, снимки real3-*)', () => {
  // В Chrome здесь были Cherrim и Tepig: в кэше браузера лежали ответы поиска dexId=1&hp=80 из сборки,
  // где поиск шёл вхождением. Кэш поиска по полям теперь под новым ключом («query-eq»)
  it('Bulbasaur «001/165 · HP 80»: только печати Bulbasaur, mep-037 среди первых трёх', async () => {
    const card = read({ name: 'Bulbasaur', englishName: 'Bulbasaur', number: '001', total: '165', setCode: 'MEW', language: 'en', hp: 80, type: 'Grass', dexId: 1, confidence: 0.6 });
    const list = await findCandidates(card);
    expect(list.slice(0, 3).map((item) => item.cardId), describeList(list)).toContain('mep-037');
    expect(list.filter((item) => !item.statMismatch).every((item) => item.name === 'Bulbasaur'), describeList(list)).toBe(true);
  }, TIMEOUT);

  it('Charmander «004/165 · HP 80»: mep-038 среди первых трёх', async () => {
    const card = read({ name: 'Charmander', englishName: 'Charmander', number: '004', total: '165', setCode: 'MEW', language: 'en', hp: 80, type: 'Fire', dexId: 4, confidence: 0.6 });
    const list = await findCandidates(card);
    expect(list.slice(0, 3).map((item) => item.cardId), describeList(list)).toContain('mep-038');
  }, TIMEOUT);

  it('ゾロア, прочитанная как «ソロア» (потерян знак озвончения): имя правится по кане, SV6a-072 среди вариантов', async () => {
    const card = read({ name: 'ソロア', englishName: 'Zorua', hp: 70, type: 'Darkness', confidence: 0.4 });
    const list = await findCandidates(card);
    expect(list.map((item) => item.cardId), describeList(list)).toContain('SV6a-072');
  }, TIMEOUT);
});

describe('расхождения «стенд прошёл, Chrome — нет» (каждое — сюда)', () => {
  // Chrome владельца, снимок real5-vibrava: прочитано «ビブラーバ δ-デルタ種 · HP 70», номер не прочитан.
  // На стенде модель писала имя без «δ-デルタ種», и TCGplayer находился; с δ в имени (и в английском —
  // «Vibrava δ Delta Species» или без английского) печать колоды 010/024 пропадала, первой вставала
  // чужая PCG9-036 (サイコウイング / クイックアタック) с «Похоже больше всего»
  for (const englishName of [null, 'Vibrava δ Delta Species', 'Vibrava (Delta Species)']) {
    it(`ビブラーバ δ-デルタ種 HP 70, английское ${JSON.stringify(englishName)}: печать колоды 010/024 среди вариантов`, async () => {
      const card = read({ name: 'ビブラーバ δ-デルタ種', englishName, hp: 70, type: 'Psychic', dexId: 329, confidence: 0.4 });
      const list = await candidatesOf(card);
      expect(list.map((item) => item.cardId), describeList(list)).toContain('tp:611292');
    }, TIMEOUT);
  }

  it('с прочитанными атаками かみつく / ソニックノイズ: 010/024 первой, PCG9-036 (Quick Attack у TCGplayer) — другая карта', async () => {
    const card = read({
      name: 'ビブラーバ δ-デルタ種',
      englishName: null,
      hp: 70,
      type: 'Psychic',
      dexId: 329,
      confidence: 0.4,
      attacks: [
        { name: 'かみつく', englishName: 'Bite' },
        { name: 'ソニックノイズ', englishName: 'Sonic Noise' },
      ],
    });
    const list = await candidatesOf(card);
    expect(list[0]?.cardId, describeList(list)).toBe('tp:611292');
    expect(list.find((item) => item.cardId === 'PCG9-036')?.attackMismatch, describeList(list)).toBe(true);
  }, TIMEOUT);
});

describe('страница Trapinch (9 карт)', () => {
  it('1. Trapinch LV.9 115/132 — Secret Wonders 115', () =>
    expectReady(read({ name: 'Trapinch LV.9', englishName: 'Trapinch', number: '115', total: '132', language: 'en', hp: 50, type: 'Fighting', dexId: 328 }), 'dp3-115'), TIMEOUT);

  it('2. старая ビブラーバ 065/086 (HP 80) — まぼろしの森 065 первой', () =>
    expectFirst(read({ name: 'ビブラーバ', englishName: 'Vibrava', number: '065', total: '086', hp: 80, type: 'Colorless', dexId: 329, confidence: 0.6 }), 'PCG5-065'), TIMEOUT);

  it('2. та же ビブラーバ без номера — まぼろしの森 065 первой', () =>
    expectFirst(read({ name: 'ビブラーバ', englishName: 'Vibrava', hp: 80, type: 'Colorless', dexId: 329, confidence: 0.4 }), 'PCG5-065'), TIMEOUT);

  // Четыре карты, которых нет в TCGdex, — из японского каталога TCGplayer (сверено с обложками TCGplayer и Bulbapedia)
  it('3. フライゴン HP 100 «011/019» — Flygon Constructed Starter Deck 011/019 (TCGplayer 612915) первой', () =>
    expectFirst(read({ name: 'フライゴン', englishName: 'Flygon', number: '011', total: '019', hp: 100, type: 'Colorless', dexId: 330, holo: true, confidence: 0.6 }), 'tp:612915'), TIMEOUT);

  it('4. ナックラー δ (かじる / あなをほる) без номера — колода «Imprison! Gardevoir ex» 009/024 первой, со сканом магазина', async () => {
    const list = await findCandidates(read({ name: 'ナックラー', englishName: 'Trapinch', hp: 40, type: 'Psychic', dexId: 328, confidence: 0.4 }));
    expect(list[0]?.cardId, describeList(list)).toBe('tp:611291');
    expect(list[0]?.image, describeList(list)).toBeTruthy();
  }, TIMEOUT);

  it('4. та же ナックラー δ, тип прочитан «боевой» — 009/024 всё равно среди вариантов', () =>
    expectAmong(read({ name: 'ナックラー', englishName: 'Trapinch', hp: 40, type: 'Fighting', dexId: 328, confidence: 0.4 }), 'tp:611291'), TIMEOUT);

  it('7. ナックラー δ (クイックバインド) без номера — PCG9-035 среди вариантов (в базе «トラピンチ（デルタ種）»)', () =>
    expectAmong(read({ name: 'ナックラー', englishName: 'Trapinch', hp: 40, type: 'Psychic', dexId: 328, confidence: 0.4 }), 'PCG9-035'), TIMEOUT);

  it('5. ビブラーバ δ (かみつく / ソニックノイズ) без номера — колода «Imprison! Gardevoir ex» 010/024 среди первых, со сканом магазина', async () => {
    const list = await findCandidates(read({ name: 'ビブラーバ', englishName: 'Vibrava', hp: 70, type: 'Psychic', dexId: 329, confidence: 0.4 }));
    const found = list.find((item) => item.cardId === 'tp:611292');
    expect(list.indexOf(found!), describeList(list)).toBeLessThan(3);
    expect(found?.image, describeList(list)).toBeTruthy();
  }, TIMEOUT);

  it('6. フライゴン HP 120 «033/086» (голо промо) — 033/ADV-P (TCGplayer 613602) среди вариантов', () =>
    expectAmong(read({ name: 'フライゴン', englishName: 'Flygon', number: '033', total: '086', hp: 120, type: 'Colorless', dexId: 330, holo: true, confidence: 0.6 }), 'tp:613602'), TIMEOUT);

  it('8. ビブラーバ sv7a 071/064 — узнана', () =>
    expectReady(read({ name: 'ビブラーバ', englishName: 'Vibrava', number: '071', total: '064', setCode: 'sv7a', hp: 90, type: 'Fighting', dexId: 329 }), 'SV7a-071'), TIMEOUT);

  it('9. フライゴン M2 088/080 — узнана', () =>
    expectReady(read({ name: 'フライゴン', englishName: 'Flygon', number: '088', total: '080', setCode: 'M2', hp: 150, type: 'Fighting', dexId: 330 }), 'M2-088'), TIMEOUT);
});
