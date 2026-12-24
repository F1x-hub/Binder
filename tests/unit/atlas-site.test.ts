import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AsiaCard, AsiaPage, AsiaQuery, AsiaRegion } from '@/lib/asia-tw';
import { Atlas, packAtlas, type AtlasCardInput, type AtlasData, type AtlasSetInput } from '@/lib/atlas/format';
import { catalogInput, emptySet, pad } from '@/lib/atlas/input';
import type { TcgdexLanguage } from '@/lib/languages';
import type { DetectedCard } from '@/lib/matching';

/** Чтение карт с официального сайта: сам сайт здесь поддельный, с тем же поиском и страницами по двадцать карт. */
const store = vi.hoisted(() => new Map<string, unknown>());
vi.mock('@/lib/kv-cache', () => ({
  cacheGet: async (key: string) => structuredClone(store.get(key)),
  cachePut: async (key: string, value: unknown) => void store.set(key, structuredClone(value)),
  cached: async (_key: string, _age: number, load: () => unknown) => load(),
}));
const asia = vi.hoisted(() => ({ asiaPage: vi.fn(), readAsiaCard: vi.fn() }));
vi.mock('@/lib/asia-tw', async (original) => ({ ...(await original<typeof import('@/lib/asia-tw')>()), ...asia }));
const online = vi.hoisted(() => ({ findCandidates: vi.fn(async () => []), findByStats: vi.fn(async () => []), searchCatalog: vi.fn(async () => []) }));
vi.mock('@/lib/catalog', async (original) => ({ ...(await original<typeof import('@/lib/catalog')>()), ...online }));

type SiteCard = { id: number; set: string; number: string; name: string; hp: number | null; dexId?: number; also?: string[] };
const NAMES = ['Oddish', 'Gloom', 'Eevee', 'Ledyba', 'Ledian', 'Snorlax', 'Pikachu'];
const booster = (set: string, from: number, count: number): SiteCard[] =>
  Array.from({ length: count }, (_, at) => ({ id: from + at, set, number: pad(String(at + 1)), name: NAMES[at % NAMES.length]!, hp: 50 + 10 * (at % NAMES.length) }));

let site: SiteCard[];

const cardOf = (card: SiteCard): AsiaCard => ({
  detailId: card.id,
  name: card.name,
  number: card.number,
  also: card.also ?? [],
  total: '063',
  setCode: card.set,
  setName: `Set ${card.set}`,
  image: `https://asia.pokemon-card.com/id/card-img/id${String(card.id).padStart(8, '0')}.png`,
  facts: card.hp ? { category: 'Pokemon', stage: 'Basic', hp: card.hp, types: ['Grass'], dexId: card.dexId ? [card.dexId] : [], illustrator: 'sowsow', attacks: [] } : { category: 'Trainer', trainerType: 'Item' },
});

async function listing(_region: AsiaRegion, { keyword = '', codes = [], hp }: AsiaQuery, page = 1): Promise<AsiaPage> {
  const hits = site.filter((card) => (codes.length === 0 || codes.includes(card.set)) && card.name.toLowerCase().includes(keyword.toLowerCase()) && (!hp || card.hp === hp));
  return { cards: hits.length, pages: Math.ceil(hits.length / 20), ids: hits.slice((page - 1) * 20, page * 20).map(({ id }) => id) };
}
const reading = async (_region: AsiaRegion, id: number) => cardOf(site.find((card) => card.id === id)!);

const card = (id: string, name: string, english: string, fields: Partial<AtlasCardInput> = {}): AtlasCardInput =>
  catalogInput({ id, localId: id.slice(id.lastIndexOf('-') + 1), name, hp: 60, category: 'Pokemon' }, { english, ...fields });
