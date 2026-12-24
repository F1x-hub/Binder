import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Additions } from '@/lib/atlas/additions';
import { SCAN_LIMITLESS, SCAN_TCGDEX, SCAN_TCGPLAYER, packAtlas, type AtlasCardInput, type AtlasData, type AtlasSetInput } from '@/lib/atlas/format';
import { catalogInput, emptySet } from '@/lib/atlas/input';
import type { Product } from '@/lib/atlas/product';
import type { TcgdexLanguage } from '@/lib/languages';
import type { LimitlessSetCard } from '@/lib/limitless-set';
import type { ProductGroup } from '@/lib/tcgcsv';

/** Суточная сверка списка карт с источниками. Источники поддельные, хранилище браузера — в памяти. */
const store = vi.hoisted(() => new Map<string, unknown>());
vi.mock('@/lib/kv-cache', () => ({
  cacheGet: async (key: string) => structuredClone(store.get(key)),
  cachePut: async (key: string, value: unknown) => void store.set(key, structuredClone(value)),
  cached: async (_key: string, _age: number, load: () => unknown) => load(),
}));
const tcgdex = vi.hoisted(() => ({ sets: vi.fn(), set: vi.fn(), setCards: vi.fn() }));
vi.mock('@/lib/tcgdex', async (original) => {
  const real = await original<typeof import('@/lib/tcgdex')>();
  return { ...real, tcgdexApi: { ...real.tcgdexApi, ...tcgdex } };
});
const limitless = vi.hoisted(() => ({ limitlessSets: vi.fn(), limitlessSet: vi.fn() }));
vi.mock('@/lib/limitless-set', async (original) => ({ ...(await original<typeof import('@/lib/limitless-set')>()), ...limitless }));
const shop = vi.hoisted(() => ({ productGroups: vi.fn(), groupProducts: vi.fn() }));
vi.mock('@/lib/tcgcsv', async (original) => ({ ...(await original<typeof import('@/lib/tcgcsv')>()), ...shop }));
const asia = vi.hoisted(() => ({ asiaSets: vi.fn() }));
vi.mock('@/lib/asia-tw', async (original) => ({ ...(await original<typeof import('@/lib/asia-tw')>()), ...asia }));
const korea = vi.hoisted(() => ({ sets: vi.fn(), full: vi.fn() }));
vi.mock('@/lib/ko-catalog', () => ({ koCatalog: korea }));
const china = vi.hoisted(() => ({ changedAt: vi.fn(), fresh: vi.fn() }));
vi.mock('@/lib/cn-catalog', () => ({ cnCatalog: china }));

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const START = Date.UTC(2026, 11, 23);

const card = (id: string, name: string, english: string | null, fields: Partial<AtlasCardInput> = {}) =>
  catalogInput({ id, localId: id.slice(id.lastIndexOf('-') + 1), name, hp: 60, category: 'Pokemon' }, { english, ...fields });
const list = (lang: TcgdexLanguage, sets: AtlasSetInput[]): AtlasData => packAtlas(lang, sets, '2026-12-01');
const LISTS: Partial<Record<TcgdexLanguage, AtlasData>> = {
  en: list('en', [
    emptySet({ id: 'sv08', name: 'Surging Sparks', total: '191', date: '2024-11-08', cards: [card('sv08-001', 'Exeggcute', 'Exeggcute')] }),
    emptySet({ id: 'svp', name: 'Promos', total: '-', date: '2023-01-01', cards: [card('svp-001', 'Sprigatito', 'Sprigatito'), card('svp-003', 'Quaxly', 'Quaxly')] }),
  ]),
  ja: list('ja', [
    emptySet({ id: 'SV2a', name: 'ポケモンカード151', limitless: 'SV2a', total: '165', date: '2023-06-16', cards: [card('SV2a-001', 'フシギダネ', 'Bulbasaur', { scans: SCAN_LIMITLESS })] }),
    // Колода, о которой раньше знал только Limitless
    emptySet({ id: 'MBG', name: 'スターターセットMEGA', limitless: 'MBG', total: '021', date: '2025-11-28', cards: [{ ...card('lt:MBG-1', 'ゴース', 'Gastly', { hp: null, scans: SCAN_LIMITLESS }), source: 'limitless', number: '001' }] }),
  ]),
  id: list('id', [emptySet({ id: 'SV1S', name: 'Lengkap', partial: false, cards: [card('SV1S-001', 'Pikachu', 'Pikachu')] })]),
  ko: list('ko', [emptySet({ id: 'SV1S', name: '스칼렛 ex', cards: [card('SV1S-001', '피카츄', 'Pikachu')] })]),
  'zh-cn': list('zh-cn', [emptySet({ id: 'CSV1C', name: '亘古开来', cards: [card('CSV1C-001', '皮卡丘', 'Pikachu')] })]),
};

