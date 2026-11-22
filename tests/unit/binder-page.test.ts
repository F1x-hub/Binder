import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Кэш IndexedDB в тестах не нужен: каждый запрос идёт в подменённый fetch
vi.mock('@/lib/kv-cache', () => ({
  cached: (_key: string, _ttl: number, load: () => Promise<unknown>) => load(),
  cacheGet: async () => null,
  cachePut: async () => undefined,
}));

import { findCandidates } from '@/lib/catalog';
import { NO_NUMBER, customCard } from '@/lib/collection';
import { mergeReread, parseRecognition, parseRereading } from '@/lib/deepseek';
import { rarityLabel } from '@/lib/format';
import { decide, namesMatch, searchName, type DetectedCard } from '@/lib/matching';
import { readRect } from '@/lib/photo';
import { printedOf } from '@/scan/useScan';

/**
 * Страницы биндера владельца (22 ноября 2026), по 8–9 карт на фото. Ответы модели восстановлены
 * по снимкам сканера: ключ DeepSeek есть только в расширении, сырой ответ не записать.
 *
 * Trapinch: из 9 карт сканер показал 3 (Trapinch 115/132, Vibrava sv7a 071/064, Flygon M2 088/080),
 * шесть японских карт эпохи ex 2004–2006 пропали без рамки — у них мелкий номер, модель его не
 * прочитала, а разбор выбрасывал карту без номера.
 */
const TRAPINCH_PAGE = {
  cards: [
    { name: 'Trapinch LV.9', englishName: 'Trapinch', number: '115', total: '132', setCode: null, language: 'en', box: [40, 10, 320, 300], confidence: 0.6 },
    { name: 'ビブラーバ', englishName: 'Vibrava', number: null, total: null, setCode: null, language: 'ja', box: [345, 10, 620, 300], confidence: 0.7 },
    { name: 'フライゴン', englishName: 'Flygon', number: '', total: '019', setCode: null, language: 'ja', box: [640, 10, 920, 300], confidence: 0.7 },
    { name: 'ナックラー', englishName: 'Trapinch', number: '?', setCode: null, language: 'ja', box: [40, 335, 305, 640], confidence: 0.6 },
    { name: 'ビブラーバ', englishName: 'Vibrava', number: null, setCode: null, language: 'ja', box: [345, 335, 625, 640], confidence: 0.6 },
    { name: 'フライゴン', englishName: 'Flygon', number: null, setCode: null, language: 'ja', box: [655, 335, 925, 640], confidence: 0.6 },
    { name: 'ナックラー', englishName: 'Trapinch', number: null, setCode: null, language: 'ja', box: [40, 670, 305, 990], confidence: 0.6 },
    { name: 'ビブラーバ', englishName: 'Vibrava', number: '071', total: '064', setCode: 'sv7a', language: 'ja', box: [355, 670, 625, 990], confidence: 0.6 },
    { name: 'フライゴン', englishName: 'Flygon', number: '088', total: '080', setCode: 'M2', language: 'ja', box: [660, 670, 935, 990], confidence: 0.6 },
  ],
};

describe('страница биндера: карта без номера не пропадает', () => {
  it('все 9 карт страницы Trapinch остаются, у шести номер не прочитан', () => {
    const cards = parseRecognition(JSON.stringify(TRAPINCH_PAGE));
    expect(cards).toHaveLength(9);
    expect(cards.filter((card) => card.number === null)).toHaveLength(6);
  });

  it('без номера: число после дроби не берётся, уверенность не выше 0.4 — сама карта не узнаётся', () => {
    const cards = parseRecognition(JSON.stringify(TRAPINCH_PAGE));
    const flygon = cards[2]!;
    expect(flygon).toMatchObject({ name: 'フライゴン', number: null, total: null, language: 'ja' });
    expect(flygon.confidence).toBeLessThanOrEqual(0.4);
    // «?» и пустая строка — тоже «не прочитан»
    expect(cards[3]!.number).toBeNull();
  });

  it('карта без имени по-прежнему не нужна, английское имя заменяет пустое напечатанное', () => {
    const cards = parseRecognition(JSON.stringify({ cards: [{ number: '5' }, { name: '', englishName: 'Mew', number: '151' }] }));
    expect(cards.map((card) => card.name)).toEqual(['Mew']);
  });

  it('в альбом без номера: «?» вместо номера, ID из напечатанного имени, повторный скан — та же запись', () => {
    const [card] = parseRecognition(JSON.stringify({ cards: [TRAPINCH_PAGE.cards[3]] }));
    const printed = printedOf(card!);
    expect(printed.number).toBe(NO_NUMBER);
    const first = customCard('ja', printed);
    const again = customCard('ja', { ...printed, englishName: 'Trapinch δ' });
    expect(first.docId).toMatch(/^x-ja-[a-z0-9]+-nonum$/);
    expect(again.docId).toBe(first.docId);
    expect(customCard('ja', { ...printed, number: '50' }).docId).not.toBe(first.docId);
    expect(customCard('ja', { ...printed, name: 'ビブラーバ' }).docId).not.toBe(first.docId);
  });
});

