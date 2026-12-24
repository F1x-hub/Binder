import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatCardPrice } from '@/lib/format';
import { energyName, findPrice, groupPrice, inDollars, priceCardOfView, productForVersion, withFound } from '@/lib/price-finder';
import { isMarketPrice } from '@/lib/price-refresh';
import { matchingOffers, parseHareruya2Prices, parseYuyutei } from '@/lib/shop-prices';
import { mechanicOf, parseSpecies } from '@/lib/species-names';
import { quotesFrom, salesFrom } from '@/lib/tcgcsv';
import { setUrlsLike } from '@/lib/tcgplayer';
import { scanPriceCard } from '@/scan/useScan';

// Куски ответов источников 23 ноября 2026
const hareruya = (title: string, price: string, sold = false) =>
  `<h3 class="card__heading h5" id="title--9013989966144" > ${title} </h3> <div class="card-information"><div class="PriceInventoryBlock"> <div class=" price ${sold ? 'price--sold-out' : ''} "> <div class="price__container"><div class="price__regular"> <span class="price_label">販売価格:</span> <span class="figure">¥${price}</span> </div></div></div></div></div>`;

describe('цены TCGCSV и истории продаж', () => {
  it('у товара цены по печатям, пустые строки отброшены', () => {
    const quotes = quotesFrom([
      { productId: 611291, lowPrice: 1.25, midPrice: 2, marketPrice: 1.65, subTypeName: '1st Edition' },
      { productId: 611291, lowPrice: 4, midPrice: 4, marketPrice: null, subTypeName: 'Unlimited' },
      { productId: 1, lowPrice: null, midPrice: null, marketPrice: null, subTypeName: 'Normal' },
    ]);
    expect(quotes[611291]).toEqual([
      { printing: '1st Edition', market: 1.65, mid: 2, low: 1.25 },
      { printing: 'Unlimited', market: null, mid: 4, low: 4 },
    ]);
    expect(quotes[1]).toBeUndefined();
  });

  it('история: нули — не цена, печать без цен отброшена', () => {
    const sales = salesFrom({
      result: [
        {
          variant: '1st Edition Holofoil',
          condition: 'Lightly Played',
          totalQuantitySold: '3',
          buckets: [
            { marketPrice: '8.8', bucketStartDate: '2026-11-23' },
            { marketPrice: '0', bucketStartDate: '2026-11-16' },
          ],
        },
        { variant: '1st Edition Holofoil', condition: 'Near Mint', totalQuantitySold: '1', buckets: [{ marketPrice: '0', bucketStartDate: '2026-11-23' }] },
      ],
    });
    expect(sales).toEqual([{ printing: '1st Edition Holofoil', condition: 'Lightly Played', sold: 3, points: [{ day: '2026-11-23', price: 8.8 }] }]);
  });
});