const brief = (id: string, total: number, name = id) => ({ id, name, cardCount: { total, official: total } });
const row = (number: string, name: string, englishName: string | null): LimitlessSetCard => ({ set: 'M9', number, name, englishName, type: 'Darkness', stage: 'Basic', rarity: 'Common' });

/** Сеты и карты TCGdex: что ответит сервер. */
function tcgdexHas(sets: Record<string, Array<{ id: string; name: string; hp?: number; image?: string }>>, declared: Record<string, number> = {}): void {
  tcgdex.sets.mockResolvedValue(Object.entries(sets).map(([id, cards]) => brief(id, declared[id] ?? cards.length)));
  tcgdex.setCards.mockImplementation(async (ids: string[]) => new Map(ids.map((id) => [id, (sets[id] ?? []).map((item) => ({ ...item, localId: item.id.slice(item.id.lastIndexOf('-') + 1), category: 'Pokemon' }))])));
}

/** Как после открытия страницы: модули новые, сохранённое в браузере осталось. */
async function open() {
  vi.resetModules();
  const [load, refresh] = [await import('@/lib/atlas/load'), await import('@/lib/atlas/refresh')];
  load.setAtlasReader(async (lang) => LISTS[lang] ?? Promise.reject(new Error('нет списка')));
  const cards = async (lang: TcgdexLanguage, id: string) => {
    const atlas = (await load.openAtlas(lang))!;
    const set = atlas.set(id);
    return set ? atlas.cardsOf(set) : [];
  };
  return { ...load, ...refresh, cards };
}
const saved = (lang: TcgdexLanguage) => store.get(`atlas:added:${lang}`) as Additions;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: START });
  store.clear();
  for (const source of [tcgdex, limitless, shop, asia, korea, china]) for (const mock of Object.values(source)) mock.mockReset().mockResolvedValue([]);
  tcgdex.set.mockImplementation(async (id: string) => ({ ...brief(id, 80, `Имя ${id}`), releaseDate: '2027-01-15', serie: { id: 'me', name: 'Mega' }, abbreviation: { official: 'PFL' }, cards: [] }));
  tcgdexHas({});
  china.changedAt.mockResolvedValue(0);
});
afterEach(() => void vi.useRealTimers());

