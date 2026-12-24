import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Кэш IndexedDB в тестах не нужен: каждый запрос идёт в подменённый fetch
vi.mock('@/lib/kv-cache', () => ({
  cached: (_key: string, _ttl: number, load: () => Promise<unknown>) => load(),
  cacheGet: async () => null,
  cachePut: async () => undefined,
}));

import { findByStats, findCandidates } from '@/lib/catalog';
import { mergeReread, parseRecognition, parseRereading } from '@/lib/deepseek';
import { decide, normalizeEnergyType, statsAgree, type Candidate, type DetectedCard } from '@/lib/matching';
import { applyLikeness, misreadNote, nameMisread, orderOptions } from '@/scan/identify';

/**
 * Настоящий скан страниц владельца 22 ноября 2026 (снимки real-*.webp). Ответы восстановлены
 * по снимкам: ゾロア (HP 70, тьма, SV6a-072) прочитана как «ソルロック» без номера, печати Solrock
 * (HP 110, боевой) на выбор; フライゴン эпохи ex (HP 100) — как «フライゴン 011/019», печати
 * M2 и SM6a (HP 150 и др.) на выбор. Теперь модель читает ещё HP, тип, номер в покедексе и художника.
 */
const BRIEF = (id: string, name: string, image = true) => ({
  id,
  localId: id.slice(id.lastIndexOf('-') + 1),
  name,
  ...(image ? { image: `https://assets.tcgdex.net/ja/x/${id}` } : {}),
});

type Card = ReturnType<typeof BRIEF> & { hp: number; types: string[]; dexId: number[]; illustrator: string };
const CARDS: Card[] = [
  { ...BRIEF('M1S-087', 'ソルロック'), hp: 110, types: ['Fighting'], dexId: [338], illustrator: 'Yuka Morii' },
  { ...BRIEF('SV1a-027', 'ソルロック'), hp: 110, types: ['Fighting'], dexId: [338], illustrator: 'Yuka Morii' },
  { ...BRIEF('SM11-031', 'ソルロック'), hp: 90, types: ['Psychic'], dexId: [338], illustrator: 'kodama' },
  { ...BRIEF('SV6a-072', 'ゾロア'), hp: 70, types: ['Darkness'], dexId: [570], illustrator: 'REND' },
  { ...BRIEF('SV6a-031', 'ゾロア'), hp: 70, types: ['Darkness'], dexId: [570], illustrator: 'Shibuzoh.' },
  { ...BRIEF('SV2a-023', 'アーボ'), hp: 70, types: ['Darkness'], dexId: [23], illustrator: 'Akira Komayama' },
  { ...BRIEF('M2-088', 'フライゴン'), hp: 150, types: ['Fighting'], dexId: [330], illustrator: 'Mitsuhiro Arita' },
  { ...BRIEF('M2-047', 'フライゴン'), hp: 150, types: ['Fighting'], dexId: [330], illustrator: 'Kouki Saitou' },
  { ...BRIEF('SM6a-030', 'フライゴン', false), hp: 130, types: ['Dragon'], dexId: [330], illustrator: 'Eri Yamaki' },
  { ...BRIEF('PCG5-066', 'Flygon Ex', false), hp: 150, types: ['Colorless'], dexId: [330], illustrator: 'Ryo Ueda' },
  { ...BRIEF('PCG5-065', 'ビブラバ', false), hp: 80, types: ['Colorless'], dexId: [329], illustrator: 'Atsuko Nishida' },
];

const SETS = ['PCG5', 'SM6a', 'SM11', 'SV1a', 'SV2a', 'SV6a', 'M1S', 'M2'].map((id) => ({ id, name: `Set ${id}`, cardCount: { official: 100, total: 100 } }));

let queries: string[] = [];

