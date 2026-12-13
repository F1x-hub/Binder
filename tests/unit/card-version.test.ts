import { describe, expect, it } from 'vitest';
import {
  FIRST,
  UNLIMITED,
  finishLabel,
  knownVersions,
  mayHaveEdition,
  parseVersionKey,
  pickPrintingName,
  versionChoices,
  versionKey,
  versionLabel,
  versionOptions,
} from '@/lib/card-version';
import { ownedFromDoc, versionedDocId, type NewCard } from '@/lib/collection';
import { parseEdition } from '@/lib/deepseek';
import { pickPrice } from '@/lib/justtcg';
import { albumDocId, baseDocId, catalogIdOf } from '@/lib/languages';
import type { Candidate, DetectedCard } from '@/lib/matching';
import { stretchContrast } from '@/lib/photo';
import { priceFromCard, versionPrice } from '@/lib/price-refresh';
import { needsVersionPrice } from '@/lib/prices';
import type { CardDetail, DetailedVariant } from '@/lib/tcgdex';
import { printContextOf, scanPrint, toNewCard } from '@/scan/useScan';

// Ответы TCGdex 23 ноября 2026, сокращённые до нужного
const both = { '1st-edition-holofoil': { marketPrice: 149.23 }, 'unlimited-holofoil': { marketPrice: 38.39 } };
const jungleVariants: DetailedVariant[] = [
  { type: 'holo', size: 'standard', pricing: { tcgplayer: both } },
  { type: 'holo', size: 'standard', stamp: ['1st-edition'], pricing: { tcgplayer: both } },
  { type: 'holo', size: 'standard', stamp: ['pre-release'], pricing: { tcgplayer: null, cardmarket: { trend: 527.9 } } },
];
const jungle = {
  variants: { holo: true, normal: false },
  pricing: { tcgplayer: both, cardmarket: { trend: 14.44 } },
  variants_detailed: jungleVariants,
};
const plain = { normal: { marketPrice: 0.06 }, 'reverse-holofoil': { marketPrice: 0.12 } };
const exeggcuteVariants: DetailedVariant[] = [
  { type: 'normal', size: 'standard', pricing: { tcgplayer: plain } },
  { type: 'reverse', size: 'standard', pricing: { tcgplayer: plain } },
  { type: 'reverse', size: 'standard', foil: 'masterball', pricing: { tcgplayer: { holofoil: { marketPrice: 0.97 } } } },
];
const exeggcute = { pricing: { tcgplayer: plain }, variants_detailed: exeggcuteVariants };
const vibravaVariants: DetailedVariant[] = [
  { type: 'normal', subtype: 'unlimited', size: 'standard' },
  { type: 'normal', stamp: ['1st edition'], size: 'standard' },
];
const vibrava = { variants_detailed: vibravaVariants };

describe('версии карты', () => {
  it('обычная копия рядом с первым изданием — Unlimited, штамп и узор — отдельные версии', () => {
    expect(knownVersions(jungle)).toEqual([
      { variant: 'holo', version: UNLIMITED },
      { variant: 'holo', version: FIRST },
      { variant: 'holo', version: 'pre-release' },
    ]);
    expect(knownVersions(exeggcute).map((item) => item.version)).toEqual([null, null, 'masterball']);
  });

  it('метка первого издания понимается в любом написании TCGdex', () => {
    for (const stamp of ['1st-edition', '1st edition', '1st Edition']) {
      expect(knownVersions({ variants_detailed: [{ type: 'normal', stamp: [stamp] }] })).toEqual([{ variant: 'normal', version: FIRST }]);
    }
  });

  it('первое издание Base Set — тоже без тени, это одна версия', () => {
    const variants: DetailedVariant[] = [
      { type: 'holo', subtype: 'shadowless', stamp: ['1st-edition'] },
      { type: 'holo', subtype: 'shadowless' },
    ];
    expect(knownVersions({ variants_detailed: variants })).toEqual([
      { variant: 'holo', version: FIRST },
      { variant: 'holo', version: 'shadowless' },
    ]);
  });

  it('подписи', () => {
    expect(finishLabel('holo', FIRST)).toBe('Голо, 1-е издание');
    expect(finishLabel('reverse', 'masterball')).toBe('Реверс, узор Master Ball');
    expect(finishLabel(undefined, undefined)).toBe('Обычная');
    expect(versionLabel('set-logo.staff')).toBe('штамп с логотипом сета, штамп Staff');
    expect(versionLabel('build-a-bear')).toBe('штамп Build A Bear');
  });

  it('ключ выбора туда и обратно', () => {
    expect(parseVersionKey(versionKey('holo', FIRST))).toEqual({ variant: 'holo', version: FIRST });
    expect(parseVersionKey(versionKey(undefined, undefined))).toEqual({ variant: 'normal', version: null });
  });
});

