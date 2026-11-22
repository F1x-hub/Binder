import { asiaRegionOf, findAsiaCard } from '@/lib/asia-tw';
import { catalog, speciesName } from '@/lib/catalog';
import { cacheGet, cachePut, cached } from '@/lib/kv-cache';
import type { CardLanguage, TcgdexLanguage } from '@/lib/languages';
import { findJapaneseCard, limitlessImage, type LimitlessRef } from '@/lib/limitless';
import { nameVerdict, normalizeNumber, type Candidate } from '@/lib/matching';
import { findShopCover } from '@/lib/jp-shops';
import { beforeOfficial, findOfficialCard } from '@/lib/pokemon-card-jp';
import {
  TCGDEX_JA_TO_TCGPLAYER,
  TCGPLAYER_JA_PROMOS,
  firstWithImage,
  isNumberedSet,
  matchingPrinted,
  matchingProducts,
  setUrlByCode,
  tcgplayerImage,
  tcgplayerJaSets,
  tcgplayerSearch,
  tcgplayerSet,
  type TcgplayerProduct,
} from '@/lib/tcgplayer';
import type { CardView } from '@/lib/useCardViews';

/**
 * Обложка карты, у которой нет скана там, откуда она пришла (TCGdex, Limitless по коду и номеру),
 * из других мест в сети. Карта описывается тем, что о ней известно (язык, сет, номер, имя),
 * источники перебираются по порядку, первый найденный скан побеждает. Источник, который ищет
 * карту по имени, сверяет имя: чужую карту лучше не показать совсем.
 *
 * Ищет src/ui/CardImage.tsx, только для видимой карты, у которой не загрузился ни один известный
 * скан, и не больше LIMIT поисков сразу. Найденное хранится в IndexedDB 30 дней, «не нашлось» —
 * сутки (новые сеты появляются в базах через несколько дней). Если источник не ответил,
 * «не нашлось» не запоминается в базе, а в памяти вкладки — на 5 минут.
 */

/** Что известно о карте, чтобы найти её скан. */
export type ArtCard = {
  /** Язык карты */
  lang: CardLanguage;
  /** Каталог, из которого карта; null — карты нет в базе, известно только напечатанное */
  catalog: TcgdexLanguage | null;
  /** ID карты в каталоге («PCG5-065»): по нему берутся HP и вид карты для сверки */
  cardId?: string | null;
  /** Код сета: ID сета в каталоге («SV2a», «sv03») или напечатанный («MBG»); null — не прочитан */
  set: string | null;
  /** Сокращение английского сета («OBF»), если известно */
  abbreviation?: string | null;
  /** Номер как напечатан (у карты из каталога — localId) */
  number: string;
  /** Число после дроби */
  total?: string | null;
  /** Имя из каталога или как напечатано */
  name: string;
  englishName?: string | null;
  setName?: string | null;
};

/** Откуда скан: имя источника для отладки и тестов. */
export type ArtSourceId = 'limitless' | 'asia' | 'official' | 'tcgplayer' | 'shop';

/** Найденный скан: low — для миниатюр, high — для крупного показа (у части источников один файл). */
export type ArtFound = { low: string; high: string; source: ArtSourceId };

/** Источник сканов. covers — может ли он знать карту, без запросов; find бросает, если источник не ответил. */
export type ArtSource = {
  id: ArtSourceId;
  covers: (card: ArtCard) => boolean;
  find: (card: ArtCard) => Promise<ArtFound | null>;
};

const DAY = 24 * 60 * 60 * 1000;
const FOUND_FOR = 30 * DAY;
const MISSING_FOR = DAY;
/** Сколько ждать, если источник не ответил: столько вкладка не спрашивает снова */
const RETRY_AFTER = 5 * 60 * 1000;
/** Поисков сразу: у каждого бывает несколько запросов подряд (поиск, потом страницы карт) */
const LIMIT = 3;
/** Меняется, когда добавляется источник: сохранённые «не нашлось» тогда не мешают новому */
const VERSION = 2;