beforeEach(() => {
  queries = [];
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const url = new URL(String(input));
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    // Limitless: старых японских карт там нет — поиск пустой, карточки нет
    if (url.hostname === 'limitlesstcg.com') return url.pathname.startsWith('/api/') ? new Response('{}', { status: 404 }) : new Response('<html></html>', { status: 200 });
    const path = url.pathname.replace('/v2/ja', '');
    const brief = ({ id, localId, name, image }: Card) => ({ id, localId, name, ...(image ? { image } : {}) });
    if (path === '/sets') return json(SETS);
    const set = /^\/sets\/(.+)$/.exec(path);
    if (set) {
      const detail = SETS.find((item) => item.id === decodeURIComponent(set[1]!));
      return detail ? json({ ...detail, cards: CARDS.filter((card) => card.id.startsWith(`${detail.id}-`)).map(brief) }) : new Response('{}', { status: 404 });
    }
    const card = /^\/cards\/(.+)$/.exec(path);
    if (card) {
      const found = CARDS.find((item) => item.id === decodeURIComponent(card[1]!));
      return found ? json(found) : new Response('{}', { status: 404 });
    }
    if (path === '/cards') {
      queries.push(url.search);
      const p = url.searchParams;
      // Числа — только как «eq:…»: без приставки TCGdex ищет вхождение (dexId=1 находит и 151)
      for (const field of ['hp', 'dexId']) {
        if (p.has(field) && !p.get(field)!.startsWith('eq:')) throw new Error(`${field} без eq: ${url.search}`);
      }
      const num = (field: string) => Number(p.get(field)!.slice(3));
      return json(
        CARDS.filter(
          (item) =>
            (!p.has('name') || item.name.includes(p.get('name')!)) &&
            (!p.has('hp') || item.hp === num('hp')) &&
            (!p.has('types') || item.types.includes(p.get('types')!)) &&
            (!p.has('dexId') || item.dexId.includes(num('dexId'))) &&
            (!p.has('illustrator') || item.illustrator.toLowerCase().includes(p.get('illustrator')!.toLowerCase())),
        ).map(brief),
      );
    }
    return new Response('{}', { status: 404 });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const read = (card: Partial<DetectedCard>): DetectedCard => ({
  name: 'ソルロック',
  englishName: 'Solrock',
  number: null,
  total: null,
  setCode: null,
  holo: false,
  language: 'ja',
  box: null,
  confidence: 0.4,
  ...card,
});

describe('модель читает HP, тип, номер в покедексе и художника', () => {
  it('поля из ответа: «HP70» и 70 — 70, «Dark» — Darkness, незнакомое отбрасывается', () => {
    const [zorua, odd] = parseRecognition(
      JSON.stringify({
        cards: [
          { name: 'ソルロック', number: null, language: 'ja', hp: 'HP70', type: 'Dark', dexId: 338, illustrator: ' REND ' },
          { name: 'Pikachu', number: '1', hp: 5000, type: 'Sound', dexId: 0, illustrator: '' },
        ],
      }),
    );
    expect(zorua).toMatchObject({ hp: 70, type: 'Darkness', dexId: 338, illustrator: 'REND' });
    expect(odd).not.toHaveProperty('hp');
    expect(odd).not.toHaveProperty('type');
    expect(odd).not.toHaveProperty('dexId');
    expect(normalizeEnergyType('steel')).toBe('Metal');
    expect(normalizeEnergyType('Electric')).toBe('Lightning');
  });

  it('второй проход без HP — HP из первого', () => {
    const [first] = parseRecognition(JSON.stringify({ cards: [{ name: 'ゾロア', number: null, hp: 70, type: 'Darkness', box: [0, 0, 500, 500] }] }));
    const [second] = parseRereading(JSON.stringify({ cards: [{ index: 1, name: 'ゾロア', number: '072', total: '064' }] }), 1);
    expect(mergeReread(first!, second!)).toMatchObject({ number: '072', hp: 70, type: 'Darkness' });
  });

  it('statsAgree: другой HP или тип — другая карта; сравнить нечего — null', () => {
    expect(statsAgree({ hp: 70, type: 'Darkness' }, { hp: 110, types: ['Fighting'] })).toBe(false);
    expect(statsAgree({ hp: 70, type: 'Darkness' }, { hp: 70, types: ['Fighting'] })).toBe(false);
    expect(statsAgree({ hp: 70, type: 'Darkness' }, { hp: 70, types: ['Darkness'] })).toBe(true);
    expect(statsAgree({ hp: 70 }, { hp: null })).toBeNull();
    expect(statsAgree({}, { hp: 70, types: ['Darkness'] })).toBeNull();
  });
});

describe('ゾロア, прочитанная как «ソルロック» (HP 70, тьма)', () => {
  const zorua = read({ hp: 70, type: 'Darkness', dexId: 338, illustrator: 'REND' });

  it('все печати Solrock расходятся по HP и типу: имя прочитано неверно, сама карта не выбирается', async () => {
    const candidates = await findCandidates(zorua);
    expect(candidates.map((card) => card.cardId).sort()).toEqual(['M1S-087', 'SM11-031', 'SV1a-027']);
    expect(candidates.every((card) => card.statMismatch)).toBe(true);
    expect(nameMisread(zorua, candidates)).toBe(true);
    expect(decide(candidates, 1).status).toBe('choose');
    expect(misreadNote(zorua, candidates)).toBe(
      'На карте HP 70, тип «тьма», а у печатей «ソルロック» — HP 110, 90: такой печати в базе может не быть, или имя прочитано неверно. Найди карту поиском или добавь как напечатана.',
    );
  });

  it('поиск по HP, типу и художнику: REND — только SV6a-072; без художника — все карты HP 70 и тьма со сканом', async () => {
    expect((await findByStats(zorua)).map((card) => card.cardId)).toEqual(['SV6a-072']);
    expect(queries.some((query) => query.includes('illustrator=REND'))).toBe(true);
    const wide = await findByStats({ ...zorua, illustrator: 'Nobody' });
    expect(wide.map((card) => card.cardId).sort()).toEqual(['SV2a-023', 'SV6a-031', 'SV6a-072']);
    expect(wide.every((card) => card.byStats && card.weak && card.hp === 70)).toBe(true);
  });

  it('карта, похожая на фото, становится первой и выбирается сама; печати Solrock — в конце', async () => {
    const candidates = await findCandidates(zorua);
    const extras = await findByStats({ ...zorua, illustrator: null });
    const likeness = { 'SV6a-072': 0.74, 'SV6a-031': 0.3, 'SV2a-023': 0.12, 'M1S-087': 0.2, 'SV1a-027': 0.18, 'SM11-031': 0.1 };
    const next = applyLikeness({ status: 'choose', options: decide(candidates, zorua.confidence).status === 'choose' ? candidates : [], manual: false }, likeness, extras);
    expect(next.options[0]!.cardId).toBe('SV6a-072');
    // Непохожие карты поиска по HP в варианты не идут
    expect(next.options.map((card) => card.cardId)).not.toContain('SV6a-031');
    expect(next.options.slice(1).every((card) => card.statMismatch)).toBe(true);
    expect(next.auto?.cardId).toBe('SV6a-072');
    expect(misreadNote(zorua, next.options)).toContain('имя, похоже, прочитано неверно. Ниже — карты с HP 70 и типом «тьма», похожие на фото.');
  });

  it('печать с другим HP не бывает «похожей больше всего», даже если обложка похожа', () => {
    const mismatch = { cardId: 'M1S-087', statMismatch: true } as Candidate;
    const other = { cardId: 'X-1' } as Candidate;
    const next = applyLikeness({ status: 'choose', options: [mismatch, other], manual: false }, { 'M1S-087': 0.9, 'X-1': 0.2 });
    expect(next.bestLook).toBeNull();
    expect(next.auto).toBeNull();
    expect(next.options.map((card) => card.cardId)).toEqual(['X-1', 'M1S-087']);
  });

  it('ненайденная карта с похожей по HP переходит к выбору', () => {
    const extra = { cardId: 'SV6a-072', byStats: true } as Candidate;
    const next = applyLikeness({ status: 'not-found', options: [], manual: false }, { 'SV6a-072': 0.5 }, [extra]);
    expect(next.status).toBe('choose');
    expect(next.options).toEqual([extra]);
    expect(orderOptions([], [extra], { 'SV6a-072': 0.2 })).toEqual([]);
  });
});

describe('フライゴン 011/019 (HP 100) эпохи ex', () => {
  const flygon = read({ name: 'フライゴン', englishName: 'Flygon', number: '011', total: '019', hp: 100, type: 'Colorless', dexId: 330, holo: true, confidence: 0.6 });

  it('печати этого имени (и «Flygon Ex» по номеру в покедексе) расходятся по HP: сама не выбирается', async () => {
    const candidates = await findCandidates(flygon);
    expect(candidates.map((card) => card.cardId)).toContain('PCG5-066');
    expect(candidates.every((card) => card.statMismatch)).toBe(true);
    expect(decide(candidates, flygon.confidence).status).toBe('choose');
  });

  it('карт с HP 100 и бесцветным типом нет — пояснение «такой печати в базе может не быть»', async () => {
    const candidates = await findCandidates(flygon);
    expect(await findByStats(flygon)).toEqual([]);
    expect(misreadNote(flygon, candidates)).toBe(
      'На карте HP 100, тип «бесцветный», а у печатей «フライゴン» — HP 150, 130: такой печати в базе может не быть, или имя прочитано неверно. Найди карту поиском или добавь как напечатана.',
    );
  });
});

describe('старые карты под другим именем в базе', () => {
  it('ビブラーバ без номера, HP 80: по номеру в покедексе и HP первой идёт PCG5-065 «ビブラバ»', async () => {
    const candidates = await findCandidates(read({ name: 'ビブラーバ', englishName: 'Vibrava', hp: 80, type: 'Colorless', dexId: 329 }));
    expect(candidates[0]).toMatchObject({ cardId: 'PCG5-065', hp: 80 });
    expect(candidates[0]!.statMismatch).toBeFalsy();
  });

  it('карта со сходящимся HP — не «имя прочитано неверно»', async () => {
    const vibrava = read({ name: 'ビブラーバ', englishName: 'Vibrava', hp: 80, type: 'Colorless', dexId: 329 });
    const candidates = await findCandidates(vibrava);
    expect(nameMisread(vibrava, candidates)).toBe(false);
    expect(misreadNote(vibrava, candidates)).toBeNull();
  });
});
