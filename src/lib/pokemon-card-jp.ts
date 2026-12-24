import { cached } from '@/lib/kv-cache';
import { nameVerdict, normalizeNumber, sameNumber, searchName } from '@/lib/matching';

/**
 * Официальная японская база https://www.pokemon-card.com/card-search/: японские карты с DP (2006)
 * до сегодняшнего дня и промо (SV-P, M-P, S-P, SMP, XYP…). Самый свежий сет (сейчас M7) есть только
 * здесь, а также секретные карты SV и MEGA, которых нет у Limitless. Сетов до DP (PMCG, neo, E,
 * ADV, PCG1–9) здесь нет.
 *
 * Поиск — JSON их страницы (resultAPI.php), карта — HTML страницы карты. CORS нет, поэтому
 * host_permissions на https://www.pokemon-card.com/* (wxt.config.ts); проверки на бота нет
 * (Apache за CloudFront). Это внутренний адрес их страницы: если он поменяется, скана просто нет.
 * Без sm_and_keyword=true поиск keyword не учитывает и отдаёт всю базу.
 * Картинка — JPG по адресу из ответа поиска (ромадзи в имени файла из имени не вывести):
 * у SV и MEGA 868×1212 (около 1,1 МБ), у BW–S около 750×1044, у DP–L 162×226.
 */

const SITE = 'https://www.pokemon-card.com';
const DAY = 24 * 60 * 60 * 1000;

/** Карта из выдачи поиска. folder — папка картинки, у сетов с SM она равна коду сета на карте. */
export type OfficialHit = { id: string; name: string; image: string; folder: string | null };

/** Карта со своей страницы: имя, номер, знаменатель (у промо — код промо), знак сета и картинка. */
export type OfficialCard = { id: string; name: string; number: string; total: string | null; mark: string | null; image: string };

type RawSearch = { maxPage?: unknown; cardList?: Array<{ cardID?: unknown; cardThumbFile?: unknown; cardNameViewText?: unknown }> };

export function hitsFrom(json: RawSearch): OfficialHit[] {
  return (json.cardList ?? []).flatMap((raw) => {
    if (typeof raw.cardID !== 'string' || !/^\d+$/.test(raw.cardID) || typeof raw.cardThumbFile !== 'string') return [];
    if (!raw.cardThumbFile.startsWith('/assets/')) return [];
    const folder = raw.cardThumbFile.match(/\/card_images\/large\/([^/]+)\//)?.[1] ?? null;
    return [{ id: raw.cardID, name: typeof raw.cardNameViewText === 'string' ? raw.cardNameViewText : '', image: `${SITE}${raw.cardThumbFile}`, folder }];
  });
}

const decode = (value: string) =>
  value
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#0?39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

/** Карта со страницы карты; null — страница не той формы. */
export function officialCardFrom(id: string, html: string): OfficialCard | null {
  const name = decode(html.match(/<h1 class="Heading1 mt20">([^<]+)/)?.[1] ?? '');
  const printed = html.match(/&nbsp;([0-9A-Za-z-]+)&nbsp;\/&nbsp;([0-9A-Za-z-]+)&nbsp;/);
  const src = html.match(/<img class="fit" src="(\/assets\/images\/card_images\/[^"]+)"/)?.[1];
  if (!name || !printed || !src) return null;
  const mark = html.match(/class="img-regulation" alt="([^"]+)"/)?.[1] ?? null;
  return { id, name, number: printed[1]!, total: printed[2] ?? null, mark, image: `${SITE}${src}` };
}

/** Больше страниц не читаем: у ピカチュウ их 9. */
const MOST_PAGES = 15;

/**
 * Поиск по напечатанному имени (pg — промо SV-P или M-P), кэш на неделю. На странице 39 карт, новые впереди, поэтому
 * читаются все: у ピカチュウ карт 329. «hits»: под прежним ключом «search» лежит только первая страница.
 */
export function searchOfficial(keyword: string, pg: string | null): Promise<OfficialHit[]> {
  const query = new URLSearchParams({ keyword, regulation_sidebar_form: 'all', sm_and_keyword: 'true' });
  if (pg) query.set('pg', pg);
  const read = async (page: number): Promise<RawSearch> => {
    const response = await fetch(`${SITE}/card-search/resultAPI.php?${query.toString()}${page > 1 ? `&page=${page}` : ''}`);
    if (!response.ok) throw new Error(`pokemon-card.com ответил ${response.status}`);
    return (await response.json()) as RawSearch;
  };
  return cached(`jpofficial:hits:${pg ?? ''}:${keyword}`, 7 * DAY, async () => {
    const first = await read(1);
    const pages = Math.min(Number(first.maxPage) || 1, MOST_PAGES);
    const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, index) => read(index + 2)));
    return [first, ...rest].flatMap(hitsFrom);
  });
}

