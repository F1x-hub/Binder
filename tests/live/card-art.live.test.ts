import { describe, expect, it } from 'vitest';
import { ART_SOURCES, createArtFinder, type ArtCard } from '@/lib/card-art';
import { koCatalog } from '@/lib/ko-catalog';
import { findJapaneseCard, limitlessImage } from '@/lib/limitless';

// Обложки из сети (нужен интернет): карты из дыр TCGdex, переписанных 22 ноября 2026.
// Кэш здесь свой, в памяти: тест каждый раз спрашивает источники заново.

function finder(sources = ART_SOURCES) {
  const entries = new Map<string, unknown>();
  return createArtFinder(sources, {
    get: async <T,>(key: string) => entries.get(key) as T | undefined,
    put: async <T,>(key: string, value: T) => {
      entries.set(key, value);
    },
  });
}

async function isImage(url: string | null | undefined): Promise<boolean> {
  if (!url) return false;
  const response = await fetch(url, { method: 'HEAD' });
  return response.ok && /^image\//.test(response.headers.get('content-type') ?? '');
}

describe('Limitless: коды сетов, которые у TCGdex записаны иначе', () => {
  it('японские промо SV-P и M-P лежат в Limitless как SVP и MP (カイリューex SV-P 134 из сканера)', async () => {
    expect(await isImage(limitlessImage({ region: 'jp', set: 'SV-P', number: '134' }, 'SM'))).toBe(true);
    expect(await isImage(limitlessImage({ region: 'jp', set: 'M-P', number: '001' }, 'SM'))).toBe(true);
    const card = await findJapaneseCard('SV-P', '134');
    expect(card?.name).toMatch(/カイリュー/);
  });

  it('английские подсеты: Shining Fates SV001, Trainer Gallery TG05, Crown Zenith GG01', async () => {
    expect(await isImage(limitlessImage({ region: 'en', set: 'SHF:SV', number: 'SV001' }, 'SM'))).toBe(true);
    expect(await isImage(limitlessImage({ region: 'en', set: 'ASR:TG', number: 'TG05' }, 'SM'))).toBe(true);
    expect(await isImage(limitlessImage({ region: 'en', set: 'CRZ:GG', number: 'GG01' }, 'SM'))).toBe(true);
  });
});

describe('корейский каталог', () => {
  it('у сетов, где ce-dric пишет серию по-корейски (SV8a), скан есть у каждой карты', async () => {
    const set = await koCatalog.set('SV8a');
    expect(set.cards.length).toBeGreaterThan(200);
    expect(set.cards.every((card) => card.image)).toBe(true);
    expect(await isImage(set.cards[0]!.image)).toBe(true);
  });
});