describe('второй проход: каждая карта по своей вырезке', () => {
  /**
   * Walking Wake: на общем фото かがやくリザードン прочитана как «カイリューex · SV2a 192/165»,
   * ゾロア — как «ソルガ… SM1». На вырезке 1000 px имя и номер читаются.
   */
  const first = parseRecognition(
    JSON.stringify({
      cards: [
        { name: 'カイリューex', englishName: 'Dragonite ex', number: '192', total: '165', setCode: 'SV2a', language: 'ja', box: [430, 180, 600, 360], confidence: 0.55 },
        { name: 'ソルガレオ', englishName: 'Solgaleo', number: '60', total: '63', setCode: 'SM1', language: 'ja', box: [630, 190, 830, 365], confidence: 0.5 },
        { name: 'Pokémon', number: null, language: 'other', box: [430, 690, 620, 990], confidence: 0.3 },
      ],
    }),
  );

  it('ответ по подписям «Card N»: имя, номер и код сета из вырезки, рамка — из первого прохода, рубашка выбрасывается', () => {
    const second = parseRereading(
      JSON.stringify({
        cards: [
          { index: 2, isCard: true, name: 'ゾロア', englishName: 'Zorua', number: '070', total: '066', setCode: 'SV4a', language: 'ja', confidence: 0.85 },
          { index: 1, isCard: true, name: 'かがやくリザードン', englishName: 'Radiant Charizard', number: '011', total: '071', setCode: 'S10b', language: 'ja', holo: true, confidence: 0.8 },
          { index: 3, isCard: false },
        ],
      }),
      3,
    );
    const merged = first.map((card, index) => mergeReread(card, second[index]!));
    expect(merged[0]).toMatchObject({ name: 'かがやくリザードン', number: '011', total: '071', setCode: 'S10b', holo: true, box: first[0]!.box });
    expect(merged[1]).toMatchObject({ name: 'ゾロア', number: '070', setCode: 'SV4a', box: first[1]!.box });
    expect(merged[2]).toBeNull();
  });

  it('второй проход не дал ответа или не прочитал имя — остаётся первый', () => {
    const second = parseRereading(JSON.stringify({ cards: [{ index: 1, name: null }] }), 3);
    expect(second).toEqual([null, null, null]);
    expect(mergeReread(first[0]!, null)).toBe(first[0]);
    expect(parseRereading('not json', 2)).toEqual([null, null]);
  });

  it('без index — по порядку, только если ответов столько же, сколько вырезок; повтор index не перезаписывает', () => {
    const plain = (count: number) => ({ cards: Array.from({ length: count }, (_, index) => ({ name: `Card ${index}`, number: String(index + 1) })) });
    expect(parseRereading(JSON.stringify(plain(2)), 2).map((card) => (card && card !== 'back' ? card.name : null))).toEqual(['Card 0', 'Card 1']);
    expect(parseRereading(JSON.stringify(plain(1)), 2)).toEqual([null, null]);
    const twice = parseRereading(JSON.stringify({ cards: [{ index: 1, name: 'A', number: '1' }, { index: 1, name: 'B', number: '2' }] }), 1);
    expect(twice[0]).toMatchObject({ name: 'A' });
  });

  it('номер видел только первый проход: номер оттуда, уверенность не выше 0.5', () => {
    const [reread] = parseRereading(JSON.stringify({ cards: [{ index: 1, name: 'カイリューex', number: null, confidence: 0.9 }] }), 1);
    const merged = mergeReread(first[0]!, reread!);
    expect(merged).toMatchObject({ number: '192', total: '165' });
    expect(merged!.confidence).toBeLessThanOrEqual(0.5);
  });

  it('вырезка с запасом 8 % вокруг рамки, в пикселях исходного фото; крошечная рамка не годится', () => {
    expect(readRect(1000, 2000, [0.1, 0.1, 0.25, 0.25])).toEqual({ x: 80, y: 160, width: 290, height: 580 });
    expect(readRect(1000, 1000, [0, 0, 1, 1])).toEqual({ x: 0, y: 0, width: 1000, height: 1000 });
    expect(readRect(200, 200, [0.1, 0.1, 0.1, 0.1])).toBeNull();
  });
});