describe('у каких карт бывает первое издание', () => {
  const ja = (setId: string | null, extra = {}) => mayHaveEdition({ lang: 'ja', catalog: 'ja', setId, ...extra });

  it('японские сеты от VS (2001) до CP6 (2016)', () => {
    for (const id of ['VS1', 'web1', 'E1', 'E5', 'ADV1', 'PCG5', 'PCG10', 'L1a', 'LL', 'BW1b', 'BW8a', 'SC', 'EBB', 'XY1a', 'XY11b', 'CP1', 'CP6']) {
      expect(ja(id), id).toBe(true);
    }
  });

  it('не бывает у более старых, современных, промо и энергии', () => {
    for (const id of ['PMCG1', 'neo1', 'SM1S', 'SM12a', 'S8b', 'SV2a', 'SV7a', 'M2', 'M2a', 'BW-P', 'XY-P', 'SV-P', 'SMP2']) {
      expect(ja(id), id).toBe(false);
    }
    expect(ja('PCG5', { category: 'Energy' })).toBe(false);
  });

  it('японская карта вне базы: без кода сета — может, с кодом современного сета или промо — нет', () => {
    expect(mayHaveEdition({ lang: 'ja', catalog: null, setId: null })).toBe(true);
    expect(mayHaveEdition({ lang: 'ja', catalog: null, setId: 'MBG' })).toBe(false);
    expect(mayHaveEdition({ lang: 'ja', catalog: null, setId: null, promo: true })).toBe(false);
  });

  it('печати товара TCGplayer решают сразу', () => {
    const deck = { lang: 'ja' as const, catalog: null, setId: null };
    expect(mayHaveEdition({ ...deck, printings: ['1st Edition Holofoil', 'Unlimited Holofoil'] })).toBe(true);
    expect(mayHaveEdition({ ...deck, printings: ['Holofoil'] })).toBe(false);
  });

  it('английские сеты Wizards, кроме Base Set 2, и их европейские издания', () => {
    for (const setId of ['base1', 'base2', 'base3', 'base5', 'gym1', 'neo4']) expect(mayHaveEdition({ lang: 'en', catalog: 'en', setId })).toBe(true);
    for (const setId of ['base4', 'base6', 'ecard1', 'ex1', 'sv03']) expect(mayHaveEdition({ lang: 'en', catalog: 'en', setId })).toBe(false);
    expect(mayHaveEdition({ lang: 'de', catalog: 'en', setId: 'base2' })).toBe(true);
    expect(mayHaveEdition({ lang: 'zh-tw', catalog: 'zh-tw', setId: 'SV2a' })).toBe(false);
  });
});

describe('выбор версии', () => {
  it('TCGdex знает версии — только они; не знает издания у карты той эпохи — добавляются оба', () => {
    expect(versionOptions(vibrava, { lang: 'ja', catalog: 'ja', setId: 'PCG5' })).toEqual([
      { variant: 'normal', version: FIRST },
      { variant: 'normal', version: UNLIMITED },
    ]);
    expect(versionOptions({ variants_detailed: [{ type: 'holo' }] }, { lang: 'ja', catalog: 'ja', setId: 'XY8a' })).toEqual([
      { variant: 'holo', version: FIRST },
      { variant: 'holo', version: UNLIMITED },
    ]);
  });

  it('карта TCGplayer: печати товара', () => {
    const context = { lang: 'ja' as const, catalog: null, setId: null, printings: ['Unlimited Holofoil', '1st Edition Holofoil'] };
    expect(versionOptions(null, context)).toEqual([
      { variant: 'holo', version: FIRST },
      { variant: 'holo', version: UNLIMITED },
    ]);
  });

  it('прежняя запись без издания видна в списке как «не указано»', () => {
    const options = versionOptions(vibrava, { lang: 'ja', catalog: 'ja', setId: 'PCG5' });
    const choices = versionChoices(options, { variant: 'normal', version: null });
    expect(choices.map((item) => item.label)).toEqual(['Обычная, издание не указано', 'Обычная, 1-е издание', 'Обычная, Unlimited, без метки']);
  });
});