describe('поиск обложки', () => {
  const tcgdex = (lang: ArtCard['lang'], number: string, name: string): ArtCard => ({
    lang,
    catalog: lang === 'zh-tw' || lang === 'id' || lang === 'th' ? lang : null,
    set: 'SV2a',
    number,
    name,
  });

  it('тайваньская, индонезийская и тайская карта сета 151 за первыми 20 — с сайтов Pokémon Asia', async () => {
    const search = finder();
    for (const card of [tcgdex('zh-tw', '021', '烈雀'), tcgdex('id', '021', 'Spearow'), tcgdex('th', '021', 'โอนิสึซึเมะ')]) {
      const found = await search.find(card);
      expect(found?.source, card.lang).toBe('asia');
      expect(found?.low).toMatch(new RegExp(`/${card.lang === 'zh-tw' ? 'tw' : card.lang}/card-img/`));
      expect(await isImage(found?.low), card.lang).toBe(true);
    }
  });

  it('чужое имя под тем же кодом и номером не берётся', async () => {
    expect(await finder().find(tcgdex('id', '021', 'Charizard'))).toBeNull();
  });

  it('старые японские карты TCGdex без скана — TCGplayer: номер со знаменателем и HP', async () => {
    const search = finder();
    // まぼろしの森 065/086 ビブラーバ: в TCGdex имя «ビブラバ», HP 80
    const vibrava = await search.find({ lang: 'ja', catalog: 'ja', cardId: 'PCG5-065', set: 'PCG5', number: '065', total: '86', name: 'ビブラバ' });
    expect(vibrava?.source).toBe('tcgplayer');
    expect(vibrava?.high).toBe('https://tcgplayer-cdn.tcgplayer.com/product/611787_in_1000x1000.jpg');
    expect(await isImage(vibrava?.low)).toBe(true);
    // さいはての攻防 037/068 フライゴンex δ, в TCGdex «Flygon Ex（デルタ種）»
    const flygon = await search.find({ lang: 'ja', catalog: 'ja', cardId: 'PCG9-037', set: 'PCG9', number: '037', total: '68', name: 'Flygon Ex（デルタ種）' });
    expect(flygon?.high).toBe('https://tcgplayer-cdn.tcgplayer.com/product/611478_in_1000x1000.jpg');
  });

  it('секретные карты SM и S, которых нет ни у Limitless, ни у официальной базы, — TCGplayer по коду сета и HP', async () => {
    const search = finder();
    const gx = await search.find({ lang: 'ja', catalog: 'ja', cardId: 'SM12a-226', set: 'SM12a', number: '226', total: '173', name: 'ファイヤー&サンダー&フリーザーGX' });
    expect(gx?.source).toBe('tcgplayer');
    expect(await isImage(gx?.low)).toBe(true);
    const mew = await search.find({ lang: 'ja', catalog: 'ja', cardId: 'S8b-280', set: 'S8b', number: '280', total: '184', name: 'ミュウVMAX' });
    expect(mew?.source).toMatch(/^(?:official|tcgplayer)$/);
    // Секретный тренер SR у официальной базы есть: имя, номер 200/173 и папка SM12a сверены
    const welder = await search.find({ lang: 'ja', catalog: 'ja', cardId: 'SM12a-200', set: 'SM12a', number: '200', total: '173', name: '溶接工' });
    expect(welder?.source).toBe('official');
    expect(welder?.high).toMatch(/\/large\/SM12a\/037468_/);
  });

  it('PMCG без номеров: вид покемона по номеру в покедексе и HP (フシギダネ — Bulbasaur, HP 40)', async () => {
    const found = await finder().find({ lang: 'ja', catalog: 'ja', cardId: 'PMCG1-001', set: 'PMCG1', number: '001', total: '102', name: 'フシギダネ' });
    expect(found?.source).toBe('tcgplayer');
    expect(await isImage(found?.low)).toBe(true);
  });

  it('стартовая колода вне TCGdex: フライゴン HP 100 011/019 по английскому имени, чужое имя — мимо', async () => {
    const search = finder();
    // Кода сета на стартовых колодах 2003 года нет: хватает номера со знаменателем и английского имени
    const flygon: ArtCard = { lang: 'ja', catalog: null, set: null, number: '011', total: '019', name: 'フライゴン', englishName: 'Flygon' };
    expect((await search.find(flygon))?.high).toBe('https://tcgplayer-cdn.tcgplayer.com/product/612915_in_1000x1000.jpg');
    expect(await search.find({ ...flygon, englishName: 'Vibrava', name: 'ビブラーバ' })).toBeNull();
  });

  // Свежий сет M7 (в ноябре 2026 его не было ни в TCGdex, ни у Limitless; к декабрю Limitless его добавил,
  // и он первый по порядку): официальная база проверяется без Limitless
  it('свежий сет M7 — официальная база; чужое имя — мимо', async () => {
    const search = finder(ART_SOURCES.filter((source) => source.id !== 'limitless'));
    const flygon: ArtCard = { lang: 'ja', catalog: null, set: 'M7', number: '064', total: '078', name: 'フライゴン' };
    const found = await search.find(flygon);
    expect(found?.source).toBe('official');
    expect(found?.high).toMatch(/^https:\/\/www\.pokemon-card\.com\/assets\/images\/card_images\/large\/M7\/050919_/);
    expect(await isImage(found?.high)).toBe(true);
    expect(await search.find({ ...flygon, name: 'ビブラーバ' })).toBeNull();
  });

  it('промо SV-P из каталога TCGdex: официальная база находит カイリューEX 134/SV-P', async () => {
    const found = await finder().find({ lang: 'ja', catalog: 'ja', cardId: 'SV-P-134', set: 'SV-P', number: '134', total: null, name: 'カイリューex' });
    expect(found?.source).toBe('official');
    expect(found?.high).toMatch(/\/SV-P\/044843_/);
  });

  it('японская карта вне TCGdex по напечатанному: Limitless, имя сверяется', async () => {
    const search = finder();
    const gengar: ArtCard = { lang: 'ja', catalog: null, set: 'MBG', number: '003', total: '021', name: 'メガゲンガーex' };
    const found = await search.find(gengar);
    expect(found?.source).toBe('limitless');
    expect(await isImage(found?.low)).toBe(true);
    // Код сета прочитан неверно: под M1L #3 у Limitless лежит другая карта, её брать нельзя. Японские
    // магазины (src/lib/jp-shops.ts) ищут без кода сета — по имени, номеру и знаменателю — и находят
    // настоящую メガゲンガーex 003/021, то есть верную карту
    const wrongSet = await search.find({ ...gengar, set: 'M1L' });
    expect(wrongSet?.source ?? null).not.toBe('limitless');
    expect([null, 'shop']).toContain(wrongSet?.source ?? null);
  });
});
