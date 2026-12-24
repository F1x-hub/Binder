import { cached } from '@/lib/kv-cache';
import { decodeTurboStream, pikaqianSetId } from '@/lib/pikaqian';
import { knownSetName, setCodeOfRef, type SetRef } from '@/lib/set-names';
import { setUrlByCode, tcgplayerJaSets } from '@/lib/tcgplayer';

/**
 * Английские имена новых сетов, которых ещё нет в таблице (src/lib/set-names-data.ts). Списки сетов
 * берутся целиком, один запрос на список, с кэшем на неделю: японские и корейские — страница сетов
 * Limitless (код и английское имя), а чего там нет — список TCGplayer; КНР — PikaQian.
 * Не ответил источник — имени просто нет, показывается оригинальное.
 */
const DAY = 24 * 60 * 60 * 1000;

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", '#39': "'", '#039': "'" };
const decode = (text: string) => text.replace(/&([a-z]+|#\d+);/g, (whole, code: string) => ENTITIES[code] ?? whole).trim();

/** Сеты со страницы Limitless: код (в нижнем регистре) и английское имя. */
export function limitlessSetsFrom(html: string): Array<[string, string]> {
  const row = /<a href="\/cards\/jp\/[^"]+"><img[^>]*>\s*([^<]+?)\s*<span class="code[^"]*">([^<]+)</g;
  return [...html.matchAll(row)].map((match) => [match[2]!.trim().toLowerCase(), decode(match[1]!)]);
}

/** Сеты PikaQian из ответа страницы списка: код (в нижнем регистре) и английское имя. */
export function pikaqianSetsFrom(decoded: unknown): Array<[string, string]> {
  if (!decoded || typeof decoded !== 'object') return [];
  const route = Object.entries(decoded).find(([key]) => key.startsWith('routes/sets'))?.[1] as { data?: { sets?: unknown } } | undefined;
  const sets = route?.data?.sets;
  if (!Array.isArray(sets)) return [];
  return sets.flatMap((set: { id?: unknown; english_name?: unknown } | null): Array<[string, string]> =>
    typeof set?.id === 'string' && typeof set.english_name === 'string' && set.english_name.trim()
      ? [[set.id.toLowerCase(), set.english_name.trim()]]
      : [],
  );
}

async function text(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} ответил ${response.status}`);
  return response.text();
}

/** Пустой список — страница другой формы: это ошибка, иначе «имён нет» запомнилось бы на неделю. */
function filled(sets: Array<[string, string]>): Array<[string, string]> {
  if (sets.length === 0) throw new Error('Список сетов пуст');
  return sets;
}

const limitlessSets = () =>
  cached('set-names:limitless', 7 * DAY, async () => filled(limitlessSetsFrom(await text('https://limitlesstcg.com/cards/jp?translate=en'))));

const pikaqianSets = () =>
  cached('set-names:pikaqian', 7 * DAY, async () => filled(pikaqianSetsFrom(decodeTurboStream(await text('https://pikaqian.com/sets.data')))));

async function japaneseName(code: string): Promise<string | null> {
  const listed = (await limitlessSets().catch(() => [])).find(([id]) => id === code.toLowerCase())?.[1];
  if (listed) return listed;
  const sets = await tcgplayerJaSets().catch(() => []);
  const url = setUrlByCode(sets, code);
  return url ? (sets.find((set) => set.url === url)?.name.slice(code.trim().length + 2).trim() ?? null) : null;
}

/** У Тайваня, Индонезии и Таиланда с японскими совпадают только коды бустеров: «SVK» у них другой товар. */
const ASIA_BOOSTER = /^(?:S|SV|M)\d+[A-Za-z]?$/;

/** Нужно ли спрашивать имя сета в сети: сет не английский, а имени нет ни в таблице, ни в списке карт. */
export function needsLiveSetName(ref: SetRef): boolean {
  return !ref.setEnglish && setCodeOfRef(ref) !== null && knownSetName(ref) === null;
}

/** Английское имя сета, которого нет в таблице; null — нет и в сети (или она не ответила). */
export async function liveSetName(ref: SetRef): Promise<string | null> {
  const key = needsLiveSetName(ref) ? setCodeOfRef(ref) : null;
  if (!key) return null;
  switch (key.lang) {
    case 'ja':
    case 'ko':
      return japaneseName(key.code);
    case 'zh-tw':
    case 'id':
    case 'th':
      return ASIA_BOOSTER.test(key.code) ? japaneseName(key.code) : null;
    case 'zh-cn': {
      const id = pikaqianSetId(key.code);
      return (await pikaqianSets().catch(() => [])).find(([code]) => code === id)?.[1] ?? null;
    }
    default:
      return null;
  }
}