const list = (lang: TcgdexLanguage, sets: AtlasSetInput[]): AtlasData => packAtlas(lang, sets, '2026-12-01');
const LISTS: Partial<Record<TcgdexLanguage, AtlasData>> = {
  id: list('id', [
    emptySet({ id: 'SV1S', name: 'Lengkap', cards: [card('SV1S-001', 'Pikachu', 'Pikachu'), card('SV1S-002', 'Bola Ultra', 'Ultra Ball', { hp: null, category: 'Trainer' }), card('SV1S-003', 'Eevee', 'Eevee')], partial: false }),
    emptySet({ id: 'SV-P', name: 'Promo', cards: [card('SV-P-001', 'Eevee', 'Eevee')], partial: false }),
    emptySet({ id: 'MA1', name: 'Baru' }),
    emptySet({ id: 'MA2', name: 'Terbaru' }),
  ]),
  ja: list('ja', [emptySet({ id: 'X', name: 'X', cards: [catalogInput({ id: 'X-001', localId: '001', name: 'ナゾノクサ', hp: 50, category: 'Pokemon', types: ['Grass'], dexId: [43], illustrator: 'sowsow' }, { english: 'Oddish' })] })]),
  en: list('en', [emptySet({ id: 'E', name: 'E', cards: [card('E-1', 'Pikachu', 'Pikachu')] })]),
};

/** Как после открытия страницы: модули новые, сохранённое в браузере осталось. */
async function open() {
  vi.resetModules();
  const [load, atlasSite, { AsiaBusy, ASIA_REST }] = [await import('@/lib/atlas/load'), await import('@/lib/atlas/site'), await import('@/lib/asia-tw')];
  load.setAtlasReader(async (lang) => LISTS[lang] ?? Promise.reject(new Error('нет списка')));
  await load.openAtlas('id');
  const now = () => load.atlasNow('id')!;
  const read = (id: string) => atlasSite.readSiteSet(now(), now().set(id)!);
  const cardsIn = (id: string) => (now().set(id) ? now().cardsOf(now().set(id)!) : []);
  return { ...load, ...atlasSite, AsiaBusy, ASIA_REST, now, read, cardsIn };
}

beforeEach(() => {
  store.clear();
  site = [...booster('MA1', 100, 23), { id: 200, set: 'MA2', number: '001', name: 'Sprigatito', hp: 60 }, { id: 201, set: 'MA2', number: '002', name: 'Bola Ultra', hp: null }];
  asia.asiaPage.mockReset().mockImplementation(listing);
  asia.readAsiaCard.mockReset().mockImplementation(reading);
  online.findCandidates.mockClear();
});
afterEach(() => void vi.useRealTimers());