const limitlessSize = (ref: LimitlessRef): ArtFound | null => {
  const low = limitlessImage(ref, 'SM');
  const high = limitlessImage(ref, 'LG');
  return low && high ? { low, high, source: 'limitless' } : null;
};

/**
 * Японская карта вне TCGdex по напечатанному коду сета и номеру в Limitless TCG. Имя сверяется,
 * как в альбоме (src/lib/useCardViews.ts): карту могли добавить с неверно прочитанным кодом сета.
 * Карты каталогов TCGdex сюда не идут: их скан Limitless CardImage знает и так (проп limitless).
 */
const limitlessSource: ArtSource = {
  id: 'limitless',
  covers: (card) => card.lang === 'ja' && card.catalog === null && Boolean(card.set && card.number),
  find: async (card) => {
    const found = await findJapaneseCard(card.set!, card.number);
    if (!found) return null;
    const verdict = nameVerdict(
      { name: card.name, englishName: card.englishName ?? null, language: 'ja' },
      { name: found.name, lang: 'ja', englishName: found.englishName },
    );
    return verdict !== null && verdict >= 0.8 ? limitlessSize({ region: 'jp', set: found.set, number: found.number }) : null;
  },
};

/**
 * Официальные сайты Pokémon Asia (src/lib/asia-tw.ts): тайваньские, индонезийские и тайские карты.
 * У TCGdex скан у них есть только у первых 20 карт сета. Нужен код сета: без него по имени
 * и номеру нашлась бы та же карта из другого сета. Сайт отдаёт один PNG во весь размер.
 */
const asiaSource: ArtSource = {
  id: 'asia',
  covers: (card) => asiaRegionOf(card.lang) !== null && Boolean(card.set && card.number && card.name),
  find: async (card) => {
    const found = await findAsiaCard(asiaRegionOf(card.lang)!, { name: card.name, number: card.number, setCode: card.set });
    if (!found) return null;
    // PNG сайта весит около 4 МБ: для сетки — уменьшенная копия, крупно — сам скан
    return { low: (await shrinkImage(found.image)) ?? found.image, high: found.image, source: 'asia' };
  },
};

/**
 * Уменьшенная копия картинки в WebP (data URL, 30–60 КБ): сканы Pokémon Asia — PNG 1364×1905
 * по 4 МБ, а сетке альбома хватает 360 px. Скачивается один раз, внутри поиска (не больше LIMIT
 * сразу), и хранится вместе с найденным в IndexedDB. Нужен fetch с host_permissions на сайт;
 * без браузера (тесты под Node) или при ошибке — null, тогда сетка показывает сам скан.
 */
async function shrinkImage(url: string, width = 360): Promise<string | null> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null;
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const bitmap = await createImageBitmap(await response.blob());
    const scale = Math.min(1, width / bitmap.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const small = canvas.toDataURL('image/webp', 0.82);
    return small.startsWith('data:image/webp') ? small : null;
  } catch {
    return null;
  }
}

/** Сеты до BW, у которых у TCGplayer нет картинок, зато они есть у официальной базы (162×226). */
const OFFICIAL_BEFORE_TCGPLAYER = new Set(['PCG10', 'L1a', 'L1b']);

/**
 * Официальная японская база (src/lib/pokemon-card-jp.ts): сет, которого ещё нет ни в TCGdex,
 * ни у Limitless (сейчас M7, такие карты лежат в альбоме как напечатаны), секретные карты SV
 * и MEGA, промо. Сетов до DP там нет. Сеты до BW из таблицы TCGplayer сюда не идут: у TCGplayer
 * картинки крупнее (500×700 против 162×226), кроме PCG10 и L1, у которых их там нет.
 */
