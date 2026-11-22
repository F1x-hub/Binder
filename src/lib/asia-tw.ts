import { cached } from '@/lib/kv-cache';
import type { CardLanguage } from '@/lib/languages';
import { NAME_FLOOR, nameVerdict, sameNumber, searchName, type Candidate, type DetectedCard } from '@/lib/matching';

/**
 * Официальная база карт Pokémon Asia: https://asia.pokemon-card.com/{tw,id,th}/card-search/.
 * Тайвань и Гонконг (традиционные иероглифы) — /tw/, Индонезия — /id/, Таиланд — /th/; разметка
 * у трёх сайтов одна. TCGdex знает эти сеты, но многие пустые, а в остальных скан есть только
 * у первых 20 карт сета (проверено 21 ноября 2026 для zh-tw, 22 ноября — для id и th).
 * Здесь же карты есть в день выхода сета, со сканом во весь размер (PNG 1364×1905, от 1,5 до 4,3 МБ).
 *
 * Сайт на Apache, без Cloudflare и без проверки на бота, но и без CORS: у расширения есть
 * host_permissions на https://asia.pokemon-card.com/* (wxt.config.ts). API нет, читаем HTML:
 * поиск отдаёт ссылки на карты (/tw/card-search/detail/{N}/) и сканы (/tw/card-img/tw{N}.png),
 * страница карты — имя (в <title>), номер (collectorNumber) и код сета (ссылка expansionCodes=…).
 * Коды сетов те же, что у японских карт и в каталогах TCGdex: «SV2a», «M6a».
 */

const SITE = 'https://asia.pokemon-card.com';
const DAY = 24 * 60 * 60 * 1000;

/** Сайт Pokémon Asia: tw — традиционные иероглифы, id — Индонезия, th — Таиланд. */
export type AsiaRegion = 'tw' | 'id' | 'th';

const REGION_LANG = { tw: 'zh-tw', id: 'id', th: 'th' } as const satisfies Record<AsiaRegion, CardLanguage>;

/** Сайт для карты этого языка; у остальных языков его нет. */
export function asiaRegionOf(lang: CardLanguage): AsiaRegion | null {
  if (lang === 'zh-tw') return 'tw';
  return lang === 'id' || lang === 'th' ? lang : null;
}

/** Карта с официального сайта. */
export type AsiaCard = { detailId: number; name: string; number: string; total: string | null; setCode: string | null; image: string };
export type TwCard = AsiaCard;

/** Адрес скана по номеру карты на сайте: 8124 → …/tw/card-img/tw00008124.png. */
export function asiaImage(region: AsiaRegion, detailId: number): string {
  return `${SITE}/${region}/card-img/${region}${String(detailId).padStart(8, '0')}.png`;
}

export function twImage(detailId: number): string {
  return asiaImage('tw', detailId);
}

/** ID карт со страницы поиска, по порядку и без повторов. */
export function detailIdsFrom(html: string, region: AsiaRegion = 'tw'): number[] {
  const link = new RegExp(String.raw`/${region}/card-search/detail/(\d+)/`, 'g');
  return [...new Set([...html.matchAll(link)].map((match) => Number(match[1])))];
}

const decode = (value: string) =>
  value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

/** Карта со страницы карты; null — страница не той формы. */
export function asiaCardFrom(region: AsiaRegion, detailId: number, html: string): AsiaCard | null {
  const title = html.match(/<title>([^<]*)<\/title>/i)?.[1];
  const name = title ? decode(title.split('|')[0] ?? '') : '';
  const printed = html.match(/class="collectorNumber">\s*([^<]+?)\s*</)?.[1]?.trim();
  if (!name || !printed) return null;
  const [number, total] = printed.split('/').map((part) => part.trim());
  const setCode = html.match(/card-search\/list\/\?expansionCodes=([A-Za-z0-9._-]+)/)?.[1] ?? null;
  return { detailId, name, number: number ?? printed, total: total || null, setCode, image: asiaImage(region, detailId) };
}

export function twCardFrom(detailId: number, html: string): TwCard | null {
  return asiaCardFrom('tw', detailId, html);
}

async function page(path: string): Promise<string> {
  const response = await fetch(`${SITE}${path}`);
  if (!response.ok) throw new Error(`asia.pokemon-card.com ответил ${response.status}`);
  return response.text();
}

