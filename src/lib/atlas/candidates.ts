import {
  VARIANT_FIRST,
  VARIANT_HOLO,
  VARIANT_NORMAL,
  VARIANT_REVERSE,
  type Atlas,
  type AtlasCard,
  type AtlasSource,
} from '@/lib/atlas/format';
import { openAtlas } from '@/lib/atlas/load';
import { matchCard, type AtlasHit } from '@/lib/atlas/match';
import { atlasPictures } from '@/lib/atlas/pictures';
import { catalogFor, type TcgdexLanguage } from '@/lib/languages';
import { NAME_FLOOR, byScore, scriptOf, type Candidate, type DetectedCard } from '@/lib/matching';

/**
 * Варианты для сканера из списка всех карт (src/lib/atlas): без сети и сразу. Оценка варианта — вероятность,
 * что на фото именно эта карта (src/lib/atlas/match.ts).
 */

const SOURCES: Record<AtlasSource, Candidate['source']> = { catalog: 'tcgdex', limitless: 'limitless', tcgplayer: 'tcgplayer', list: 'list' };

/** Код сета, который пишут на карте: у колод и наборов без кода — null. «PR» у TCGplayer — просто «промо». */
export function printedCode(lang: TcgdexLanguage, { set, source }: AtlasCard): string | null {
  if (source === 'limitless') return set.limitless ?? set.id;
  if (source === 'tcgplayer' && /^tp\d+$/.test(set.id)) return set.code && set.code !== 'PR' ? set.code : null;
  return set.code ?? (lang === 'en' && source === 'catalog' ? null : set.id);
}

/** Какой карта бывает; undefined — список этого не знает. */
export function printsOf({ variants }: AtlasCard): Candidate['variants'] {
  if (variants === 0) return undefined;
  const has = (bit: number) => (variants & bit) !== 0;
  return { normal: has(VARIANT_NORMAL), holo: has(VARIANT_HOLO), reverse: has(VARIANT_REVERSE), firstEdition: has(VARIANT_FIRST) };
}

/** Карта списка как вариант. Оценка — 0: её ставит тот, кто искал. */
export function listedCandidate(atlas: Atlas, index: number, approximate = false): Candidate {
  const card = atlas.card(index);
  const { set } = card;
  const catalogued = card.source === 'catalog';
  const code = printedCode(atlas.lang, card);
  const [image, ...pictures] = atlasPictures(card, atlas.lang);
  return {
    cardId: card.id,
    setId: card.source === 'limitless' ? code! : set.id,
    name: card.name,
    englishName: card.english,
    localId: card.number,
    ...(image ? { image, pictures } : {}),
    setName: card.source === 'tcgplayer' ? (set.english ?? set.name) : card.source === 'limitless' ? code! : set.name,
    setEnglish: set.english,
    printedTotal: card.total && /^\d+$/.test(card.total) ? Number(card.total) : null,
    total: card.total,
    // У карты каталога — только сокращение с карты («OBF»): ID сета у неё в setId
    setCode: catalogued ? set.code : code,
    releaseDate: set.date,
    lang: atlas.lang,
    approximate,
    source: SOURCES[card.source],
    chance: true,
    rarity: card.rarity,
    category: card.category,
    variants: printsOf(card),
    product: card.product,
    hp: card.hp,
    ...(card.types.length > 0 ? { types: card.types } : {}),
    score: 0,
  };
}

/** Найденное в списке одного языка. */
type Found = { atlas: Atlas; hits: AtlasHit[]; approximate: boolean };

/** Сколько карт списка сравнивать подробно и сколько отдать в варианты. */
const DEPTH = 400;
const NAMED = 120;
const OTHER_HP = 12;
const BY_STATS = 150;

/**
 * Другие языки, за которые модель принимает карту: имена из одних иероглифов бывают у обеих китайских печатей
 * и у японской, а индонезийские карты набраны латиницей, как английские.
 */