describe('TCGdex', () => {
  it('новый сет и новый номер промо встают в список и остаются в браузере', async () => {
    tcgdexHas({
      sv08: [{ id: 'sv08-001', name: 'Exeggcute' }],
      svp: [{ id: 'svp-001', name: 'Sprigatito' }, { id: 'svp-002', name: 'Fuecoco', hp: 80, image: 'https://…' }, { id: 'svp-003', name: 'Quaxly' }],
      me9: [{ id: 'me9-001', name: 'Mega Gengar ex', hp: 350 }],
      'P-A': [{ id: 'P-A-001', name: 'Цифровая' }],
    });
    const { cards, refreshAtlas, openAtlas } = await open();
    expect(await refreshAtlas('en')).toBe(true);
    expect((await cards('en', 'svp')).map(({ number, name }) => [number, name])).toEqual([['001', 'Sprigatito'], ['002', 'Fuecoco'], ['003', 'Quaxly']]);
    expect((await cards('en', 'svp'))[1]).toMatchObject({ hp: 80, scans: SCAN_TCGDEX, english: 'Fuecoco' });
    expect((await openAtlas('en'))!.set('me9')).toMatchObject({ name: 'Имя me9', date: '2027-01-15', total: '80', code: 'PFL', serie: 'me' });
    expect((await openAtlas('en'))!.set('P-A')).toBeNull();
    // Известные сеты, где карт не прибавилось, не читаются
    expect(tcgdex.setCards.mock.calls.flatMap(([ids]) => ids)).toEqual(['svp', 'me9']);

    const later = await open();
    expect(await later.cards('en', 'me9')).toHaveLength(1);
  });

  it('раз в сутки: пока список свежий, источники не спрашиваются', async () => {
    const { refreshAtlas } = await open();
    await Promise.all([refreshAtlas('en'), refreshAtlas('en')]);
    expect(tcgdex.sets).toHaveBeenCalledTimes(1);
    vi.setSystemTime(START + DAY - 1);
    await refreshAtlas('en');
    expect(tcgdex.sets).toHaveBeenCalledTimes(1);
    vi.setSystemTime(START + DAY);
    await refreshAtlas('en');
    expect(tcgdex.sets).toHaveBeenCalledTimes(2);
  });

  it('источник не ответил — следующая попытка через час', async () => {
    tcgdex.sets.mockRejectedValueOnce(new Error('нет связи'));
    const { refreshAtlas } = await open();
    expect(await refreshAtlas('en')).toBe(false);
    vi.setSystemTime(START + HOUR - 1);
    await refreshAtlas('en');
    expect(tcgdex.sets).toHaveBeenCalledTimes(1);
    vi.setSystemTime(START + HOUR);
    await refreshAtlas('en');
    expect(tcgdex.sets).toHaveBeenCalledTimes(2);
  });

  it('сет, заполненный не до конца, перечитывается через три дня, а не каждый день', async () => {
    tcgdexHas({ me9: [{ id: 'me9-001', name: 'Gastly' }] }, { me9: 90 });
    const { cards, refreshAtlas } = await open();
    await refreshAtlas('en');
    expect(await cards('en', 'me9')).toMatchObject([{ name: 'Gastly', hp: null }]);
    vi.setSystemTime(START + DAY);
    await refreshAtlas('en');
    expect(tcgdex.setCards).toHaveBeenCalledTimes(1);
    // Через три дня карт больше, а у прежней появился HP
    tcgdexHas({ me9: [{ id: 'me9-001', name: 'Gastly', hp: 60 }, { id: 'me9-002', name: 'Haunter', hp: 80 }] });
    vi.setSystemTime(START + 3 * DAY);
    await refreshAtlas('en');
    expect(await cards('en', 'me9')).toMatchObject([{ name: 'Gastly', hp: 60 }, { name: 'Haunter', hp: 80 }]);
    // Сет полон: больше его не трогаем
    vi.setSystemTime(START + 4 * DAY);
    await refreshAtlas('en');
    expect(tcgdex.setCards).toHaveBeenCalledTimes(2);
  });
});

