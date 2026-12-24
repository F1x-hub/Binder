import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { albumCard } from '@/lib/atlas/album';
import { VARIANT_FIRST, VARIANT_HOLO, VARIANT_NORMAL, VARIANT_REVERSE } from '@/lib/atlas/format';
import { placeOf } from '@/lib/atlas/listed';
import { atlasNow, openAtlas, setAtlasReader } from '@/lib/atlas/load';
import { viewNumber } from '@/lib/card-number';
import { setKey, type OwnedCard } from '@/lib/collection';
import { catalogFor, catalogIdOf, type CardLanguage, type TcgdexLanguage } from '@/lib/languages';
import { setCountText } from '@/lib/library-filters';
import {
  coverOf,
  fromAddress,
  listedHref,
  listedSet,
  newListCard,
  ownedInList,
  ownedPlaces,
  recordFor,
  sameNumbering,
  setCards,
  setCount,
  setHref,
  setsByYear,
  usualLanguage,
  usualList,
  usualVariant,
} from '@/lib/set-cards';
import { readAtlas } from '../atlas';

const LISTS = ['en', 'ja', 'ko', 'zh-tw', 'zh-cn', 'id', 'th'] as const satisfies readonly TcgdexLanguage[];

beforeAll(async () => {
  setAtlasReader(readAtlas);
  await Promise.all(LISTS.map(openAtlas));
});
afterAll(() => setAtlasReader(() => Promise.reject(new Error('списка нет'))));

const cardsOf = (key: string) => {
  const { atlas, set } = listedSet(key)!;
  return setCards(atlas, set);
};

describe('карты сета из списка', () => {
  it('сет — по ключу группы альбома, а у карты вне списка — по коду, который на ней напечатан', () => {
    expect(listedSet('ja:SV2a')?.atlas.lang).toBe('ja');
    expect(listedSet('zh-tw:SV2a')?.atlas.lang).toBe('zh-tw');
    expect(listedSet('x:id:MA1')?.set.id).toBe('MA1');
    expect(listedSet('x:ja:sv2A')?.set.id).toBe('SV2a');
    expect(listedSet('x:fr:MEP')?.set).toMatchObject({ code: 'MEP' });
    for (const key of [null, 'ja:НЕТ', 'x:ja:ABC', 'x:other:SV2a', 'x:ja:']) expect(listedSet(key)).toBeNull();
  });

  it('китайские промо 30th-P с фото владельца: набор из двух карт, номер с кодом промо', () => {
    expect(cardsOf('zh-cn:30thSCZSLH').map((card) => [viewNumber(card), card.name, card.englishName])).toEqual([
      ['028/30th-P', '太阳伊布ex', 'Espeon ex'],
      ['029/30th-P', '月亮伊布ex', 'Umbreon ex'],
    ]);
  });

  it('карты идут по порядку, ни одной копии у них нет, и собираются они один раз', () => {
    const cards = cardsOf('ja:PCG5');
    expect(cards.slice(0, 3).map((card) => card.localId)).toEqual(['001', '002', '003']);
    expect(cards.every((card) => card.count === 0 && card.addedAt === null && card.price === null)).toBe(true);
    expect(cardsOf('ja:PCG5')).toBe(cards);
  });

  it('номер — как на карте: с числом карт, с кодом промо, а не напечатанный — без номера', () => {
    const byId = (key: string, id: string) => cardsOf(key).find((card) => card.listed === id)!;
    expect(viewNumber(byId('ja:PCG5', 'PCG5-065'))).toBe('065/086');
    expect(viewNumber(byId('en:sv03', 'sv03-125'))).toBe('125/197');
    // Промо, на котором вместо номера только код, и последняя карта сета
    expect(cardsOf('ja:SV-P').map(viewNumber)).toContain('SV-P');
    expect(cardsOf('ja:SV-P').map(viewNumber)).not.toContain('SV-P/SV-P');
    expect(cardsOf('en:sv03.5').map(viewNumber)).toContain('165/165');
  });

  // Карта со страницы сета после «+» ложится в этот же сет и узнаётся как та же карта списка
  it.each(LISTS)('%s: каждая карта каждого сета — в своей группе и на своём месте', async (lang) => {
    const atlas = (await openAtlas(lang))!;
    const wrong: string[] = [];
    for (const set of atlas.sets) {
      const key = `${lang}:${set.id}`;
      setCards(atlas, set).forEach((card, at) => {
        if (setKey(card) !== key) wrong.push(`${card.docId} в ${setKey(card)}, а не в ${key}`);
        const { listed: _known, ...record } = card;
        if (at % 7 === 0 && placeOf(record)?.index !== set.from + at) wrong.push(`${card.docId} не находится`);
      });
    }
    expect(wrong.slice(0, 10)).toEqual([]);
  });
});