describe('сет, карты которого знает только сайт', () => {
  it('читается целиком, получает английские имена и остаётся в этом браузере', async () => {
    const { read, cardsIn, now } = await open();
    await read('MA1');
    expect(cardsIn('MA1').map(({ number }) => number)).toEqual(booster('', 0, 23).map(({ number }) => number));
    expect(now().set('MA1')).toMatchObject({ partial: false, total: '063' });
    // «Eevee» уже переведён у другой карты списка
    expect(cardsIn('MA1')[2]).toMatchObject({ id: 'al:MA1-003', name: 'Eevee', english: 'Eevee', hp: 70, source: 'list' });
    expect([asia.asiaPage.mock.calls.length, asia.readAsiaCard.mock.calls.length]).toEqual([2, 23]);

    await read('MA1');
    const later = await open();
    expect(later.cardsIn('MA1')).toHaveLength(23);
    await later.read('MA1');
    expect(asia.asiaPage).toHaveBeenCalledTimes(2);
  });

  it('имя, которого в списке нет, приходит от японской карты с теми же приметами', async () => {
    site = [{ id: 1, set: 'MA2', number: '001', name: 'Nazonokusa', hp: 50, dexId: 43 }];
    const { read, cardsIn } = await open();
    await read('MA2');
    expect(cardsIn('MA2')[0]).toMatchObject({ name: 'Nazonokusa', english: 'Oddish' });
  });

  it('страницы, которые не пришли, дочитываются в следующий раз, остальные не читаются снова', async () => {
    const { read, cardsIn, now } = await open();
    asia.readAsiaCard.mockImplementation(async (region: AsiaRegion, id: number) => (id % 5 === 0 ? Promise.reject(new Error('нет связи')) : reading(region, id)));
    await read('MA1');
    expect(cardsIn('MA1')).toHaveLength(16);
    expect(now().set('MA1')!.partial).toBe(true);

    asia.readAsiaCard.mockReset().mockImplementation(reading);
    const later = await open();
    await later.read('MA1');
    expect(asia.readAsiaCard).toHaveBeenCalledTimes(7);
    expect(later.cardsIn('MA1').map(({ number }) => Number(number))).toEqual(Array.from({ length: 23 }, (_, at) => at + 1));
    expect(later.now().set('MA1')!.partial).toBe(false);
  });

  it('сайт просит паузу: минуту ждём и продолжаем с того же места', async () => {
    const { read, cardsIn, AsiaBusy, ASIA_REST } = await open();
    vi.useFakeTimers();
    let left = 21;
    asia.readAsiaCard.mockImplementation(async (region: AsiaRegion, id: number) => (left-- > 0 ? reading(region, id) : Promise.reject(new AsiaBusy())));
    const task = read('MA1');
    await vi.advanceTimersByTimeAsync(ASIA_REST - 1);
    expect(cardsIn('MA1')).toHaveLength(21);
    left = 99;
    await vi.advanceTimersByTimeAsync(1);
    await task;
    expect(cardsIn('MA1')).toHaveLength(23);
  });

  it('сет объявлен, а карт ещё нет: он остаётся неполным и проверяется при следующем открытии', async () => {
    site = [];
    const { read, now } = await open();
    await read('MA1');
    await read('MA1');
    expect(now().set('MA1')!.partial).toBe(true);
    expect(asia.asiaPage).toHaveBeenCalledTimes(2);
  });

  it('узор той же карты — не новая карта; под номером промо бывают разные карты', async () => {
    site = [
      { id: 1, set: 'MA1', number: '001', name: 'Oddish', hp: 50 },
      { id: 2, set: 'MA1', number: '001', name: 'Oddish', hp: 50 },
      { id: 3, set: 'SV-P', number: '001', name: 'Eevee', hp: 60 },
      { id: 4, set: 'SV-P', number: '001', name: 'Snorlax', hp: 150 },
    ];
    const { read, cardsIn } = await open();
    await read('MA1');
    await read('SV-P');
    expect(cardsIn('MA1')).toHaveLength(1);
    expect(cardsIn('SV-P').map(({ id }) => id)).toEqual(['SV-P-001', 'al:SV-P-001.4']);
  });

  it('у карты из двух частей на странице два номера — это две карты; карты без номера остаются все', async () => {
    site = [
      { id: 1, set: 'MA1', number: '022', name: 'Dialga & Palkia LEGEND', hp: 160, also: ['023'] },
      { id: 2, set: 'SV-P', number: '', name: 'Medali Kemenangan', hp: null },
      { id: 3, set: 'SV-P', number: '', name: 'Medali Kemenangan', hp: null },
    ];
    const { read, cardsIn } = await open();
    await read('MA1');
    await read('SV-P');
    expect(cardsIn('MA1').map(({ id, number, name }) => [id, number, name])).toEqual([
      ['al:MA1-022', '022', 'Dialga & Palkia LEGEND'],
      ['al:MA1-023', '023', 'Dialga & Palkia LEGEND'],
    ]);
    expect(cardsIn('SV-P').map(({ id }) => id).sort()).toEqual(['SV-P-001', 'al:SV-P-.2', 'al:SV-P-.3']);
  });
});

