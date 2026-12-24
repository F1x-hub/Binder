import { useEffect, useSyncExternalStore } from 'react';
import { ASIA_REST, ASIA_STEP, AsiaBusy, asiaImage, asiaPage, asiaRegionOf, readAsiaCard, type AsiaCard, type AsiaRegion } from '@/lib/asia-tw';
import { additionsFor, savedAdditions, siteMark, type Additions } from '@/lib/atlas/additions';
import { nameByJapanese, translator } from '@/lib/atlas/english';
import type { Atlas, AtlasCardInput, AtlasSet, AtlasSetInput } from '@/lib/atlas/format';
import { growAtlas } from '@/lib/atlas/grow';
import { catalogInput, emptySet, pad } from '@/lib/atlas/input';
import { atlasNow, openAtlas } from '@/lib/atlas/load';
import type { TcgdexLanguage } from '@/lib/languages';
import { limiter } from '@/lib/limiter';
import { coreName, normalizeNumber, simplify } from '@/lib/matching';
import { Signal } from '@/lib/signal';

/**
 * Новые карты тайваньского, индонезийского и тайского изданий раньше всех знает их официальный сайт. Сет, который вышел
 * после сборки списка, лежит в нём неполным (partial), и карты приходят с сайта: сет целиком — когда его открыли, отдельные
 * карты — когда их ищет сканер или человек. Прочитанное встаёт в список и остаётся в этом браузере, второй раз оно не
 * читается: закрытая на полпути страница сета в следующий раз продолжит с того же места.
 */
const DAY = 24 * 60 * 60 * 1000;
const PROMO = /-P$/;
/** Секретные карты бустера сайт показывает через недели после выхода: столько он ещё пополняется. */
const GROWS = 180 * DAY;
/** На сайте могли появиться карты, которых в этом сете списка нет: промо или бустер, который при сборке был свежим. */
const isGrowing = ({ built }: Atlas, { id, date }: AtlasSet): boolean => PROMO.test(id) || Date.parse(date ?? '') > Date.parse(built) - GROWS;
/** Одна очередь на всё: сколько бы сетов ни открыли, страниц сразу читается не больше трёх. */
const take = limiter(3);

/** Сколько раз переждать, если сайт закрылся, прежде чем сказать о неудаче. */
const RESTS = 3;

/** Сет, который читается с сайта. total — сколько карт сайт обещает; null — ещё не ответил. paused — сайт попросил паузу. */
export type SiteReading = { total: number | null; state: 'reading' | 'paused' | 'failed' };

const STARTING: SiteReading = { total: null, state: 'reading' };
const readings = new Map<string, SiteReading>();
const busy = new Set<string>();
const signal = new Signal();
const keyOf = (lang: TcgdexLanguage, id: string) => `${lang}:${id}`;

function report(key: string, reading: SiteReading | null): void {
  if (reading) readings.set(key, reading);
  else readings.delete(key);
  signal.changed();
}

/** Сколько минут читать ещё столько карт. */
export const siteMinutes = (cards: number): number => Math.max(1, Math.round((cards * ASIA_STEP) / 60_000));

/** Код с карты — у сета, карт которого в списке ещё нет. */
export const isUnread = (lang: TcgdexLanguage | null, code: string | null): boolean =>
  Boolean(lang && code && asiaRegionOf(lang) && atlasNow(lang)?.sets.some((set) => set.partial && set.id.toLowerCase() === code.toLowerCase()));

/** Как идёт чтение открытого сета; null — все карты на месте. */
export function useSiteSet(atlas: Atlas, set: AtlasSet): SiteReading | null {
  const key = keyOf(atlas.lang, set.id);
  useEffect(() => {
    // Неудача показана на странице с кнопкой: сама она не повторяется, пока сет не откроют заново
    void readSiteSet(atlas, set);
  }, [key]);
  return useSyncExternalStore(signal.subscribe, () => readings.get(key) ?? (set.partial && asiaRegionOf(atlas.lang) ? STARTING : null));
}

/** Прочитать неполный сет целиком, а у промо и свежих сетов раз в день посмотреть, не появились ли новые номера. */
export async function readSiteSet({ lang }: Atlas, { id }: AtlasSet): Promise<void> {
  const region = asiaRegionOf(lang);
  const atlas = atlasNow(lang);
  const set = atlas?.set(id);
  const key = keyOf(lang, id);
  if (!region || !atlas || !set || busy.has(key)) return;
  busy.add(key);
  try {
    if (set.partial) await readWhole(region, lang, set);
    else if (isGrowing(atlas, set)) await readNew(region, lang, set);
  } finally {
    busy.delete(key);
  }
}