function siblings(card: DetectedCard, own: TcgdexLanguage): TcgdexLanguage[] {
  const han = scriptOf(card.name) === 'cjk' && !/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(card.name);
  const wanted: TcgdexLanguage[] = han
    ? ['zh-cn', 'zh-tw', 'ja']
    : card.language === 'en' || card.language === 'other'
      ? ['id']
      : card.language === 'id'
        ? ['en']
        : [];
  return wanted.filter((lang) => lang !== own);
}

const searches = new WeakMap<DetectedCard, Promise<Found | null>>();

/** Один поиск на прочитанную карту: варианты по имени и карты с тем же HP берутся из него же. */
function searchList(card: DetectedCard): Promise<Found | null> {
  const known = searches.get(card);
  if (known) return known;
  const pending = (async (): Promise<Found | null> => {
    const { tcgdex: lang, exact } = catalogFor(card.language);
    const atlas = lang && (await openAtlas(lang));
    if (!lang || !atlas) return null;
    const own: Found = { atlas, hits: matchCard(atlas, card, DEPTH), approximate: !exact };
    const [best] = own.hits;
    if (exact && best?.confirmed && best.score >= 0.5) return own;
    // Номер в своём списке не подтвердился: та же карта могла выйти на другом языке, и там он сойдётся весь
    for (const other of siblings(card, lang)) {
      const list = await openAtlas(other);
      const hits = list ? matchCard(list, { ...card, language: other }, DEPTH) : [];
      const [top] = hits;
      if (list && top?.confirmed && top.name >= 0.9 && top.hp !== false && top.score >= 0.8) return { atlas: list, hits, approximate: false };
    }
    return own;
  })();
  searches.set(card, pending);
  return pending;
}

function toCandidate({ atlas, approximate }: Found, hit: AtlasHit): Candidate {
  return {
    ...listedCandidate(atlas, hit.index, approximate),
    score: hit.score,
    ...(hit.confirmed ? {} : { weak: true }),
    ...(hit.hp === false ? { statMismatch: true } : hit.type === false ? { typeMismatch: true } : {}),
    ...(hit.attacks === false ? { attackMismatch: true } : {}),
  };
}

const isNamed = (hit: AtlasHit) => hit.name >= NAME_FLOOR || hit.score >= 0.5;
/** Имя сошлось: слегка похожие (Smeargle для Squirtle) рядом с ним — только шум. */
const NAME_FOUND = 0.8;
const NOISE = 0.01;

/**
 * Печати прочитанного имени, вероятные первыми; с другим HP — в конце. null — списка нет, искать надо в сети;
 * пустой ответ — карт с таким именем в списке нет.
 */
export async function listedCandidates(card: DetectedCard): Promise<Candidate[] | null> {
  const found = await searchList(card);
  if (!found) return null;
  const alike = found.hits.filter(isNamed);
  const read = alike.some((hit) => hit.name >= NAME_FOUND && hit.hp !== false);
  const named = read ? alike.filter((hit) => hit.name >= NAME_FOUND || hit.score >= NOISE) : alike;
  // Язык не определён, а номер сошёлся: другие печати не нужны, сама такая карта всё равно не выбирается
  const confirmed = found.approximate ? named.filter((hit) => hit.confirmed && hit.hp !== false) : [];
  const same = (confirmed.length > 0 ? confirmed : named.filter((hit) => hit.hp !== false)).slice(0, NAMED);
  const other = confirmed.length > 0 ? [] : named.filter((hit) => hit.hp === false).slice(0, OTHER_HP);
  return [...same, ...other].map((hit) => toCandidate(found, hit)).sort(byScore);
}

/**
 * Имя, похоже, прочитано неверно: карты с другим именем, но с тем же HP, типом, атаками и художником, вероятные
 * первыми. Только со сканом: какая из них на фото, решает сравнение с обложкой.
 */
export async function listedByStats(card: DetectedCard): Promise<Candidate[] | null> {
  const found = await searchList(card);
  if (!found) return null;
  const { atlas, hits } = found;
  return hits
    .filter((hit) => !isNamed(hit) && hit.hp === true && hit.type !== false && atlasPictures(atlas.card(hit.index), atlas.lang).length > 0)
    .slice(0, BY_STATS)
    .map((hit) => ({ ...toCandidate(found, hit), weak: true, byStats: true }));
}