describe('цены японских магазинов', () => {
  const html = [
    hareruya('ナックラーδ-デルタ種:1ED(C){超}〈035/068〉[P9]', '600'),
    hareruya('ナックラーδ-デルタ種:再販(C){超}〈035/068〉[P9]', '500', true),
    hareruya('フライゴン(D){無}〈011/019〉[ADS-2f]', '8,000', true),
    hareruya('フライゴン(PROMO){ポケモン}〈033/ADV-P〉[AD-P]', '6,000', true),
    hareruya('ポケナビ:フライゴン(D){トレーナー}〈015/019〉[ADS-2f]', '200'),
    hareruya('ナッシー:ミラー(U){超}〈033/068〉[S11a-M]', '100'),
  ].join('\n');
  const offers = parseHareruya2Prices(html);

  it('Hareruya2: имя, номер, издание, цена и распродано', () => {
    expect(offers).toHaveLength(6);
    expect(offers[0]).toMatchObject({ name: 'ナックラー', delta: true, number: '035', total: '068', jpy: 600, edition: 'first', soldOut: false });
    expect(offers[1]).toMatchObject({ edition: 'unlimited', soldOut: true, jpy: 500 });
    expect(offers[4]).toMatchObject({ name: 'ポケナビ', number: '015' });
    expect(offers[5]).toMatchObject({ name: 'ナッシー', mirror: true });
  });

  it('предложение нужного издания — первым, чужой номер и чужая карта не подходят', () => {
    const wanted = { name: 'ナックラー δ-デルタ種', number: '35', total: '68', mirror: false };
    expect(matchingOffers(offers, { ...wanted, edition: 'first' })[0]!.jpy).toBe(600);
    expect(matchingOffers(offers, { ...wanted, edition: 'unlimited' })[0]!.jpy).toBe(500);
    expect(matchingOffers(offers, { name: 'フライゴン', number: '033', total: 'ADV-P', edition: null, mirror: false })).toMatchObject([{ jpy: 6000 }]);
    expect(matchingOffers(offers, { name: 'フライゴン', number: '015', total: '019', edition: null, mirror: false })).toEqual([]);
    expect(matchingOffers(offers, { name: 'ナッシー', number: '033', total: '068', edition: null, mirror: false })).toEqual([]);
  });

  it('Yuyu-tei: номер, имя и цена', () => {
    const tile =
      '<div class="card-product position-relative mt-4 sold-out "><img src="x.jpg" alt="111/095 HR フライゴンGX" class="card img-fluid"/></div> </a> <span class="d-block">111/095</span> <strong class="d-block text-end "> 1,980 円 </strong>';
    expect(parseYuyutei(tile)).toMatchObject([{ shop: 'Yuyu-tei', name: 'フライゴンGX', number: '111', total: '095', jpy: 1980, soldOut: true, edition: null }]);
  });
});

describe('сеты TCGplayer по неточному коду', () => {
  const sets = [
    { url: 'bw1-black', name: 'BW1: Black Collection' },
    { url: 'bw1-white', name: 'BW1: White Collection' },
    { url: 'xy8-bb', name: 'XY8-Bb: Blue Shock' },
    { url: 'xy8-br', name: 'XY8-Br: Red Flash' },
    { url: 'xy-bx', name: 'XY-Bx: Collection X' },
    { url: 'sm5+', name: 'SM5+: Ultra Force' },
    { url: 'sm3n', name: 'SM3N: Darkness that Consumes Light' },
    { url: 'sm1+', name: 'SM1+: Sun & Moon' },
  ];
  it('половины сетов BW и XY и корейские коды', () => {
    expect(setUrlsLike(sets, 'BW1a')).toEqual(['bw1-black', 'bw1-white']);
    expect(setUrlsLike(sets, 'bw1w')).toEqual(['bw1-black', 'bw1-white']);
    expect(setUrlsLike(sets, 'XY8b')).toEqual(['xy8-bb', 'xy8-br']);
    expect(setUrlsLike(sets, 'XY1a')).toEqual(['xy-bx']);
    expect(setUrlsLike(sets, 'sm3n')).toEqual(['sm3n']);
    expect(setUrlsLike(sets, 'sm5plus')).toEqual(['sm5+']);
    expect(setUrlsLike(sets, 'neo1')).toEqual([]);
  });
});

describe('английские имена азиатских карт', () => {
  it('таблица видов: длинное имя раньше короткого', () => {
    const table = parseSpecies('pokemon_species_id,local_language_id,name,genus\n150,9,Mewtwo,x\n150,4,超夢,x\n151,9,Mew,x\n151,4,夢幻,x\n328,9,Trapinch,x\n328,3,톱치,x\n');
    expect(table['4']).toEqual([
      ['超夢', 'Mewtwo'],
      ['夢幻', 'Mew'],
    ]);
    expect(table['3']).toEqual([['톱치', 'Trapinch']]);
  });

  it('механика в конце имени', () => {
    expect(mechanicOf('超夢V-UNION')).toBe('V-UNION');
    expect(mechanicOf('피카츄 VMAX')).toBe('VMAX');
    expect(mechanicOf('皮卡丘ex')).toBe('ex');
    expect(mechanicOf('路卡利歐')).toBeNull();
  });

  it('базовая энергия на разных языках', () => {
    expect(energyName('基本斗能量')).toBe('Fighting Energy');
    expect(energyName('基本鋼エネルギー')).toBe('Metal Energy');
    expect(energyName('기본 불꽃 에너지')).toBe('Fire Energy');
    expect(energyName('能量回收')).toBeNull();
  });
});