describe('цена версии', () => {
  it('первое издание и Unlimited различаются, а цена карты целиком — Unlimited', () => {
    expect(versionPrice(jungle, { variant: 'holo', version: FIRST }).u).toBe(149.23);
    expect(versionPrice(jungle, { variant: 'holo', version: UNLIMITED }).u).toBe(38.39);
    expect(priceFromCard(jungle as Pick<CardDetail, 'pricing' | 'variants'>)).toEqual({ u: 38.39, e: 14.44 });
  });

  it('реверс, узор Master Ball и штамп — свои цены', () => {
    expect(versionPrice(exeggcute, { variant: 'reverse', version: null }).u).toBe(0.12);
    expect(versionPrice(exeggcute, { variant: 'reverse', version: 'masterball' }).u).toBe(0.97);
    expect(versionPrice(jungle, { variant: 'holo', version: 'pre-release' })).toEqual({ u: null, e: 527.9 });
  });

  it('прежние названия ключей TCGdex понимаются', () => {
    const old = { variants: { normal: false, reverse: true }, pricing: { tcgplayer: { reverseHolofoil: { marketPrice: 2 } } } };
    expect(priceFromCard(old).u).toBe(2);
  });

  it('JustTCG: издание не указано — Unlimited, а не первое попавшееся', () => {
    const prices = { '1st Edition Holofoil': 60, 'Unlimited Holofoil': 9 };
    expect(pickPrice(prices, 'holo')).toBe(9);
    expect(pickPrice(prices, 'holo', FIRST)).toBe(60);
    expect(pickPrice(prices, 'holo', 'masterball')).toBeNull();
    expect(pickPrice({ Holofoil: 5.81 }, 'normal')).toBe(5.81);
    expect(pickPrintingName(['Holofoil'], 'holo', FIRST)).toBeNull();
  });

  it('у китайского и корейского каталогов версий нет', () => {
    expect(needsVersionPrice({ catalog: 'ja', version: FIRST })).toBe(true);
    expect(needsVersionPrice({ catalog: 'en', variant: 'reverse' })).toBe(true);
    expect(needsVersionPrice({ catalog: 'en', variant: 'holo' })).toBe(false);
    expect(needsVersionPrice({ catalog: 'ko', variant: 'reverse' })).toBe(false);
  });
});

describe('две версии одной карты в альбоме', () => {
  const card = (extra: Partial<NewCard> = {}): NewCard => ({ docId: 'PCG5-065_ja', setId: 'PCG5', lang: 'ja', variant: 'normal', ...extra });
  const unlimited = { docId: 'PCG5-065_ja', variant: 'normal' as const, version: UNLIMITED };

  it('первая занимает обычный ID, другая версия — свой, та же версия — прежний', () => {
    expect(versionedDocId(card({ version: FIRST }), [])).toBe('PCG5-065_ja');
    expect(versionedDocId(card({ version: UNLIMITED }), [unlimited])).toBe('PCG5-065_ja');
    expect(versionedDocId(card({ version: FIRST }), [unlimited])).toBe('PCG5-065_ja__first');
    const first = { docId: 'PCG5-065_ja__first', variant: 'normal' as const, version: FIRST };
    expect(versionedDocId(card({ version: FIRST }), [unlimited, first])).toBe('PCG5-065_ja__first');
  });

  it('запись важнее хвоста: версию поменяли на странице карточки', () => {
    expect(versionedDocId(card({ version: FIRST }), [{ ...unlimited, version: FIRST }])).toBe('PCG5-065_ja');
    const tail = { docId: 'PCG5-065_ja__first', variant: 'normal' as const, version: 'staff' };
    expect(versionedDocId(card({ version: FIRST }), [unlimited, tail])).toBe('PCG5-065_ja__first-2');
  });

  it('копия с неизвестным изданием не смешивается с первым изданием', () => {
    expect(versionedDocId(card({ version: FIRST }), [{ docId: 'PCG5-065_ja', variant: 'normal' }])).toBe('PCG5-065_ja__first');
  });

  it('голо и обычную без выбора человека не разделяет, с выбором — разделяет', () => {
    const owned = { docId: 'sv03-125', variant: 'holo' as const };
    const item: NewCard = { docId: 'sv03-125', setId: 'sv03', lang: 'en', variant: 'reverse' };
    expect(versionedDocId(item, [owned])).toBe('sv03-125');
    expect(versionedDocId({ ...item, exact: true }, [owned])).toBe('sv03-125__reverse');
  });

  it('ID документа с хвостом ведёт к той же карте каталога', () => {
    expect(baseDocId('PCG5-065_ja__first')).toBe('PCG5-065_ja');
    expect(catalogIdOf('PCG5-065_ja__first', 'ja')).toBe('PCG5-065');
    expect(catalogIdOf('base2-1__first', 'en')).toBe('base2-1');
    expect(catalogIdOf(albumDocId('SV2a-094', 'ja'), 'ja')).toBe('SV2a-094');
    const owned = ownedFromDoc('PCG5-065_ja__first', { setId: 'PCG5', lang: 'ja', count: 1, version: FIRST });
    expect(owned).toMatchObject({ cardId: 'PCG5-065', version: FIRST });
    expect(ownedFromDoc('a-1', { setId: 'a', version: 'Плохая версия' }).version).toBeUndefined();
  });
});