/** Сколько карт было на сайте и когда смотрели. */
const looked = (id: string, total: number) => (saved: Additions) => ({ seen: { ...saved.seen, [siteMark(id)]: total, [`${siteMark(id)}:at`]: Date.now() } });

async function readWhole(region: AsiaRegion, lang: TcgdexLanguage, { id, name }: AtlasSet): Promise<void> {
  const key = keyOf(lang, id);
  let total: number | null = null;
  const tell = (state: SiteReading['state']) => report(key, { total, state });
  const read = async () => {
    tell('reading');
    for (let page = 1, last = 1; page <= last; page++) {
      const { cards, pages, ids } = await take(() => asiaPage(region, { codes: [id] }, page));
      [total, last] = [cards, pages];
      tell('reading');
      await readCards(region, lang, ids, id);
    }
    // У сета, который только объявлен, карт ещё нет: посмотрим, когда его откроют снова
    if (total) await growAtlas(lang, [emptySet({ id, name, partial: false })], looked(id, total));
  };
  for (let rests = 0; ; rests++) {
    try {
      await read();
      break;
    } catch (error) {
      if (!(error instanceof AsiaBusy) || rests === RESTS) return tell('failed');
      tell('paused');
      await new Promise((resolve) => setTimeout(resolve, ASIA_REST));
    }
  }
  report(key, total ? null : { total: 0, state: 'reading' });
}

/** Новые карты стоят в конце: оттуда и смотрим, пока страница не окажется знакомой. Не вышло — сет остаётся таким, как был. */
async function readNew(region: AsiaRegion, lang: TcgdexLanguage, { id }: AtlasSet): Promise<void> {
  const { seen } = additionsFor(atlasNow(lang)!, await savedAdditions(lang));
  if (Date.now() - (seen[`${siteMark(id)}:at`] ?? 0) < DAY) return;
  try {
    const first = await take(() => asiaPage(region, { codes: [id] }));
    for (let page = first.cards === seen[siteMark(id)] ? 0 : first.pages; page > 0; page--) {
      const { ids } = page === 1 ? first : await take(() => asiaPage(region, { codes: [id] }, page));
      if ((await readCards(region, lang, ids, id)) === 0) break;
    }
    await growAtlas(lang, [], looked(id, first.cards));
  } catch {
    // Завтра посмотрим снова
  }
}

/**
 * Дописать в список карты со страниц сайта, которых в нём ещё нет: сколько их добавилось. inSet — читается весь сет; без него
 * карту ищут сканер или человек, и она идёт вперёд очереди. Если часть страниц не пришла, остальные всё равно сохраняются.
 */
async function readCards(region: AsiaRegion, lang: TcgdexLanguage, details: readonly number[], inSet: string | null = null): Promise<number> {
  const atlas = atlasNow(lang)!;
  const file = (path: string) => path.slice(path.lastIndexOf(path.includes('|') ? '|' : '/') + 1).replace(/\.\w+$/, '');
  const known = new Set(atlas.data.cards.path.map((path) => path && file(path)));
  const fresh = details.filter((detail) => !known.has(file(asiaImage(region, detail))));
  const read = await Promise.allSettled(fresh.map((detail) => take(() => readAsiaCard(region, detail), inSet === null)));
  const pages = read.flatMap((page) => (page.status === 'fulfilled' && page.value ? [page.value] : []));
  const failed = read.find((page) => page.status === 'rejected');
  if (!failed && fresh.length > 0 && pages.length === 0) throw new Error('asia.pokemon-card.com: страницы карт другой формы');
  const sets = Map.groupBy(pages, (page) => inSet ?? page.setCode ?? '');
  sets.delete('');
  const added = [...sets].flatMap(([code, cards]) => newCards(atlas, code, cards) ?? []);
  if (added.length > 0) {
    await nameByJapanese(lang, added);
    await growAtlas(lang, added);
  }
  if (failed) throw failed.reason;
  return added.reduce((sum, set) => sum + set.cards.length, 0);
}

