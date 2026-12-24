import { afterEach, describe, expect, it, vi } from 'vitest';
import { asiaCardFrom, asiaImage, asiaRegionOf, detailIdsFrom } from '@/lib/asia-tw';
import {
  ART_SOURCES,
  artKey,
  candidateArt,
  createArtFinder,
  viewArt,
  viewCover,
  type ArtCard,
  type ArtFound,
  type ArtSource,
} from '@/lib/card-art';
import type { Candidate } from '@/lib/matching';
import { beforeOfficial, hitsFrom, officialCardFrom, officialFolder } from '@/lib/pokemon-card-jp';
import { matchingPrinted, matchingProducts, productBaseName, productFrom, setUrlByCode, tcgplayerImage, type TcgplayerProduct } from '@/lib/tcgplayer';
import type { CardView } from '@/lib/useCardViews';

/** Хранилище в памяти с тем же сроком годности, что у kv-cache. */
function memoryStorage() {
  const entries = new Map<string, { value: unknown; savedAt: number }>();
  return {
    entries,
    get: async <T,>(key: string, maxAgeMs: number) => {
      const entry = entries.get(key);
      return entry && Date.now() - entry.savedAt < maxAgeMs ? (entry.value as T) : undefined;
    },
    put: async <T,>(key: string, value: T) => {
      entries.set(key, { value, savedAt: Date.now() });
    },
  };
}

const card = (patch: Partial<ArtCard> = {}): ArtCard => ({
  lang: 'ja',
  catalog: null,
  set: 'MBG',
  number: '003',
  name: 'メガゲンガーex',
  ...patch,
});

const found = (url: string): ArtFound => ({ low: url, high: url, source: 'limitless' });