const officialSource: ArtSource = {
  id: 'official',
  covers: (card) => {
    if (card.lang !== 'ja' || !card.set || !card.number || !card.name || beforeOfficial(card.set)) return false;
    return !(card.catalog === 'ja' && TCGDEX_JA_TO_TCGPLAYER[card.set] && !OFFICIAL_BEFORE_TCGPLAYER.has(card.set));
  },
  find: async (card) => {
    const found = await findOfficialCard({ name: card.name, number: card.number, total: card.total ?? null, setCode: card.set! });
    return found ? { low: found.image, high: found.image, source: 'official' } : null;
  },
};

/** Латинская часть имени TCGdex: «Snorlax（デルタ種）» → «Snorlax»; японское имя — null. */
function latinPart(name: string): string | null {
  const latin = name.replace(/[^\x20-\x7e]+/g, ' ').replace(/\s+/g, ' ').trim();
  return /[A-Za-z]{3}/.test(latin) ? latin : null;
}

/**
 * Английское имя вида по номеру в покедексе: самое частое имя английских карт TCGdex с этим
 * номером («Bulbasaur»). Нужно для PMCG и neo, где номеров нет и карту узнают по имени и HP.
 */

const tcgplayerFound = (product: TcgplayerProduct | null): ArtFound | null =>
  product ? { low: tcgplayerImage(product.id, 'low'), high: tcgplayerImage(product.id, 'high'), source: 'tcgplayer' } : null;

/**
 * TCGplayer (src/lib/tcgplayer.ts): японские сеты до BW, которых нет ни в TCGdex, ни у Limitless,
 * секретные карты SM, S, SV и MEGA, которых нет у Limitless и официальной базы, японские промо
 * и карты вне TCGdex (стартовые колоды), у которых известно английское имя. Карта каталога
 * узнаётся по сету (до BW — из таблицы, дальше — по коду в названии сета TCGplayer), номеру
 * со знаменателем и второй примете — HP, виду карты (только до BW) или английскому имени
 * (matchingProducts); карта вне TCGdex — по номеру со знаменателем и английскому имени (matchingPrinted).
 */
const tcgplayerSource: ArtSource = {
  id: 'tcgplayer',
  covers: (card) => {
    if (card.lang !== 'ja' || !card.number) return false;
    const promo = card.set ? TCGPLAYER_JA_PROMOS[card.set.toUpperCase()] : undefined;
    if (card.catalog === 'ja') return Boolean(card.set);
    // Вне TCGdex код сета не нужен: номер со знаменателем («011/019») и английское имя по всему каталогу
    // и так однозначны, а на старых стартовых колодах кода сета нет совсем
    return card.catalog === null && Boolean(card.englishName) && Boolean(card.total || promo);
  },
  find: async (card) => {
    const promo = card.set ? TCGPLAYER_JA_PROMOS[card.set.toUpperCase()] : undefined;
    if (card.catalog === null) {
      const products = promo ? await tcgplayerSet(promo) : await tcgplayerSearch(card.englishName!);
      const total = promo ? card.set!.toUpperCase() : card.total!;
      return tcgplayerFound(await firstWithImage(matchingPrinted(products, { number: card.number, total, englishName: card.englishName! })));
    }
    const old = TCGDEX_JA_TO_TCGPLAYER[card.set!];
    const setUrl = old ?? promo ?? setUrlByCode(await tcgplayerJaSets(), card.set!);
    if (!setUrl) return null;
    const products = await tcgplayerSet(setUrl);
    const detail = card.cardId ? await catalog.card(card.cardId, 'ja').catch(() => null) : null;
    const englishNames = [card.englishName, detail ? latinPart(detail.name) : null, latinPart(card.name)].filter(
      (name): name is string => Boolean(name),
    );
    // Без номеров (PMCG, neo) карту узнают по виду покемона и HP
    if (!isNumberedSet(products) && detail?.dexId?.[0]) {
      const species = await speciesName(detail.dexId[0]).catch(() => null);
      if (species) englishNames.push(species);
    }
    const matches = matchingProducts(products, {
      number: card.number,
      total: promo ? card.set!.toUpperCase() : (card.total ?? null),
      hp: detail?.hp ?? null,
      category: detail?.category ?? null,
      englishNames,
      trustNumbers: Boolean(old),
    });
    return tcgplayerFound(await firstWithImage(matches));
  },
};