describe('японские карты: TCGdex и Limitless', () => {
  it('новый сет Limitless — с английскими именами и сканами; карта под тем же номером одна', async () => {
    tcgdexHas({ M9: [{ id: 'M9-001', name: 'ゴース', hp: 60 }] });
    limitless.limitlessSets.mockResolvedValue([
      { code: 'SV2a', english: 'Pokémon Card 151', date: '2023-06-16', count: 1 },
      { code: 'M9', english: 'New Set', date: '2027-01-20', count: 2 },
    ]);
    limitless.limitlessSet.mockResolvedValue({ name: 'あたらしい', cards: [row('1', 'ゴース', 'Gastly'), row('2', 'ゴースト', 'Haunter')] });
    const { cards, refreshAtlas, openAtlas } = await open();
    expect(await refreshAtlas('ja')).toBe(true);
    expect(limitless.limitlessSet.mock.calls.map(([code]) => code)).toEqual(['M9']);
    expect(await cards('ja', 'M9')).toMatchObject([
      { id: 'M9-001', name: 'ゴース', english: 'Gastly', hp: 60, source: 'catalog', scans: SCAN_LIMITLESS },
      { id: 'lt:M9-2', name: 'ゴースト', english: 'Haunter', number: '002', source: 'limitless', scans: SCAN_LIMITLESS },
    ]);
    expect((await openAtlas('ja'))!.set('M9')!.limitless).toBe('M9');
  });

  it('TCGdex дошёл до колоды Limitless: у карты появляется HP, а сама она остаётся одной', async () => {
    tcgdexHas({ MBG: [{ id: 'MBG-001', name: 'ゴース', hp: 60 }] });
    const { cards, refreshAtlas } = await open();
    await refreshAtlas('ja');
    expect(await cards('ja', 'MBG')).toMatchObject([{ id: 'lt:MBG-1', name: 'ゴース', english: 'Gastly', hp: 60, source: 'limitless' }]);
  });

  it('машинное имя TCGdex уступает имени, как на карте', async () => {
    tcgdexHas({ M9: [{ id: 'M9-001', name: '蝶', hp: 60 }] });
    limitless.limitlessSets.mockResolvedValue([{ code: 'M9', english: 'New Set', date: null, count: 1 }]);
    limitless.limitlessSet.mockResolvedValue({ name: 'あたらしい', cards: [row('1', 'バタフリー', 'Butterfree')] });
    const { cards, refreshAtlas } = await open();
    await refreshAtlas('ja');
    expect(await cards('ja', 'M9')).toMatchObject([{ id: 'M9-001', name: 'バタフリー', english: 'Butterfree', hp: 60 }]);
  });

  it('Limitless не ответил: прочитанное у TCGdex остаётся, сверка повторится через час', async () => {
    tcgdexHas({ M9: [{ id: 'M9-001', name: 'ゴース', hp: 60 }] });
    limitless.limitlessSets.mockRejectedValueOnce(new Error('нет связи'));
    const { cards, refreshAtlas } = await open();
    expect(await refreshAtlas('ja')).toBe(true);
    expect(await cards('ja', 'M9')).toHaveLength(1);
    expect(saved('ja').checkedAt).toBe(START - DAY + HOUR);
    vi.setSystemTime(START + HOUR);
    await refreshAtlas('ja');
    expect(limitless.limitlessSets).toHaveBeenCalledTimes(2);
  });
});