/** Карта по номеру на сайте, с кэшем на 30 дней: карты на сайте не меняются. */
export function asiaCard(region: AsiaRegion, detailId: number): Promise<AsiaCard | null> {
  return cached(`asia:${region}:card:${detailId}`, 30 * DAY, async () =>
    asiaCardFrom(region, detailId, await page(`/${region}/card-search/detail/${detailId}/`)),
  );
}

export function twCard(detailId: number): Promise<TwCard | null> {
  return asiaCard('tw', detailId);
}

/**
 * Поиск по имени, а если известен код сета — внутри сета. Первая страница выдачи — до 20 карт:
 * имя вместе с сетом почти всегда даёт одну-три карты. Кэш на неделю: новые сеты приходят редко.
 */
export function searchAsia(region: AsiaRegion, keyword: string, setCode: string | null): Promise<number[]> {
  const query = new URLSearchParams({ keyword });
  if (setCode) query.set('expansionCodes', setCode);
  return cached(`asia:${region}:search:${setCode ?? ''}:${keyword}`, 7 * DAY, async () =>
    detailIdsFrom(await page(`/${region}/card-search/list/?${query.toString()}`), region),
  );
}

export function searchTw(keyword: string, setCode: string | null): Promise<number[]> {
  return searchAsia('tw', keyword, setCode);
}

/**
 * Карта под этим кодом сета, номером и именем. Имя должно совпасть: при неверно прочитанном
 * коде сета под тем же номером нашлась бы чужая карта. Смотрим не больше шести карт выдачи.
 */
export async function findAsiaCard(
  region: AsiaRegion,
  wanted: { name: string; number: string; setCode: string | null },
): Promise<AsiaCard | null> {
  const keyword = searchName(wanted.name);
  if (keyword.length < 1) return null;
  const lang = REGION_LANG[region];
  const ids = await searchAsia(region, keyword, wanted.setCode);
  for (const id of ids.slice(0, 6)) {
    const card = await asiaCard(region, id).catch(() => null);
    if (!card || !sameNumber(card.number, wanted.number)) continue;
    if (wanted.setCode && card.setCode && card.setCode.toUpperCase() !== wanted.setCode.toUpperCase()) continue;
    const verdict = nameVerdict({ name: wanted.name, englishName: null, language: lang }, { name: card.name, lang });
    if (verdict !== null && verdict >= 0.8) return card;
  }
  return null;
}

export function findTwCard(wanted: { name: string; number: string; setCode: string | null }): Promise<TwCard | null> {
  return findAsiaCard('tw', wanted);
}

/**
 * Тайваньская карта, которой нет в TCGdex, как кандидат сканера: по коду сета и номеру,
 * а без кода — по имени и номеру во всей базе. Номер совпадает по построению, решает имя.
 * В альбом такая карта идёт как есть, с именем и кодом сета с сайта (src/scan/useScan.ts).
 */
export async function searchTwCandidates(detected: DetectedCard): Promise<Candidate[]> {
  const keyword = searchName(detected.name);
  const number = detected.number;
  if (!keyword || !number) return [];
  const codes = [...new Set([detected.setCode?.trim() || null, null])];
  for (const code of codes) {
    const ids = await searchTw(keyword, code);
    const found: Candidate[] = [];
    for (const id of ids.slice(0, 6)) {
      const card = await twCard(id).catch(() => null);
      if (!card || !sameNumber(card.number, number)) continue;
      const verdict = nameVerdict(detected, { name: card.name, lang: 'zh-tw' });
      if (verdict === null || verdict < NAME_FLOOR) continue;
      const setCode = card.setCode ?? code ?? '';
      const sameTotal = Boolean(detected.total && card.total && sameNumber(detected.total, card.total));
      const sameCode = Boolean(detected.setCode && setCode && detected.setCode.trim().toUpperCase() === setCode.toUpperCase());
      found.push({
        cardId: `tw:${card.detailId}`,
        setId: setCode,
        name: card.name,
        localId: card.number,
        image: card.image,
        setName: setCode || 'Без сета',
        printedTotal: card.total && /^\d+$/.test(card.total) ? Number(card.total) : null,
        setCode: setCode || null,
        releaseDate: null,
        lang: 'zh-tw',
        approximate: false,
        source: 'asia',
        score: Math.round((0.6 * verdict + (sameTotal ? 0.3 : 0) + (sameCode ? 0.1 : 0)) * 1000) / 1000,
      });
    }
    if (found.length > 0) return found;
  }
  return [];
}