function source(id: ArtSource['id'], find: ArtSource['find'], covers: ArtSource['covers'] = () => true): ArtSource & { calls: number } {
  const counted = {
    id,
    covers,
    calls: 0,
    find: (art: ArtCard) => {
      counted.calls++;
      return find(art);
    },
  };
  return counted;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('поиск обложки по источникам', () => {
  it('источники идут по порядку, первый найденный скан побеждает, не знающие карту не спрашиваются', async () => {
    const skipped = source('asia', async () => found('x'), () => false);
    const empty = source('limitless', async () => null);
    const hit = source('asia', async () => found('https://scan/1.png'));
    const after = source('asia', async () => found('y'));
    const finder = createArtFinder([skipped, empty, hit, after], memoryStorage());
    expect(await finder.find(card())).toEqual(found('https://scan/1.png'));
    expect([skipped.calls, empty.calls, hit.calls, after.calls]).toEqual([0, 1, 1, 0]);
  });

  it('карту, которую не знает ни один источник, искать незачем', () => {
    const finder = createArtFinder([source('asia', async () => null, (art) => art.lang === 'th')], memoryStorage());
    expect(finder.covers(card())).toBe(false);
    expect(finder.covers(card({ lang: 'th' }))).toBe(true);
    expect(finder.covers(null)).toBe(false);
  });

  it('найденное хранится 30 дней: другая вкладка берёт его из базы без запросов', async () => {
    vi.useFakeTimers();
    const storage = memoryStorage();
    const first = source('limitless', async () => found('https://scan/2.png'));
    expect(await createArtFinder([first], storage).find(card())).toEqual(found('https://scan/2.png'));
    vi.advanceTimersByTime(29 * 24 * 3600 * 1000);
    const second = source('limitless', async () => null);
    expect(await createArtFinder([second], storage).find(card())).toEqual(found('https://scan/2.png'));
    expect(second.calls).toBe(0);
    vi.advanceTimersByTime(2 * 24 * 3600 * 1000);
    await createArtFinder([second], storage).find(card());
    expect(second.calls).toBe(1);
  });

  it('«не нашлось» хранится сутки', async () => {
    vi.useFakeTimers();
    const storage = memoryStorage();
    const none = source('limitless', async () => null);
    expect(await createArtFinder([none], storage).find(card())).toBeNull();
    await createArtFinder([none], storage).find(card());
    expect(none.calls).toBe(1);
    vi.advanceTimersByTime(24 * 3600 * 1000 + 1);
    await createArtFinder([none], storage).find(card());
    expect(none.calls).toBe(2);
  });

  it('источник не ответил: «не нашлось» не запоминается в базе, вкладка спросит снова через 5 минут', async () => {
    vi.useFakeTimers();
    const storage = memoryStorage();
    let down = true;
    const flaky = source('asia', async () => {
      if (down) throw new Error('нет связи');
      return found('https://scan/3.png');
    });
    const finder = createArtFinder([flaky], storage);
    expect(await finder.find(card())).toBeNull();
    expect(finder.peek(card())).toBeNull();
    expect([...storage.entries.keys()]).toEqual([]);
    down = false;
    await finder.find(card());
    expect(flaky.calls).toBe(1);
    vi.advanceTimersByTime(5 * 60 * 1000 + 1);
    expect(finder.peek(card())).toBeUndefined();
    expect(await finder.find(card())).toEqual(found('https://scan/3.png'));
  });

  it('следующий источник спрашивается, даже если предыдущий не ответил', async () => {
    const finder = createArtFinder(
      [source('limitless', async () => Promise.reject(new Error('нет связи'))), source('asia', async () => found('z'))],
      memoryStorage(),
    );
    expect(await finder.find(card())).toEqual(found('z'));
  });

  it('одинаковые поиски склеиваются, а сразу идёт не больше limit поисков', async () => {
    let running = 0;
    let most = 0;
    const slow = source('asia', async (art) => {
      running++;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
      return found(`https://scan/${art.number}.png`);
    });
    const finder = createArtFinder([slow], memoryStorage(), 2);
    const results = await Promise.all([
      finder.find(card({ number: '1' })),
      finder.find(card({ number: '1' })),
      finder.find(card({ number: '2' })),
      finder.find(card({ number: '3' })),
      finder.find(card({ number: '4' })),
    ]);
    expect(results.map((result) => result?.low)).toEqual([
      'https://scan/1.png',
      'https://scan/1.png',
      'https://scan/2.png',
      'https://scan/3.png',
      'https://scan/4.png',
    ]);
    expect(slow.calls).toBe(4);
    expect(most).toBe(2);
  });

  it('найденное в этой вкладке видно сразу, без запроса; скан, который не загрузился, забывается', async () => {
    vi.useFakeTimers();
    const storage = memoryStorage();
    const hit = source('limitless', async () => found('https://scan/4.png'));
    const finder = createArtFinder([hit], storage);
    expect(finder.peek(card())).toBeUndefined();
    await finder.find(card());
    expect(finder.peek(card())).toEqual(found('https://scan/4.png'));
    finder.forget(card());
    expect(finder.peek(card())).toBeNull();
    // В базе найденное стёрто, но «не нашлось» не записано: картинка могла не загрузиться из-за связи
    expect(storage.entries.get(artKey(card()))?.value).toBeNull();
    expect(storage.entries.has(`${artKey(card())}:missing`)).toBe(false);
    vi.advanceTimersByTime(5 * 60 * 1000 + 1);
    await finder.find(card());
    expect(hit.calls).toBe(2);
  });

  it('ключ различает язык, каталог, сет, номер без нулей и имя', () => {
    expect(artKey(card())).toBe(artKey(card({ number: '3' })));
    expect(artKey(card())).not.toBe(artKey(card({ name: 'メガフシギバナex' })));
    expect(artKey(card())).not.toBe(artKey(card({ catalog: 'ja' })));
    expect(artKey(card())).not.toBe(artKey(card({ lang: 'ko' })));
    expect(artKey(card())).not.toBe(artKey(card({ set: 'M1L' })));
  });
});

describe('какие карты знают источники', () => {
  const covering = (art: ArtCard) => ART_SOURCES.filter((item) => item.covers(art)).map((item) => item.id);

  it('японские карты: вне TCGdex — Limitless, потом официальная база, потом TCGplayer по английскому имени', () => {
    expect(covering(card())).toEqual(['limitless', 'official']);
    expect(covering(card({ englishName: 'Mega Gengar ex', total: '021' }))).toEqual(['limitless', 'official', 'tcgplayer', 'shop']);
    expect(covering(card({ set: null }))).toEqual([]);
    // Последними — японские магазины (src/lib/jp-shops.ts): по японскому имени и номеру со знаменателем
    expect(covering(card({ set: null, englishName: 'Flygon', total: '019' }))).toEqual(['tcgplayer', 'shop']);
  });

  it('карты каталога: свежие сеты — официальная база, потом TCGplayer; сеты до BW — TCGplayer; промо — обе', () => {
    // Скан Limitless карты каталога CardImage знает и так, поиск — только если его нет
    expect(covering(card({ catalog: 'ja', set: 'SM12a', number: '226' }))).toEqual(['official', 'tcgplayer']);
    expect(covering(card({ catalog: 'ja', set: 'PCG5', number: '065' }))).toEqual(['tcgplayer']);
    expect(covering(card({ catalog: 'ja', set: 'L2', number: '001' }))).toEqual(['tcgplayer']);
    // У PCG10 и L1 у TCGplayer картинок нет: первой идёт официальная база
    expect(covering(card({ catalog: 'ja', set: 'PCG10', number: '001' }))).toEqual(['official', 'tcgplayer']);
    expect(covering(card({ catalog: 'ja', set: 'SV-P', number: '134' }))).toEqual(['official', 'tcgplayer', 'shop']);
  });

  it('Pokémon Asia — тайваньские, индонезийские и тайские карты с кодом сета', () => {
    expect(covering(card({ lang: 'zh-tw', catalog: 'zh-tw', set: 'SV2a', name: '妙蛙種子' }))).toEqual(['asia']);
    expect(covering(card({ lang: 'id', catalog: 'id', set: 'SV2a', name: 'Spearow' }))).toEqual(['asia']);
    expect(covering(card({ lang: 'th', catalog: 'th', set: 'SV2a', name: 'โอนิสึซึเมะ' }))).toEqual(['asia']);
    expect(covering(card({ lang: 'zh-tw', set: null, name: '妙蛙種子' }))).toEqual([]);
    expect(covering(card({ lang: 'ko', catalog: 'ko', set: 'SV2a', name: '이상해씨' }))).toEqual([]);
  });
});

describe('что известно о карте в разных местах', () => {
  const base = {
    lang: 'ja',
    catalog: 'ja',
    cardId: 'SV-P-134',
    setId: 'SV-P',
    localId: '134',
    name: 'カイリューex',
    englishName: 'Dragonite ex',
    printed: null,
    printedTotal: null,
    setName: 'SV-P プロモカード',
    approximate: false,
    limitless: { region: 'jp', set: 'SVP', number: '134' },
  } satisfies Partial<CardView>;

  it('карта каталога: сет и номер из каталога, сокращение — у английских из ссылки на Limitless', () => {
    expect(viewArt(base)).toEqual({
      lang: 'ja',
      catalog: 'ja',
      cardId: 'SV-P-134',
      set: 'SV-P',
      abbreviation: null,
      number: '134',
      total: null,
      name: 'カイリューex',
      englishName: 'Dragonite ex',
      setName: 'SV-P プロモカード',
    });
    expect(
      viewArt({ ...base, lang: 'en', catalog: 'en', setId: 'swsh4.5sv', localId: 'SV001', limitless: { region: 'en', set: 'SHF:SV', number: 'SV001' } })
        ?.abbreviation,
    ).toBe('SHF:SV');
  });

  it('карта вне базы: напечатанное, без каталога', () => {
    const printed = { name: 'メガゲンガーex', englishName: 'Mega Gengar ex', number: '003', total: '021', setCode: 'MBG' };
    expect(viewArt({ ...base, catalog: null, printed, localId: '003', setId: 'MBG', limitless: null })).toEqual({
      lang: 'ja',
      catalog: null,
      set: 'MBG',
      number: '003',
      total: '021',
      name: 'メガゲンガーex',
      englishName: 'Mega Gengar ex',
    });
  });

  it('похожая карта, карта без номера и без каталога — не ищутся', () => {
    expect(viewArt({ ...base, approximate: true })).toBeNull();
    expect(viewArt({ ...base, localId: '' })).toBeNull();
    expect(viewArt({ ...base, catalog: null })).toBeNull();
  });

  it('вариант в сканере: из каталога — с каталогом, из Limitless и с сайта — без', () => {
    const candidate: Candidate = {
      cardId: 'SV2a-150',
      setId: 'SV2a',
      name: '烈雀',
      localId: '150',
      setName: '寶可夢卡牌151',
      printedTotal: 165,
      setCode: null,
      releaseDate: null,
      lang: 'zh-tw',
      approximate: false,
      source: 'tcgdex',
      score: 0.9,
    };
    expect(candidateArt(candidate)).toMatchObject({ lang: 'zh-tw', catalog: 'zh-tw', set: 'SV2a', number: '150', total: '165' });
    expect(candidateArt({ ...candidate, source: 'limitless', lang: 'ja' })).toMatchObject({ catalog: null });
    expect(candidateArt({ ...candidate, approximate: true })).toBeNull();
  });

  it('номер, который Limitless придумал сам, — не номер', () => {
    expect(viewArt({ ...base, localId: 'NAN150' })).toBeNull();
  });

  it('обложка: у карты из списка японский Limitless уже проверен, у остальных — запасной адрес', () => {
    const view = { ...base, docId: 'SV-P-134_ja', count: 1, image: 'https://scan/low', pictures: ['https://other'], thumb: 'data:x' } as unknown as CardView;
    expect(viewCover({ ...view, listed: 'SV-P-134' })).toMatchObject({ image: 'https://scan/low', pictures: ['https://other'], limitless: null, thumb: 'data:x' });
    expect(viewCover(view).limitless).toEqual(base.limitless);
    const english = { region: 'en', set: 'OBF', number: '125' } as const;
    expect(viewCover({ ...view, listed: 'sv03-125', limitless: english }).limitless).toEqual(english);
  });
});

describe('TCGplayer: какой товар — эта карта', () => {
  const product = (patch: Partial<TcgplayerProduct>): TcgplayerProduct => ({
    id: 1,
    name: 'Vibrava',
    number: '065',
    total: '086',
    hp: 80,
    type: 'Dragon',
    ...patch,
  });

  it('разбирает товар поиска: номер и знаменатель, HP, вид карты; запечатанные товары — мимо', () => {
    expect(
      productFrom({ productId: 611787, productName: 'Vibrava', customAttributes: { number: '065/086', hp: '80', cardType: ['Dragon'] } }),
    ).toEqual({ id: 611787, name: 'Vibrava', number: '065', total: '086', hp: 80, type: 'Dragon' });
    expect(productFrom({ productId: 1, productName: 'Booster Box', sealed: true })).toBeNull();
    expect(productFrom({ productId: 2, productName: 'Dark Ivysaur', customAttributes: { number: '', hp: '60', cardType: ['Grass'] } })?.number).toBeNull();
    expect(tcgplayerImage(611787, 'high')).toBe('https://tcgplayer-cdn.tcgplayer.com/product/611787_in_1000x1000.jpg');
    expect(productBaseName('Vibrava - 010/019')).toBe('Vibrava');
    expect(productBaseName('Flygon ex (Delta Species)')).toBe('Flygon ex');
  });

  it('покемон: номер со знаменателем и HP; имя TCGdex у старых карт — машинный перевод, его не ждём', () => {
    const products = [product({ id: 1 }), product({ id: 2, number: '066', name: 'Flygon', hp: 100 })];
    expect(matchingProducts(products, { number: '65', total: '86', hp: 80, category: 'Pokemon', englishNames: [] }).map((item) => item.id)).toEqual([1]);
    // HP другой — чужая карта, даже под тем же номером
    expect(matchingProducts(products, { number: '065', total: '086', hp: 70, category: 'Pokemon', englishNames: [] })).toEqual([]);
    // Знаменатель другой — другой сет
    expect(matchingProducts(products, { number: '065', total: '090', hp: 80, category: 'Pokemon', englishNames: [] })).toEqual([]);
  });

  it('тренер в сете до BW: номер со знаменателем и вид карты; номер без второй приметы не годится', () => {
    const products = [product({ id: 3, number: '084', name: 'Cursed Stone', hp: null, type: 'Trainer - Stadium' })];
    const old = { number: '084', total: '086', hp: null, englishNames: [], trustNumbers: true };
    expect(matchingProducts(products, { ...old, category: 'Trainer' })).toHaveLength(1);
    expect(matchingProducts(products, { ...old, category: 'Energy' })).toEqual([]);
    expect(matchingProducts(products, { ...old, category: null })).toEqual([]);
  });

  it('новые сеты: номера секретных карт сдвинуты (S8 128 у TCGdex — энергия огня, у TCGplayer — травы), вида карты мало', () => {
    const products = [product({ id: 8, number: '128', total: '100', name: 'Grass Energy', hp: null, type: 'Energy' })];
    expect(matchingProducts(products, { number: '128', total: '100', hp: null, category: 'Energy', englishNames: [] })).toEqual([]);
    expect(matchingProducts(products, { number: '128', total: '100', hp: null, category: 'Energy', englishNames: ['Fire Energy'] })).toEqual([]);
    expect(matchingProducts(products, { number: '128', total: '100', hp: null, category: 'Energy', englishNames: ['Grass Energy'] })).toHaveLength(1);
  });

  it('сет TCGplayer по коду японского сета: название начинается с кода', () => {
    const sets = [
      { url: 's8b-vmax-climax', name: 'S8b: VMAX Climax' },
      { url: 's8-fusion-arts', name: 'S8: Fusion Arts' },
    ];
    expect(setUrlByCode(sets, 'S8')).toBe('s8-fusion-arts');
    expect(setUrlByCode(sets, 'S8b')).toBe('s8b-vmax-climax');
    expect(setUrlByCode(sets, 'S9')).toBeNull();
  });

  it('PMCG и neo без номеров: вид покемона в имени товара и HP', () => {
    const products = [
      product({ id: 4, number: null, total: null, name: 'Dark Ivysaur', hp: 60 }),
      product({ id: 5, number: null, total: null, name: 'Bulbasaur', hp: 40 }),
      product({ id: 6, number: null, total: null, name: 'Caterpie', hp: 40 }),
    ];
    expect(matchingProducts(products, { number: '001', total: '102', hp: 40, category: 'Pokemon', englishNames: ['Bulbasaur'] }).map((item) => item.id)).toEqual([5]);
    // Одного HP мало: покемонов с HP 40 в сете много
    expect(matchingProducts(products, { number: '001', total: '102', hp: 40, category: 'Pokemon', englishNames: [] })).toEqual([]);
  });

  it('карта вне TCGdex: номер со знаменателем как напечатаны и английское имя', () => {
    const products = [
      product({ id: 612915, name: 'Flygon', number: '011', total: '019', hp: 100 }),
      product({ id: 7, name: 'Vibrava - 010/019', number: '010', total: '019', hp: 70 }),
      product({ id: 587883, name: 'Dragonite ex', number: '134', total: 'SV-P', hp: 330 }),
    ];
    expect(matchingPrinted(products, { number: '011', total: '019', englishName: 'Flygon' }).map((item) => item.id)).toEqual([612915]);
    expect(matchingPrinted(products, { number: '011', total: '019', englishName: 'Vibrava' })).toEqual([]);
    expect(matchingPrinted(products, { number: '134', total: 'SV-P', englishName: 'Dragonite ex' }).map((item) => item.id)).toEqual([587883]);
  });
});

describe('официальная японская база', () => {
  it('выдача поиска: ID, имя, адрес картинки и папка', () => {
    expect(
      hitsFrom({ cardList: [{ cardID: '48494', cardThumbFile: '/assets/images/card_images/large/M2/048494_P_FURAIGON.jpg', cardNameViewText: 'フライゴン' }, { cardID: 'x' }] }),
    ).toEqual([{ id: '48494', name: 'フライゴン', image: 'https://www.pokemon-card.com/assets/images/card_images/large/M2/048494_P_FURAIGON.jpg', folder: 'M2' }]);
  });

  it('страница карты: имя, номер, знаменатель (у промо — код), знак сета, картинка', () => {
    const html = `<h1 class="Heading1 mt20">カイリューEX</h1>
      <img src="/assets/images/regulation_logo_1/SV-P.gif" class="img-regulation" alt="SV-P">
      <span>&nbsp;134&nbsp;/&nbsp;SV-P&nbsp;</span>
      <img class="fit" src="/assets/images/card_images/large/SV-P/044843_P_KAIRIXYUEX.jpg">`;
    expect(officialCardFrom('44843', html)).toEqual({
      id: '44843',
      name: 'カイリューEX',
      number: '134',
      total: 'SV-P',
      mark: 'SV-P',
      image: 'https://www.pokemon-card.com/assets/images/card_images/large/SV-P/044843_P_KAIRIXYUEX.jpg',
    });
    expect(officialCardFrom('1', '<h1 class="Heading1 mt20">x</h1>')).toBeNull();
  });

  it('папка картинки равна коду сета с SM и у промо; у DP–XY своя, сетов до DP на сайте нет', () => {
    expect(officialFolder('M2')).toBe('M2');
    expect(officialFolder('SV7a')).toBe('SV7a');
    expect(officialFolder('SM-P')).toBe('SMP');
    expect(officialFolder('SV-P')).toBe('SV-P');
    expect(officialFolder('BW6')).toBeNull();
    expect(beforeOfficial('PCG5')).toBe(true);
    expect(beforeOfficial('E3')).toBe(true);
    expect(beforeOfficial('PCG10')).toBe(false);
    expect(beforeOfficial('M7')).toBe(false);
  });
});

describe('сайты Pokémon Asia', () => {
  it('у каждого сайта свой адрес и своё имя файла скана', () => {
    expect(asiaImage('id', 19669)).toBe('https://asia.pokemon-card.com/id/card-img/id00019669.png');
    expect(asiaImage('th', 6099)).toBe('https://asia.pokemon-card.com/th/card-img/th00006099.png');
    expect(asiaRegionOf('zh-tw')).toBe('tw');
    expect(asiaRegionOf('th')).toBe('th');
    expect(asiaRegionOf('ja')).toBeNull();
  });

  it('страница индонезийской карты разбирается так же, как тайваньской', () => {
    const html = `<h1 class="pageHeader cardDetail"><span class="evolveMarker">Basic</span> Pikachu </h1>
      <span class="collectorNumber">
                        023/130
                    </span>
      <a href="/id/card-search/list/?expansionCodes=MA6">Booster Pack</a>`;
    expect(asiaCardFrom('id', 19669, html)).toMatchObject({
      detailId: 19669,
      name: 'Pikachu',
      number: '023',
      total: '130',
      setCode: 'MA6',
      image: asiaImage('id', 19669),
    });
    expect(detailIdsFrom('<a href="/th/card-search/detail/6099/"></a><a href="/tw/card-search/detail/1/">', 'th')).toEqual([6099]);
  });
});