/**
 * Японские магазины SNKRDUNK и Hareruya2 (src/lib/jp-shops.ts): старые японские карты, у которых у TCGplayer
 * нет картинки — колода «構築済みデッキ 封印!サーナイトex» целиком, PCG10, L1 — и карты вне TCGdex с номером
 * и знаменателем (или промо-кодом). Поиск по японскому имени, сверка номера со знаменателем и имени.
 */
const shopSource: ArtSource = {
  id: 'shop',
  covers: (card) => card.lang === 'ja' && Boolean(card.number) && /[\p{Script=Katakana}\p{Script=Hiragana}\p{Script=Han}]/u.test(card.name) && Boolean(card.total || (card.set && TCGPLAYER_JA_PROMOS[card.set.toUpperCase()])),
  find: async (card) => {
    const promo = card.set && TCGPLAYER_JA_PROMOS[card.set.toUpperCase()] ? card.set.toUpperCase() : null;
    const found = await findShopCover({ name: card.name, number: card.number, total: promo ?? card.total! });
    return found ? { low: found.low, high: found.high, source: 'shop' } : null;
  },
};

/**
 * Источники по порядку. Для японских карт: Limitless (вне TCGdex), официальная база, TCGplayer, магазины;
 * у сетов до BW официальная база не участвует (кроме PCG10 и L1), и первым идёт TCGplayer.
 */
export const ART_SOURCES: readonly ArtSource[] = [limitlessSource, asiaSource, officialSource, tcgplayerSource, shopSource];

/** Ключ карты в кэше: язык, каталог, сет, номер и имя (у карт вне базы имя решает). */
export function artKey(card: ArtCard): string {
  const name = card.name.normalize('NFKC').trim().toLowerCase();
  return `art:v${VERSION}:${card.lang}:${card.catalog ?? 'x'}:${card.set ?? ''}:${normalizeNumber(card.number)}:${name}`;
}

type Storage = {
  get: <T>(key: string, maxAgeMs: number) => Promise<T | undefined>;
  put: <T>(key: string, value: T) => Promise<void>;
};

/** Поиск обложек со своими источниками и хранилищем: настоящий — cardArt ниже, в тестах — свой. */
export function createArtFinder(sources: readonly ArtSource[], storage: Storage, limit = LIMIT) {
  /** Ответы этой вкладки: найдено или нет; у «нет, потому что источник не ответил» — до какого времени */
  const memory = new Map<string, { found: ArtFound | null; until: number }>();
  const running = new Map<string, Promise<ArtFound | null>>();
  const queue: Array<() => void> = [];
  let active = 0;

  const slot = () =>
    new Promise<void>((resolve) => {
      if (active < limit) {
        active++;
        resolve();
      } else queue.push(resolve);
    });
  const release = () => {
    const next = queue.shift();
    if (next) next();
    else active--;
  };

  async function search(card: ArtCard, key: string): Promise<ArtFound | null> {
    const stored = await storage.get<ArtFound | null>(key, FOUND_FOR);
    if (stored) return stored;
    if (await storage.get<boolean>(`${key}:missing`, MISSING_FOR)) return null;
    await slot();
    try {
      let unanswered = false;
      for (const source of sources) {
        if (!source.covers(card)) continue;
        const found = await source.find(card).catch(() => {
          unanswered = true;
          return null;
        });
        if (found) {
          void storage.put(key, found);
          return found;
        }
      }
      if (unanswered) {
        memory.set(key, { found: null, until: Date.now() + RETRY_AFTER });
        return null;
      }
      void storage.put(`${key}:missing`, true);
      return null;
    } finally {
      release();
    }
  }

  return {
    /** Может ли хоть один источник знать эту карту: если нет, искать незачем. */
    covers: (card: ArtCard | null | undefined): card is ArtCard => Boolean(card && sources.some((source) => source.covers(card))),

    /** Что уже известно в этой вкладке, без запросов: undefined — ещё не искали. */
    peek(card: ArtCard): ArtFound | null | undefined {
      const known = memory.get(artKey(card));
      return known && known.until > Date.now() ? known.found : undefined;
    },

    find(card: ArtCard): Promise<ArtFound | null> {
      const key = artKey(card);
      const known = memory.get(key);
      if (known && known.until > Date.now()) return Promise.resolve(known.found);
      const inflight = running.get(key);
      if (inflight) return inflight;
      const task = search(card, key)
        .then((found) => {
          if (!memory.has(key) || memory.get(key)!.until <= Date.now()) {
            memory.set(key, { found, until: Number.POSITIVE_INFINITY });
          }
          return found;
        })
        .finally(() => running.delete(key));
      running.set(key, task);
      return task;
    },

    /**
     * Найденный скан не загрузился: забыть его. «Не нашлось» не запоминается — картинка могла
     * не загрузиться из-за связи; искать снова вкладка будет через RETRY_AFTER, а ответы
     * источников лежат в их собственных кэшах, и повторный поиск обычно обходится без сети.
     */
    forget(card: ArtCard): void {
      const key = artKey(card);
      memory.set(key, { found: null, until: Date.now() + RETRY_AFTER });
      void storage.put(key, null);
    },
  };
}