/** Запись альбома, какой её сделал бы «+» у карты списка. */
function record(lang: TcgdexLanguage, id: string, own: CardLanguage = lang, more: Partial<OwnedCard> = {}): OwnedCard {
  const atlas = atlasNow(lang)!;
  const { docId, setId, printed = null } = albumCard(atlas, atlas.find(id), own);
  const catalog = printed ? null : catalogFor(own).tcgdex;
  return { docId, setId, lang: own, printed, catalog, cardId: catalog && catalogIdOf(docId, own), count: 1, addedAt: null, updatedAt: null, ...more };
}

describe('адреса страниц', () => {
  it('у каждого сета и каждой карты адрес свой, и маршрутизатор, который раскодирует его дважды, его не портит', () => {
    const wrong: string[] = [];
    const check = (href: string, page: string, lang: string, id: string) => {
      const [, first, language, last, ...rest] = href.split('/');
      const decoded = decodeURIComponent(decodeURIComponent(last!));
      if (first !== page || rest.length > 0 || decoded !== last || fromAddress({ lang: language, id: decoded })?.id !== id || language !== lang) wrong.push(href);
    };
    for (const lang of LISTS) {
      const atlas = atlasNow(lang)!;
      const seen = new Set<string>();
      for (const set of atlas.sets) check(setHref(atlas, set), 'set', lang, set.id);
      for (let i = 0; i < atlas.size; i++) {
        const href = listedHref(lang, atlas.idOf(i));
        if (seen.has(href)) wrong.push(`${href} — у двух карт`);
        seen.add(href);
        check(href, 'catalog', lang, atlas.idOf(i));
      }
    }
    expect(wrong.slice(0, 10)).toEqual([]);
  });

  it('чужой адрес', () => {
    expect(fromAddress({ lang: 'fr', id: 'sv08' })).toBeNull();
    expect(fromAddress({ lang: 'ja' })).toBeNull();
  });
});

describe('что из сета есть в альбоме', () => {
  const setOf = (lang: TcgdexLanguage, id: string) => atlasNow(lang)!.set(id)!;

  it('запись находит свою карту в списке своего языка: французская — в английском', () => {
    const album = [record('en', 'sv08-057'), record('en', 'sv08-057', 'fr'), record('ja', 'SV2a-025')];
    const en = atlasNow('en')!;
    expect(ownedInList(en, album).map((card) => card.docId)).toEqual(['sv08-057', 'sv08-057_fr']);
    expect(ownedInList(atlasNow('ja')!, album).map((card) => card.docId)).toEqual(['SV2a-025_ja']);
    // Две записи — одна карта сета
    expect([...ownedPlaces(en, album)]).toEqual([[setOf('en', 'sv08').index, [en.find('sv08-057')]]]);
  });

  it('счёт: карты сверх числа на карте — отдельно, а у набора без числа считаются все карты списка', () => {
    const en = atlasNow('en')!;
    const at = (...ids: string[]) => ids.map((id) => en.find(id));
    expect(setCount(en, setOf('en', 'sv08'), at('sv08-001', 'sv08-057', 'sv08-238'))).toEqual({ owned: 2, total: 191, secret: 1 });
    const cn = atlasNow('zh-cn')!;
    const promo = setOf('zh-cn', '30thSCZSLH');
    expect(setCount(cn, promo, [promo.from])).toEqual({ owned: 1, total: 2, secret: 0 });
    // Номера 028 и 029 больше числа карт набора, но секретных среди них нет
    expect(setCountText(setCount(cn, promo, [promo.from, promo.from + 1]))).toBe('2 из 2 карт');
  });

  it('у набора одной нумерации 30th-P — остальные шесть, у обычного сета таких нет', () => {
    const cn = atlasNow('zh-cn')!;
    const others = sameNumbering(cn, setOf('zh-cn', '30thSCZSLH'));
    expect(others.map(({ id }) => id).sort()).toEqual(['30th-P-01', '30th-P-02', '30th-P-03', '30thC_Pikachu', '30thKPZSTTZ1', '30thKPZSTTZ2']);
    // Вместе с двумя картами набора это вся нумерация 001–033
    const numbers = [setOf('zh-cn', '30thSCZSLH'), ...others].flatMap((set) => cn.numbers.slice(set.from, set.to).map(Number));
    expect(numbers.sort((a, b) => a - b)).toEqual(Array.from({ length: 33 }, (_, i) => i + 1));
    expect(sameNumbering(atlasNow('en')!, setOf('en', 'sv08'))).toEqual([]);
  });

  it('на обложке сета — карта со сканом', () => {
    const en = atlasNow('en')!;
    const cover = coverOf(en, setOf('en', 'sv08'));
    expect(en.card(cover).set.id).toBe('sv08');
    expect(en.data.cards.scans[cover] || en.data.cards.path[cover]).toBeTruthy();
  });
});