describe('товары TCGplayer', () => {
  const product = (id: number, name: string, number: string | null, fields: Partial<Product> = {}): Product => ({
    id, name, number, total: '080', hp: 60, types: ['Darkness'], stage: 'Basic', rarity: 'Common', kind: 'Darkness', attacks: [], damages: '', retreat: 1, image: true, text: null, ...fields,
  });
  const group = (id: number, name: string, fields: Partial<ProductGroup> = {}): ProductGroup => ({ id, name, code: '', published: '2027-01-20', changed: START, ...fields });
  const tcgdexCards = (set: string, names: string[]) => names.map((name, at) => ({ id: `${set}-00${at + 1}`, name, hp: 60 }));

  it('новый сет находится по коду в начале имени, карта — по номеру, HP и имени; обычная печать раньше узора', async () => {
    tcgdexHas({ me9: tcgdexCards('me9', ['Gastly', 'Haunter', 'Zubat', 'Golbat']) });
    shop.productGroups.mockResolvedValue([group(7, 'ME09: Имя me9', { code: 'PFL' })]);
    shop.groupProducts.mockResolvedValue([
      product(10, 'Gastly (Poke Ball Pattern)', '001'),
      product(11, 'Gastly', '001'),
      product(12, 'Haunter', '002'),
      product(13, 'Zubat', '003'),
      product(14, 'Другая карта', '004', { hp: 90 }),
    ]);
    const { cards, refreshAtlas, openAtlas } = await open();
    await refreshAtlas('en');
    expect((await cards('en', 'me9')).map((item) => [item.name, item.product, item.scans])).toEqual([['Gastly', 11, SCAN_TCGPLAYER], ['Haunter', 12, SCAN_TCGPLAYER], ['Zubat', 13, SCAN_TCGPLAYER], ['Golbat', null, 0]]);
    expect((await openAtlas('en'))!.set('me9')!.group).toBe(7);
    // Товары не менялись — второй раз они не читаются
    vi.setSystemTime(START + DAY);
    await refreshAtlas('en');
    expect(shop.groupProducts).toHaveBeenCalledTimes(1);
    shop.productGroups.mockResolvedValue([group(7, 'ME09: Имя me9', { code: 'PFL', changed: START + DAY })]);
    vi.setSystemTime(START + 2 * DAY);
    await refreshAtlas('en');
    expect(shop.groupProducts).toHaveBeenCalledTimes(2);
  });

  it('секретные карты нового японского сета есть только у TCGplayer: имя, вид и атаки — у обычной печати', async () => {
    tcgdexHas({ M9: tcgdexCards('M9', ['ゴース', 'フシギダネ', 'あたらしい', 'ズバット']) });
    limitless.limitlessSets.mockResolvedValue([{ code: 'M9', english: 'New Set', date: '2027-01-20', count: 4 }]);
    limitless.limitlessSet.mockResolvedValue({ name: 'あたらしい', cards: [row('1', 'ゴース', 'Gastly'), row('2', 'フシギダネ', 'Bulbasaur'), row('3', 'あたらしい', 'Limitless Name'), row('4', 'ズバット', 'Zubat')] });
    shop.productGroups.mockResolvedValue([group(8, 'M9: New Set')]);
    shop.groupProducts.mockResolvedValue([
      product(20, 'Gastly', '001'),
      product(21, 'Bulbasaur', '002'),
      product(22, 'Official Name', '003'),
      product(23, 'Zubat', '004'),
      product(24, 'Gastly', '081'),
      product(25, 'Совсем новая', '082', { hp: 90 }),
    ]);
    const { cards, refreshAtlas } = await open();
    await refreshAtlas('ja');
    const set = await cards('ja', 'M9');
    expect(set.map((item) => [item.number, item.name, item.english, item.product])).toEqual([
      // Имя, которое есть и в других сетах, уже официальное; новое берётся у TCGplayer, а не у Limitless
      ['001', 'ゴース', 'Gastly', 20], ['002', 'フシギダネ', 'Bulbasaur', 21], ['003', 'あたらしい', 'Official Name', 22], ['004', 'ズバット', 'Zubat', 23],
      ['081', 'ゴース', 'Gastly', 24], ['082', 'Совсем новая', 'Совсем новая', 25],
    ]);
    expect(set[4]).toMatchObject({ id: 'tp:24', source: 'tcgplayer', total: '080', hp: 60, category: 'Pokemon' });
  });

  it('сет списка дополняется, когда его группа поменялась после сборки', async () => {
    const own = LISTS.en!;
    try {
      const exeggcute = card('sv08-001', 'Exeggcute', 'Exeggcute');
      LISTS.en = list('en', [emptySet({ id: 'sv08', name: 'Surging Sparks', total: '191', date: '2024-11-08', group: 100, cards: [exeggcute] })]);
      shop.productGroups.mockResolvedValue([group(100, 'SV08: Surging Sparks', { published: '2024-11-08', changed: Date.parse('2026-11-20') })]);
      shop.groupProducts.mockResolvedValue([product(31, 'Exeggcute', '001', { total: '191' }), product(32, 'Pikachu ex', '238', { total: '191' })]);
      const { cards, refreshAtlas } = await open();
      expect(await refreshAtlas('en')).toBe(false);
      expect(shop.groupProducts).not.toHaveBeenCalled();
      shop.productGroups.mockResolvedValue([group(100, 'SV08: Surging Sparks', { published: '2024-11-08', changed: Date.parse('2026-12-10') })]);
      vi.setSystemTime(START + DAY);
      expect(await refreshAtlas('en')).toBe(true);
      expect((await cards('en', 'sv08')).map((item) => [item.number, item.name, item.product])).toEqual([['001', 'Exeggcute', 31], ['238', 'Pikachu ex', 32]]);
      expect(saved('en').sets[0]).not.toHaveProperty('from');
    } finally {
      LISTS.en = own;
    }
  });

  it('под теми же номерами другие карты — это чужая группа', async () => {
    tcgdexHas({ me9: tcgdexCards('me9', ['Gastly', 'Haunter', 'Zubat']) });
    shop.productGroups.mockResolvedValue([group(7, 'ME09: Имя me9', { code: 'PFL' })]);
    shop.groupProducts.mockResolvedValue([product(41, 'Snorlax', '001', { hp: 150 }), product(42, 'Pikachu', '002', { hp: 70 }), product(43, 'Zubat', '003')]);
    const { cards, refreshAtlas } = await open();
    await refreshAtlas('en');
    expect((await cards('en', 'me9')).map((item) => item.product)).toEqual([null, null, null]);
  });

  it('сет, который знает только TCGplayer, встаёт в каталог через полтора месяца после выхода; за раз — не больше шести групп, новые первыми', async () => {
    const fresh = Array.from({ length: 8 }, (_, at) => group(60 + at, `Набор ${at}`, { published: `2026-10-2${at + 1}` }));
    shop.productGroups.mockResolvedValue([...fresh, group(50, 'Ещё рано', { published: '2026-12-20' }), group(51, 'Без даты', { published: null }), group(52, 'Старый', { published: '2026-09-01' })]);
    shop.groupProducts.mockImplementation(async (_category: number, id: number) => [product(id * 10, 'Pikachu', '1', { total: '15' })]);
    const { cards, refreshAtlas, openAtlas } = await open();
    await refreshAtlas('en');
    expect(shop.groupProducts.mock.calls.map(([, id]) => id)).toEqual([67, 66, 65, 64, 63, 62]);
    expect((await openAtlas('en'))!.set('tp67')).toMatchObject({ name: 'Набор 7', date: '2026-10-28', group: 67, total: '15' });
    expect(await cards('en', 'tp67')).toMatchObject([{ id: 'tp:670', name: 'Pikachu', number: '001', total: '15' }]);
    vi.setSystemTime(START + DAY);
    await refreshAtlas('en');
    expect(shop.groupProducts.mock.calls.slice(6).map(([, id]) => id)).toEqual([61, 60]);
  });
});