describe('метка на фото', () => {
  const detected: DetectedCard = {
    name: 'フライゴン',
    englishName: 'Flygon',
    number: '011',
    total: '019',
    setCode: null,
    language: 'ja',
    holo: true,
    box: null,
    confidence: 0.4,
  };
  const deck: Candidate = {
    cardId: 'tp:612915',
    setId: '',
    name: 'Flygon',
    localId: '011',
    setName: 'Flygon Constructed Starter Deck',
    printedTotal: 19,
    setCode: null,
    releaseDate: null,
    lang: 'ja',
    approximate: false,
    source: 'tcgplayer',
    score: 0.6,
  };
  const base = { detected, pick: deck, details: {}, thumb: null, printings: ['1st Edition Holofoil', 'Unlimited Holofoil'] };

  it('ответ модели: непонятное — «не разглядеть»', () => {
    expect(parseEdition('{"mark":"first"}')).toBe('first');
    expect(parseEdition('{"mark":"none"}')).toBe('none');
    expect(parseEdition('{"mark":"maybe"}')).toBe('unclear');
    expect(parseEdition('не JSON')).toBe('unclear');
  });

  it('フライゴン 011/019 с меткой ложится в альбом первым изданием, без метки — Unlimited', () => {
    expect(toNewCard({ ...base, edition: 'first' }).card).toMatchObject({ variant: 'holo', version: FIRST });
    expect(toNewCard({ ...base, edition: 'none' }).card).toMatchObject({ variant: 'holo', version: UNLIMITED });
    expect(toNewCard({ ...base, edition: 'unclear' }).card).not.toHaveProperty('version');
  });

  it('выбор человека важнее метки и разделяет копии', () => {
    const { card } = toNewCard({ ...base, edition: 'first', print: { variant: 'holo', version: UNLIMITED, by: 'user' } });
    expect(card).toMatchObject({ version: UNLIMITED, exact: true });
  });

  it('промо 033/ADV-P: первого издания не бывает, метку не ищем', () => {
    const promo: Candidate = { ...deck, cardId: 'tp:613602', setId: 'ADV-P', setCode: 'ADV-P', localId: '033' };
    expect(mayHaveEdition(printContextOf({ detected, pick: promo, details: {}, printings: ['Holofoil'] }))).toBe(false);
    expect(mayHaveEdition(printContextOf({ detected, pick: promo, details: {}, printings: null }))).toBe(false);
    expect(scanPrint({ ...base, pick: promo, printings: ['Holofoil'] })).toMatchObject({ variant: 'holo', version: null });
  });
});

describe('контраст вырезки', () => {
  it('растягивает узкий диапазон на весь, прозрачность не трогает', () => {
    const data = new Uint8ClampedArray(400 * 4);
    for (let i = 0; i < 400; i++) data.fill(80 + (i % 40), i * 4, i * 4 + 4);
    stretchContrast(data);
    const red = [...data].filter((_, i) => i % 4 === 0);
    expect(Math.min(...red)).toBe(0);
    expect(Math.max(...red)).toBe(255);
    expect(data[3]).toBe(80);
  });
});