describe('найденная цена', () => {
  const found = (kind: 'market' | 'shop') => ({ usd: 9, kind, note: 'откуда', productId: 5 });

  it('доллары TCGdex и JustTCG остаются, пустое место занимает найденная', () => {
    expect(withFound({ u: 5, e: null }, found('market'))).toEqual({ u: 5, e: null });
    expect(withFound(null, found('shop'))).toEqual({ u: 9, e: null, from: { kind: 'shop', note: 'откуда', productId: 5 } });
    expect(withFound(null, null)).toBeNull();
  });

  it('евро Cardmarket ориентир не заменяет, рынок TCGplayer — дополняет', () => {
    expect(withFound({ u: null, e: 2 }, found('shop'))).toEqual({ u: null, e: 2 });
    expect(withFound({ u: null, e: 2 }, found('market'))).toMatchObject({ u: 9, e: 2 });
  });

  it('евро Cardmarket пересчитываются в доллары, но уступают рынку TCGplayer', () => {
    expect(inDollars({ u: null, e: 2 }, 1.15)).toMatchObject({ u: 2.3, e: 2, from: { kind: 'market', rate: 1.15 } });
    expect(inDollars({ u: 5, e: 2 }, 1.15)).toEqual({ u: 5, e: 2 });
    expect(inDollars({ u: null, e: 2 }, null)).toEqual({ u: null, e: 2 });
    expect(inDollars({ u: null, e: 0.001 }, 1.15)!.u).toBe(0.01);
    expect(withFound({ u: null, e: 2 }, null, false, 1.15)).toMatchObject({ u: 2.3 });
    expect(withFound({ u: null, e: 2 }, found('shop'), false, 1.15)).toMatchObject({ u: 2.3, from: { rate: 1.15 } });
    expect(withFound({ u: null, e: 2 }, found('market'), false, 1.15)).toMatchObject({ u: 9, from: { productId: 5 } });
    expect(formatCardPrice(inDollars({ u: null, e: 1117 }, 1.15))).toBe('$1,284.55');
  });

  it('ориентир помечен «≈», рыночная цена — нет', () => {
    const shop = withFound(null, found('shop'));
    expect(formatCardPrice(shop)).toMatch(/^≈\s/);
    expect(isMarketPrice(shop)).toBe(false);
    expect(formatCardPrice(withFound(null, found('market')))).not.toMatch(/≈/);
    expect(formatCardPrice({ u: 5, e: null })).not.toMatch(/≈/);
  });

  it('узор — отдельный товар, обычная карта — товар без пометки', () => {
    const product = (id: number, name: string) => ({ id, name, number: '025', total: '165', hp: 60, type: null });
    const list = [product(1, 'Pikachu (Master Ball Pattern)'), product(2, 'Pikachu'), product(3, 'Pikachu (Poke Ball Pattern)')];
    expect(productForVersion(list, null)!.id).toBe(2);
    expect(productForVersion(list, 'masterball')!.id).toBe(1);
    expect(productForVersion(list, 'pokeball')!.id).toBe(3);
    expect(productForVersion([list[1]!], 'masterball')).toBeNull();
  });
});

describe('что ищется', () => {
  it('сканер: печать TCGplayer — с её номером и напечатанным именем', () => {
    const card = scanPriceCard(
      {
        detected: { name: 'フライゴン', englishName: 'Flygon', number: '13', total: '70', setCode: null, language: 'ja', holo: true, box: null, confidence: 0.4 },
        pick: {
          cardId: 'tp:613602', setId: 'ADV-P', name: 'Flygon', englishName: 'Flygon', localId: '033', setName: 'ADV-P Promotional cards', printedTotal: null,
          setCode: 'ADV-P', releaseDate: null, lang: 'ja', approximate: false, source: 'tcgplayer', score: 0.6,
        },
      },
      { variant: 'holo', version: null },
    );
    expect(card).toMatchObject({ lang: 'ja', catalog: null, name: 'フライゴン', englishName: 'Flygon', number: '033', total: 'ADV-P', set: 'ADV-P', productId: 613602, variant: 'holo' });
  });

  it('альбом: похожая карта ищется как английская', () => {
    const view = {
      lang: 'other', catalog: 'en', cardId: 'sv03-125', setId: 'sv03', localId: '125', name: 'Charizard ex', englishName: null, printed: null,
      printedTotal: 197, setName: 'Obsidian Flames', approximate: true, limitless: null, variant: 'holo',
    } as const;
    expect(priceCardOfView(view)).toMatchObject({ lang: 'en', cardId: 'sv03-125', number: '125' });
  });
});