/** Страница карты, кэш на 30 дней: карты на сайте не меняются. */
export function officialCard(id: string): Promise<OfficialCard | null> {
  return cached(`jpofficial:card:${id}`, 30 * DAY, async () => {
    const response = await fetch(`${SITE}/card-search/details.php/card/${encodeURIComponent(id)}/regu/all`);
    if (!response.ok) throw new Error(`pokemon-card.com ответил ${response.status}`);
    return officialCardFrom(id, await response.text());
  });
}

/** Промо, у которых поиск умеет фильтр pg. */
const PG_PROMOS = new Set(['SV-P', 'M-P']);
/** Папки промо на сайте, если они пишутся не так, как на карте. */
const PROMO_FOLDERS: Readonly<Record<string, string>> = { 'SM-P': 'SMP', 'XY-P': 'XYP', SMP: 'SMP', XYP: 'XYP' };

/**
 * Папка картинки для кода сета: у сетов с SM и у промо она равна коду на карте («SM12», «S8b»,
 * «SV7a», «M2», «SV-P»), у сетов DP–XY своя («BW6-Bf», «XY5-Bg») — тогда null, и сверяют номер и имя.
 */
export function officialFolder(setCode: string): string | null {
  const code = setCode.trim();
  const upper = code.toUpperCase();
  if (PROMO_FOLDERS[upper]) return PROMO_FOLDERS[upper]!;
  if (/^(?:SV|S|M)-P$/i.test(code)) return upper;
  if (/^(?:SM|SV|S|M)\d/i.test(code) || /^(?:SM|SV|S|M)[A-Z]$/i.test(code)) return code;
  return null;
}

/** Сеты до DP: их на сайте нет, искать незачем. */
export function beforeOfficial(setCode: string): boolean {
  return /^(?:PMCG\d|neo\d|VS\d|web\d|E\d|ADV\d|PCG[1-9]|PCG-P|ADV-P)$/i.test(setCode.trim());
}

const promoKey = (value: string) => value.replace(/-/g, '').toUpperCase();

/** Знаменатель на карте: число карт сета, а у промо — код промо («134/SV-P»). */
function sameTotal(card: string | null, wanted: string | null, setCode: string): boolean {
  if (!card) return true;
  if (!/^\d+$/.test(card)) return promoKey(card) === promoKey(setCode);
  return !wanted || !/^\d+$/.test(wanted) || normalizeNumber(card) === normalizeNumber(wanted);
}

/**
 * Карта под этим кодом сета, номером и именем. Номер должен совпасть, знаменатель — если известен
 * с обеих сторон, папка картинки — у сетов с SM, а имя — от 0.8 (у старых карт TCGdex имя
 * записано иначе, чем на карте, поэтому не строгое равенство). Смотрим не больше шести карт выдачи, у сетов
 * DP–XY — сначала карты из похожей папки («BW6» — «BW6-Bf»).
 */
export async function findOfficialCard(wanted: { name: string; number: string; total: string | null; setCode: string }): Promise<OfficialCard | null> {
  const keyword = searchName(wanted.name);
  if (!keyword || !wanted.number) return null;
  const code = wanted.setCode.trim();
  const pg = PG_PROMOS.has(code.toUpperCase()) ? code.toUpperCase() : null;
  const folder = officialFolder(code);
  const found = (await searchOfficial(keyword, pg)).filter((hit) => !folder || hit.folder?.toLowerCase() === folder.toLowerCase());
  const base = /^[A-Za-z]+\d+/.exec(code)?.[0].toUpperCase();
  const near = (hit: OfficialHit) => Boolean(!folder && base && hit.folder && /^[A-Za-z]+\d+/.exec(hit.folder)?.[0].toUpperCase() === base);
  const hits = [...found.filter(near), ...found.filter((hit) => !near(hit))];
  for (const hit of hits.slice(0, 6)) {
    const card = await officialCard(hit.id).catch(() => null);
    if (!card || !sameNumber(card.number, wanted.number)) continue;
    if (!sameTotal(card.total, wanted.total, code)) continue;
    const verdict = nameVerdict({ name: wanted.name, englishName: null, language: 'ja' }, { name: card.name, lang: 'ja' });
    if (verdict !== null && verdict >= 0.8) return card;
  }
  return null;
}