describe('«+» без скана', () => {
  it.each([
    [VARIANT_NORMAL | VARIANT_REVERSE, null],
    [VARIANT_NORMAL | VARIANT_HOLO | VARIANT_REVERSE, null],
    [VARIANT_HOLO, 'holo'],
    [VARIANT_HOLO | VARIANT_REVERSE, 'holo'],
    [VARIANT_HOLO | VARIANT_FIRST, 'holo'],
    [VARIANT_REVERSE, 'reverse'],
    [VARIANT_FIRST, null],
    [0, null],
  ])('печати %i → %s', (bits, variant) => expect(usualVariant(bits)).toBe(variant));

  it('новая карта — с ID, языком и печатью, какой она бывает', () => {
    const en = atlasNow('en')!;
    expect(newListCard(en, en.find('sv08-057'), 'en')).toEqual({ docId: 'sv08-057', setId: 'sv08', lang: 'en', variant: 'holo' });
    expect(newListCard(en, en.find('sv08-001'), 'de')).toEqual({ docId: 'sv08-001_de', setId: 'sv08', lang: 'de' });
  });

  it('работает с записью на выбранном языке, а из двух версий — с той, что под обычным ID', () => {
    const first = record('ja', 'PCG5-065', 'ja', { docId: 'PCG5-065_ja__first' });
    const usual = record('ja', 'PCG5-065');
    expect(recordFor([first, usual], 'ja')).toBe(usual);
    expect(recordFor([first], 'ja')).toBe(first);
    expect(recordFor([record('en', 'sv08-057')], 'fr')).toBeNull();
  });

  it('язык — какой у человека чаще: в этом сете, потом во всём альбоме; у остальных списков он один', () => {
    const en = atlasNow('en')!;
    const german = [record('en', 'sv08-001', 'de'), record('en', 'sv08-002', 'de')];
    const album = [...german, record('en', 'sv03-125', 'fr'), record('en', 'sv03-125', 'fr'), record('en', 'sv03-125', 'fr'), record('ja', 'SV2a-025')];
    expect(usualLanguage(en, german, album)).toBe('de');
    expect(usualLanguage(en, [], album)).toBe('fr');
    expect(usualLanguage(en, [], [record('en', 'sv08-001', 'other')])).toBe('en');
    expect(usualLanguage(atlasNow('ja')!, [], album)).toBe('ja');
  });
});

describe('каталог сетов', () => {
  it('открывается на языке, карт на котором больше', () => {
    expect(usualList([record('ja', 'SV2a-025'), record('ja', 'SV2a-006'), record('en', 'sv08-057')])).toBe('ja');
    expect(usualList([record('en', 'sv08-057', 'fr'), record('en', 'sv08-001', 'other')])).toBe('en');
    expect(usualList([])).toBe('en');
  });

  it.each(LISTS)('%s: сеты по годам, новые первыми, без даты — в конце, и ни один не потерян', (lang) => {
    const atlas = atlasNow(lang)!;
    const groups = setsByYear(atlas);
    expect(groups.flatMap(({ sets }) => sets)).toHaveLength(atlas.sets.length);
    const years = groups.map(({ year }) => year);
    expect(years.slice(0, -1).every((year) => year !== null)).toBe(true);
    const known = years.filter((year) => year !== null);
    expect(known).toEqual([...known].sort().reverse());
  });

  it('сборники TCGplayer — после настоящих сетов года', () => {
    const en = atlasNow('en')!;
    for (const { sets } of setsByYear(en)) {
      const mixed = sets.map((set) => en.sourceOf(set.from) === 'tcgplayer');
      expect(mixed.indexOf(true) === -1 || mixed.lastIndexOf(false) < mixed.indexOf(true)).toBe(true);
    }
  });
});