describe('цена по товару из списка карт', () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (results: unknown[]) => vi.fn(async (_url: string) => ({ ok: true, status: 200, json: async () => ({ results }) }));
  const row = (productId: number, subTypeName: string, marketPrice: number | null) => ({ productId, subTypeName, marketPrice, midPrice: null, lowPrice: 1 });
  const wanted = { lang: 'ja' as const, catalog: 'ja' as const, cardId: 'PCG5-065', set: 'PCG5', number: '065', name: 'ビブラーバ', englishName: 'Vibrava' };

  it('один запрос на все карты сета, у издания — своя цена', async () => {
    const fetch = answer([row(1, '1st Edition', 9), row(1, 'Unlimited', 4), row(2, 'Holofoil', 30)]);
    vi.stubGlobal('fetch', fetch);
    const product = { productId: 1, groupId: 990001, category: 85 as const };
    const [first, unlimited, other] = await Promise.all([
      groupPrice({ ...wanted, ...product, version: 'first' }),
      groupPrice({ ...wanted, ...product, version: 'unlimited' }),
      groupPrice({ ...wanted, ...product, productId: 2, variant: 'holo' }),
    ]);
    expect([first?.usd, unlimited?.usd, other?.usd]).toEqual([9, 4, 30]);
    expect(first).toMatchObject({ kind: 'market', productId: 1 });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]![0]).toBe('https://tcgcsv.com/tcgplayer/85/990001/prices');
  });

  it('у корейской карты это цена японской пары, и так и написано', async () => {
    vi.stubGlobal('fetch', answer([row(1, 'Normal', 9)]));
    const found = await groupPrice({ ...wanted, lang: 'ko', catalog: 'ko', productId: 1, groupId: 990002, category: 85 });
    expect(found).toMatchObject({ usd: 9, kind: 'pair', note: 'цена японской карты (TCGplayer, рыночная цена)' });
  });

  it('у карты для КНР — цена японской печати с тем же рисунком, а нет продаж — её предложение, а не похожая карта', async () => {
    const card = {
      lang: 'zh-cn', catalog: 'zh-cn', cardId: '30thSCZSLH-028', set: '30thSCZSLH', number: '028', name: '太阳伊布ex', englishName: 'Espeon ex', productId: 7, category: 85,
    } as const;
    vi.stubGlobal('fetch', answer([row(7, 'Holofoil', 34.6)]));
    expect(await groupPrice({ ...card, groupId: 990004 })).toMatchObject({ usd: 34.6, kind: 'pair', note: 'цена японской карты (TCGplayer, рыночная цена)', productId: 7 });
    const fetch = answer([row(7, 'Holofoil', null)]);
    vi.stubGlobal('fetch', fetch);
    expect(await findPrice({ ...card, groupId: 990005 })).toMatchObject({ usd: 1, kind: 'pair', productId: 7 });
    expect(fetch.mock.calls.map(([url]) => new URL(url).host)).toEqual(['tcgcsv.com', 'infinite-api.tcgplayer.com']);
  });

  it('нет рыночной цены, товара или версия — отдельный товар (узор): решает обычный поиск', async () => {
    vi.stubGlobal('fetch', answer([row(1, 'Normal', null)]));
    expect(await groupPrice({ ...wanted, productId: 1, groupId: 990003, category: 85 })).toBeNull();
    expect(await groupPrice(wanted)).toBeNull();
    expect(await groupPrice({ ...wanted, productId: 1, groupId: 990003, category: 85, version: 'masterball' })).toBeNull();
  });
});