describe('Азия', () => {
  it('новый сет официального сайта встаёт в каталог пустым и неполным, известный не меняется', async () => {
    asia.asiaSets.mockResolvedValue([{ code: 'MA1', name: 'Berani' }, { code: 'sv1s', name: 'Lengkap' }]);
    const { refreshAtlas, openAtlas } = await open();
    await refreshAtlas('id');
    const atlas = (await openAtlas('id'))!;
    expect(atlas.sets.map(({ id, partial }) => [id, partial])).toEqual([['SV1S', false], ['MA1', true]]);
    expect(atlas.set('MA1')).toMatchObject({ name: 'Berani', date: '2026-12' });
  });

  it('корейский сет: известные и общие папки не читаются, имена тренеров — от японских', async () => {
    korea.sets.mockResolvedValue(['SV1S', 'promo', 'SV99'].map((id) => brief(id, 0)));
    korea.full.mockResolvedValue({
      id: 'SV99', name: '확장팩 「새로운 세트」', official: 66, releaseDate: '2027-02-01', serie: 'SV',
      cards: [
        { id: 'SV99-001', setId: 'SV99', localId: '1', name: '피카츄', facts: { hp: 60, category: 'Pokemon' } },
        { id: 'SV99-002', setId: 'SV99', localId: '2', name: '이상해씨', japanese: 'フシギダネ', facts: { hp: 70, category: 'Pokemon' } },
      ],
    });
    const { cards, refreshAtlas, openAtlas } = await open();
    expect(await refreshAtlas('ko')).toBe(true);
    expect(korea.full.mock.calls.map(([id]) => id)).toEqual(['SV99']);
    expect((await cards('ko', 'SV99')).map(({ number, english, total }) => [number, english, total])).toEqual([['001', 'Pikachu', '066'], ['002', 'Bulbasaur', '066']]);
    expect((await openAtlas('ko'))!.set('SV99')).toMatchObject({ name: '새로운 세트', date: '2027-02-01' });
  });

  it('китайская выгрузка читается, только когда изменилась', async () => {
    china.changedAt.mockResolvedValue(Date.parse('2026-11-01'));
    const { cards, refreshAtlas } = await open();
    await refreshAtlas('zh-cn');
    expect(china.fresh).not.toHaveBeenCalled();

    china.changedAt.mockResolvedValue(Date.parse('2026-12-20'));
    china.fresh.mockResolvedValue([
      { id: 'CSV1C', name: '亘古开来', releaseDate: null, serie: null, official: 127, cards: [{ id: 'CSV1C-001', localId: '001', number: '001/127', name: '皮卡丘', prints: [], facts: {} }] },
      { id: 'CSV9C', name: '新的', releaseDate: '2026-12-19', serie: 'SV', official: 100, cards: [{ id: 'CSV9C-005', localId: '005', number: '005/100', name: '皮卡丘', prints: [{ o: 1, s: 1, i: '1/2' }], facts: { hp: 60 } }] },
    ]);
    vi.setSystemTime(START + DAY);
    expect(await refreshAtlas('zh-cn')).toBe(true);
    expect(await cards('zh-cn', 'CSV9C')).toMatchObject([{ id: 'CSV9C-005', english: 'Pikachu', total: '100', hp: 60 }]);
    vi.setSystemTime(START + 2 * DAY);
    await refreshAtlas('zh-cn');
    expect(china.fresh).toHaveBeenCalledTimes(1);
  });
});