// ---- Поиск в подменённом TCGdex ----

const CARD = (id: string, name: string) => ({ id, localId: id.slice(id.lastIndexOf('-') + 1), name, image: `https://assets.tcgdex.net/en/x/${id}` });

const TRAPINCH = [
  CARD('dp3-115', 'Trapinch'),
  CARD('ex7-71', 'Trapinch'),
  CARD('sv06-091', 'Trapinch'),
  CARD('swsh9-095', 'Trapinch'),
];

const SETS = {
  ex7: { id: 'ex7', name: 'Team Rocket Returns', cardCount: { official: 109, total: 111 }, releaseDate: '2004-11-01' },
  dp3: { id: 'dp3', name: 'Secret Wonders', cardCount: { official: 132, total: 132 }, releaseDate: '2007-11-01' },
  swsh9: { id: 'swsh9', name: 'Brilliant Stars', cardCount: { official: 172, total: 186 }, releaseDate: '2022-02-25', abbreviation: { official: 'BRS' } },
  sv06: { id: 'sv06', name: 'Twilight Masquerade', cardCount: { official: 167, total: 226 }, releaseDate: '2024-05-24', abbreviation: { official: 'TWM' } },
} as const;

beforeEach(() => {
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const url = new URL(String(input));
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    const path = url.pathname.replace('/v2/en', '');
    if (path === '/sets') return json(Object.values(SETS));
    const set = /^\/sets\/(.+)$/.exec(path);
    if (set) {
      const detail = SETS[decodeURIComponent(set[1]!) as keyof typeof SETS];
      if (!detail) return new Response('{}', { status: 404 });
      return json({ ...detail, cards: TRAPINCH.filter((card) => card.id.startsWith(`${detail.id}-`)) });
    }
    if (path === '/cards') {
      // Как настоящий TCGdex к ноябрю 2026: фильтр номера не работает, имя ищется вхождением
      if (url.searchParams.has('localId')) return json([]);
      const name = (url.searchParams.get('name') ?? '').toLowerCase();
      return json(TRAPINCH.filter((card) => card.name.toLowerCase().includes(name)));
    }
    return new Response('{}', { status: 404 });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const read = (card: Partial<DetectedCard>): DetectedCard => ({
  name: 'Trapinch',
  englishName: 'Trapinch',
  number: '115',
  total: '132',
  setCode: null,
  holo: false,
  language: 'en',
  box: null,
  confidence: 0.9,
  ...card,
});

describe('Trapinch LV.9: уровень у имени', () => {
  it('«Trapinch LV.9» ищется как «Trapinch» и совпадает с ним целиком', () => {
    expect(searchName('Trapinch LV.9')).toBe('Trapinch');
    expect(searchName('Garchomp LV.X')).toBe('Garchomp');
    expect(namesMatch('Trapinch LV.9', 'Trapinch')).toBe(1);
  });

  it('прочитанный с вырезки Trapinch LV.9 115/132 узнаётся сам: Secret Wonders 115', async () => {
    const decision = decide(await findCandidates(read({ name: 'Trapinch LV.9' })), 0.9);
    expect(decision).toMatchObject({ status: 'ready', pick: { cardId: 'dp3-115' } });
  });
});

describe('номер не прочитан: варианты по имени', () => {
  it('другие печати карты с тем же именем, все на выбор, свежие сеты первыми', async () => {
    const candidates = await findCandidates(read({ number: null, total: null, confidence: 0.4 }));
    expect(candidates.map((card) => card.cardId)).toEqual(['sv06-091', 'swsh9-095', 'dp3-115', 'ex7-71']);
    expect(candidates.every((card) => card.weak)).toBe(true);
    // Даже уверенная модель без номера не даёт «Распознано»
    expect(decide(candidates, 1).status).toBe('choose');
  });
});

describe('редкость', () => {
  it('«None» из TCGdex не показывается', () => {
    expect(rarityLabel('None')).toBeNull();
    expect(rarityLabel('none')).toBeNull();
    expect(rarityLabel('illustration rare')).toBe('Illustration Rare');
  });
});