export const cardArt = createArtFinder(ART_SOURCES, { get: cacheGet, put: cachePut });

// ---- Что известно о карте в разных местах приложения ----

/** Карта альбома (своего или друга). Похожие (язык не определён) не ищутся: их скан — из английской базы. */
export function viewArt(
  view: Pick<
    CardView,
    'lang' | 'catalog' | 'cardId' | 'setId' | 'localId' | 'name' | 'englishName' | 'printed' | 'printedTotal' | 'setName' | 'approximate' | 'limitless'
  >,
): ArtCard | null {
  if (view.approximate || !view.localId) return null;
  if (view.printed) {
    return {
      lang: view.lang,
      catalog: null,
      set: view.printed.setCode,
      number: view.localId,
      total: view.printed.total,
      name: view.printed.name,
      englishName: view.printed.englishName,
    };
  }
  if (!view.catalog) return null;
  return {
    lang: view.lang,
    catalog: view.catalog,
    cardId: view.cardId,
    set: view.setId,
    abbreviation: view.limitless?.region === 'en' ? view.limitless.set : null,
    number: view.localId,
    total: view.printedTotal ? String(view.printedTotal) : null,
    name: view.name,
    englishName: view.englishName,
    setName: view.setName,
  };
}

/** Вариант в сканере. У карт с сайта Pokémon Asia скан и так есть. */
export function candidateArt(
  candidate: Pick<Candidate, 'cardId' | 'lang' | 'setId' | 'setCode' | 'localId' | 'name' | 'englishName' | 'printedTotal' | 'setName' | 'approximate' | 'source'>,
): ArtCard | null {
  if (candidate.approximate || !candidate.localId) return null;
  return {
    lang: candidate.lang,
    catalog: candidate.source === 'tcgdex' ? candidate.lang : null,
    cardId: candidate.source === 'tcgdex' ? candidate.cardId : null,
    set: candidate.setId,
    abbreviation: candidate.lang === 'en' ? candidate.setCode : null,
    number: candidate.localId,
    total: candidate.printedTotal ? String(candidate.printedTotal) : null,
    name: candidate.name,
    englishName: candidate.englishName ?? null,
    setName: candidate.setName,
  };
}

/** Карта из списка сета каталога (недостающая карта в развороте биндера). */
export function checklistArt(
  lang: TcgdexLanguage,
  set: { id: string; name?: string; abbreviation?: string | null },
  card: { id?: string; localId: string; name: string },
): ArtCard | null {
  if (!card.localId) return null;
  return {
    lang,
    catalog: lang,
    cardId: card.id ?? null,
    set: set.id,
    abbreviation: set.abbreviation ?? null,
    number: card.localId,
    name: card.name,
    setName: set.name ?? null,
  };
}