describe('сет, который ещё пополняется', () => {
  it('промо: раз в день смотрятся новые номера с конца, знакомые не читаются', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 23) });
    site = booster('SV-P', 1, 45);
    const { read, cardsIn } = await open();
    await read('SV-P');
    // Первая карта уже была в списке под тем же номером, но с другим именем
    expect(cardsIn('SV-P')).toHaveLength(46);
    const pages = asia.asiaPage.mock.calls.length;
    await read('SV-P');
    expect(asia.asiaPage).toHaveBeenCalledTimes(pages);

    vi.setSystemTime(Date.UTC(2026, 11, 25));
    site.push({ id: 46, set: 'SV-P', number: '046', name: 'Gholdengo', hp: 130 });
    asia.readAsiaCard.mockClear();
    await read('SV-P');
    expect(asia.readAsiaCard.mock.calls.map(([, id]) => id)).toEqual([46]);
    // Первая страница, последняя с новой картой и та, на которой всё знакомо
    expect(asia.asiaPage).toHaveBeenCalledTimes(pages + 3);
  });

  it('бустер, который при сборке списка был свежим: секретные карты появляются позже остальных', async () => {
    const before = LISTS.id!;
    const set = (id: string, date: string) => emptySet({ id, name: id, date, cards: [card(`${id}-001`, 'Oddish', 'Oddish')], partial: false });
    LISTS.id = list('id', [set('MA7', '2026-11'), set('SV2a', '2023-07')]);
    // Четвёртая страница — та же карта № 1 с узором
    site = [...booster('MA7', 1, 3), { id: 4, set: 'MA7', number: '001', name: 'Oddish', hp: 50 }, ...booster('SV2a', 10, 3)];
    try {
      const { read, findOnSite, cardsIn } = await open();
      await read('MA7');
      await read('SV2a');
      expect([cardsIn('MA7'), cardsIn('SV2a')].map((cards) => cards.map(({ number }) => number))).toEqual([['001', '002', '003'], ['001']]);
      asia.asiaPage.mockClear();
      await findOnSite('id', { name: 'Snorlax', codes: ['SV2a'] });
      expect(asia.asiaPage.mock.calls.map(([, { codes }]) => codes)).toEqual([['MA7']]);
    } finally {
      LISTS.id = before;
    }
  });
});