function newCards(atlas: Atlas, code: string, pages: readonly AsiaCard[]): AtlasSetInput | null {
  const set = atlas.sets.find(({ id }) => id.toLowerCase() === code.toLowerCase()) ?? null;
  const id = set?.id ?? code;
  const names = new Map<string, string[]>();
  for (const card of set ? atlas.cardsOf(set) : []) names.set(normalizeNumber(card.number), [...(names.get(normalizeNumber(card.number)) ?? []), card.name]);
  // В полном сете новой бывает только карта с новым номером, а в неполном и у промо — и другая карта под тем же
  const whole = set && !set.partial && !PROMO.test(id);
  const translate = translator(atlas);
  const cards: AtlasCardInput[] = [];
  for (const page of pages) {
    for (const number of [page.number, ...page.also].map(pad)) {
      const same = names.get(normalizeNumber(number)) ?? [];
      // Та же карта с другим узором отдельной картой списка не считается. А без номера имя у разных карт одно: «знаков победителя» десяток
      if (number && (whole ? same.length > 0 : same.some((name) => simplify(name) === simplify(page.name)))) continue;
      names.set(normalizeNumber(number), [...same, page.name]);
      cards.push(
        catalogInput(
          { ...page.facts, id: number && same.length === 0 ? `al:${id}-${number}` : `al:${id}-${number}.${page.detailId}`, localId: number, name: page.name },
          { source: 'list', total: page.total, english: translate(page.name), path: page.image },
        ),
      );
    }
  }
  if (cards.length === 0) return null;
  const month = new Date().toISOString().slice(0, 7);
  return emptySet({ id, name: set?.name ?? pages[0]!.setName ?? code, total: cards[0]!.total, cards, ...(set ? {} : { date: month, partial: true }) });
}

// ---- Поиск одной карты ----

/** Карта, которую ищут: имя, как прочитано или вписано, английское, HP и коды сетов, если они известны. */
export type Wanted = { name: string; english?: string | null; hp?: number | null; codes?: readonly string[] };

/** Сколько страниц выдачи смотрит сканер, на каждой по двадцать карт: у одного имени с тем же HP больше почти не бывает. */
const PAGES = 2;

/** Имя покемона или предмета, как оно напечатано в этом издании: английских имён сайт не знает. */
function printedName(atlas: Atlas, name: string): string {
  const core = coreName(name);
  const wanted = simplify(core);
  const { names, namesEnglish, english } = atlas.data.dict;
  const own = names.filter((_, at) => namesEnglish[at]! > 0 && simplify(coreName(english[namesEnglish[at]! - 1]!)) === wanted);
  return own.map(coreName).sort((a, b) => a.length - b.length)[0] ?? core;
}

/**
 * Найти карту на сайте и дописать в список: сколько карт добавилось. Сначала в сете с карты, потом сразу во всех сетах,
 * которых в списке нет целиком или которые ещё пополняются: сайт ищет по нескольким сетам одним запросом.
 */
export async function findOnSite(lang: TcgdexLanguage, { name, english, hp, codes = [] }: Wanted, limit = PAGES): Promise<number> {
  const region = asiaRegionOf(lang);
  const atlas = await openAtlas(lang);
  if (!region || !atlas) return 0;
  const open = new Set(atlas.sets.filter((set) => set.partial || isGrowing(atlas, set)).map(({ id }) => id));
  const read = codes.filter((code) => open.has(code) || !atlas.sets.some(({ id }) => id.toLowerCase() === code.toLowerCase()));
  const keywords = new Set([coreName(name), printedName(atlas, english || name)].filter(Boolean));
  for (const keyword of keywords) {
    for (const part of [read, [...open]]) {
      if (part.length === 0) continue;
      let added = 0;
      for (let page = 1, last = 1; page <= Math.min(last, limit); page++) {
        const { pages, ids } = await take(() => asiaPage(region, { keyword, codes: part, hp }, page), true);
        last = pages;
        added += await readCards(region, lang, ids);
      }
      if (added > 0) return added;
    }
  }
  return 0;
}

/** Запрос словами: коды сетов — отдельно, номера карт сайт не ищет. */
export function wantedFrom(atlas: Atlas, query: string): Wanted {
  const codes: string[] = [];
  const words = query
    .trim()
    .split(/\s+/)
    .filter((word) => {
      const set = atlas.sets.find(({ id }) => id.toLowerCase() === word.toLowerCase());
      if (set) codes.push(set.id);
      return !set && !/^#?[A-Za-z]{0,5}\d{1,4}[A-Za-z]?(?:\/[\w-]+)?$/.test(word);
    });
  return { name: words.join(' '), codes };
}

/** В каких изданиях из langs такой запрос стоит задать сайту: у издания он есть, а в запросе есть имя — номера сайту мало. */
export const askable = (langs: readonly TcgdexLanguage[], query: string): TcgdexLanguage[] =>
  langs.filter((lang) => {
    const atlas = atlasNow(lang);
    return Boolean(atlas && asiaRegionOf(lang) && wantedFrom(atlas, query).name.length > 1);
  });

/** Издания, на чьём письме написан запрос. Английское имя подходит всем: сайту уходит его перевод. */
export function siteLangs(query: string): TcgdexLanguage[] {
  if (/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Cyrillic}]/u.test(query)) return [];
  if (/\p{Script=Thai}/u.test(query)) return ['th'];
  return /\p{Script=Han}/u.test(query) ? ['zh-tw'] : ['id', 'th', 'zh-tw'];
}