it('карты, которые дочитала другая страница, появляются и здесь', async () => {
  tcgdexHas({ me9: [{ id: 'me9-001', name: 'Gastly' }] });
  const { cards, refreshAtlas } = await open();
  await refreshAtlas('en');
  const { openAtlas } = await import('@/lib/atlas/load');
  await openAtlas('en');
  // Поп-ап дописал ещё карту, пока вкладка открыта
  const own = saved('en');
  store.set('atlas:added:en', { ...own, sets: [{ ...own.sets[0]!, cards: [...own.sets[0]!.cards, card('me9-002', 'Haunter', 'Haunter')] }] });
  expect(await refreshAtlas('en')).toBe(false);
  expect((await cards('en', 'me9')).map(({ name }) => name)).toEqual(['Gastly', 'Haunter']);
});

it('с новой версией расширения остаются только сеты, которых в новом списке нет, и сверка идёт сразу', async () => {
  tcgdexHas({ me9: [{ id: 'me9-001', name: 'Gastly' }], svp: [{ id: 'svp-001', name: 'Sprigatito' }, { id: 'svp-002', name: 'Fuecoco' }, { id: 'svp-003', name: 'Quaxly' }] });
  await (await open()).refreshAtlas('en');
  const before = LISTS.en!;
  try {
    LISTS.en = { ...before, built: '2027-01-10' };
    const later = await open();
    expect([(await later.cards('en', 'me9')).length, (await later.cards('en', 'svp')).length]).toEqual([1, 2]);
    await later.refreshAtlas('en');
    expect([(await later.cards('en', 'me9')).length, (await later.cards('en', 'svp')).length]).toEqual([1, 3]);
  } finally {
    LISTS.en = before;
  }
});