describe('поиск одной карты на сайте', () => {
  const asked = () => asia.asiaPage.mock.calls.map(([, query]) => [query.keyword, (query.codes as string[]).join()]);

  it('сначала в сете с карты; прочитанное встаёт в список, сам сет остаётся неполным', async () => {
    const { findOnSite, now, cardsIn } = await open();
    expect(await findOnSite('id', { name: 'Eevee', english: 'Eevee', hp: 70, codes: ['MA1'] })).toBe(3);
    expect(asked()).toEqual([['Eevee', 'MA1']]);
    expect(cardsIn('MA1').map(({ number }) => number)).toEqual(['003', '010', '017']);
    expect(now().set('MA1')!.partial).toBe(true);
    // Те же карты второй раз не читаются и новыми не считаются
    asia.readAsiaCard.mockClear();
    expect(await findOnSite('id', { name: 'Eevee', hp: 70, codes: ['MA1'] })).toBe(0);
    expect(asia.readAsiaCard).not.toHaveBeenCalled();
  });

  it('код не прочитан или неверен — во всех неполных сетах и промо сразу, по имени на языке издания', async () => {
    const { findOnSite, cardsIn } = await open();
    expect(await findOnSite('id', { name: 'Ultra Ball', codes: ['SV1S'] })).toBe(1);
    expect(asked()).toEqual([
      ['Ultra Ball', 'SV-P,MA1,MA2'],
      ['Bola Ultra', 'SV-P,MA1,MA2'],
    ]);
    expect(cardsIn('MA2')[0]).toMatchObject({ name: 'Bola Ultra', english: 'Ultra Ball' });
  });

  it('сет, которого в списке нет вовсе, заводится; лишние страницы не листаются', async () => {
    site = booster('MA9', 1, 70).map((item) => ({ ...item, name: 'Oddish' }));
    const { findOnSite, now, cardsIn } = await open();
    expect(await findOnSite('id', { name: 'Oddish', codes: ['MA9'] })).toBe(40);
    expect(cardsIn('MA9')).toHaveLength(40);
    expect(now().set('MA9')).toMatchObject({ name: 'Set MA9', partial: true });
  });

  it('у изданий без сайта ничего не спрашивается', async () => {
    const { findOnSite } = await open();
    expect(await findOnSite('en', { name: 'Pikachu' })).toBe(0);
    expect(asia.asiaPage).not.toHaveBeenCalled();
  });

  it('в запросе словами коды сетов — отдельно, номера сайту не нужны', async () => {
    const { wantedFrom, now } = await open();
    expect(wantedFrom(now(), ' Bola Ultra 012/080 ma1 ')).toEqual({ name: 'Bola Ultra', codes: ['MA1'] });
    expect(wantedFrom(now(), '#25')).toEqual({ name: '', codes: [] });
  });

  it('кнопка нужна, только если у издания есть сайт, а в запросе — имя', async () => {
    const { askable, siteLangs, openAtlas } = await open();
    await openAtlas('en');
    expect(askable(['en', 'id', 'th'], 'Sprigatito 001')).toEqual(['id']);
    expect(askable(['id'], '001/063')).toEqual([]);
    expect([siteLangs('Pikachu'), siteLangs('ピカチュウ'), siteLangs('พิคาชู'), siteLangs('皮卡丘'), siteLangs('пикачу')]).toEqual([['id', 'th', 'zh-tw'], [], ['th'], ['zh-tw'], []]);
  });

  it('код с карты — у сета, который ещё не прочитан', async () => {
    const { isUnread } = await open();
    expect([isUnread('id', 'ma1'), isUnread('id', 'SV1S'), isUnread('id', null), isUnread('en', 'E'), isUnread(null, 'MA1')]).toEqual([true, false, false, false, false]);
  });
});

describe('сканер', () => {
  const read = (fields: Partial<DetectedCard> & Pick<DetectedCard, 'name'>): DetectedCard => ({ englishName: null, number: null, total: null, setCode: null, holo: false, language: 'id', box: null, confidence: 0.9, ...fields });
  const scan = async (detected: DetectedCard) => {
    const { comparePhoto, search } = await import('@/scan/identify');
    return comparePhoto(null, detected, await search(detected));
  };

  it('на карте код непрочитанного сета: карта находится на сайте, сеть не нужна', async () => {
    const { cardsIn } = await open();
    const compared = await scan(read({ name: 'Sprigatito', englishName: 'Sprigatito', number: '001', total: '063', setCode: 'MA2', hp: 60 }));
    expect(compared!.options[0]).toMatchObject({ cardId: 'al:MA2-001', localId: '001' });
    expect(cardsIn('MA2')).toHaveLength(1);
    expect(online.findCandidates).not.toHaveBeenCalled();
  });

  it('сайт не ответил — ищем в сети', async () => {
    await open();
    asia.asiaPage.mockRejectedValue(new Error('нет связи'));
    await scan(read({ name: 'Sprigatito', number: '001', total: '063', setCode: 'MA2', hp: 60 }));
    expect(online.findCandidates).toHaveBeenCalledTimes(1);
  });
});

it('состав неполного сета из прежней версии расширения не теряется', async () => {
  const { read } = await open();
  await read('MA1');
  const before = LISTS.id!;
  try {
    // Обновление принесло список новой сборки, где этого сета по-прежнему нет целиком
    LISTS.id = packAtlas('id', new Atlas(before).sets.map((set) => ({ ...set, cards: new Atlas(before).cardsOf(set) })), '2027-01-10');
    const later = await open();
    expect(later.cardsIn('MA1')).toHaveLength(23);
    expect(later.now().set('MA1')!.partial).toBe(false);
  } finally {
    LISTS.id = before;
  }
});
