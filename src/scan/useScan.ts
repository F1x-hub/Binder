import { useCallback, useEffect, useRef, useState } from 'react';
import { LOOK_FLOOR, LOOK_LEAD, LOOK_LIKELY, likenessOf, lookVerdict, photoLooks, rankByLook, type Look } from '@/lib/card-look';
import {
  FIRST,
  UNLIMITED,
  mayHaveEdition,
  versionOptions,
  type CardVersion,
  type PrintContext,
} from '@/lib/card-version';
import { catalog, findByStats, findCandidates } from '@/lib/catalog';
import {
  NO_NUMBER,
  PRINTED_LIMITS,
  addToCollection,
  customCard,
  type NewCard,
  type OwnedCard,
  type PrintedCard,
  type Variant,
} from '@/lib/collection';
import { noteDeepseekFailure } from '@/lib/club-deepseek';
import { binderDb } from '@/lib/db';
import { useClubDeepseekKey } from '@/lib/useClubDeepseekKey';
import {
  mergePasses,
  readEdition,
  recognizeCards,
  recognizeErrorMessage,
  rereadCards,
  type EditionMark,
} from '@/lib/deepseek';
import { albumDocId } from '@/lib/languages';
import { byScore, decide, otherCard, statsAgree, type Candidate, type Decision, type DetectedCard, type EnergyType } from '@/lib/matching';
import { PhotoError, cropCard, editionCrops, fitBoxes, preparePhoto, readingCrops } from '@/lib/photo';
import { loadJapanesePrices, type JapaneseRef } from '@/lib/jp-prices';
import { candidateArt } from '@/lib/card-art';
import { toUsdRate } from '@/lib/fx';
import { findPrice, inDollars, withFound, type PriceCard } from '@/lib/price-finder';
import { loadPrices, loadVersionPrices, needsVersionPrice, priceKey, type CardPrice } from '@/lib/prices';
import type { CardDetail } from '@/lib/tcgdex';
import { tcgplayerPrintings } from '@/lib/tcgplayer';
import { cropPhoto, queuePhotos } from '@/lib/my-photos';
import { saveThumb } from '@/lib/thumbnails';
import { mergePrice } from '@/lib/useCardViews';
import { scanReport, type PhotoLog } from '@/scan/scan-report';

export type Photo = {
  id: string;
  file: File;
  status: 'waiting' | 'reading' | 'matching' | 'done' | 'failed';
  message?: string;
};

/** Одна карта с фото: узнана, ждёт выбора, не найдена или пропущена. */
export type ScanItem = {
  id: string;
  /** С какого фото карта: во вкладке её номер рисуется поверх этого фото */
  photoId: string;
  detected: DetectedCard;
  status: 'ready' | 'choose' | 'not-found' | 'skipped';
  options: Candidate[];
  /** Карта из базы; у готовой карты null — она добавится как напечатана, без базы */
  pick: Candidate | null;
  /** Выбрана или добавлена человеком, а не узнана сама */
  manual: boolean;
  /** Подробности из справочника по ID карты: редкость и варианты печати */
  details: Record<string, CardDetail>;
  price: CardPrice | null;
  /** Цена ещё ищется */
  pricing?: boolean;
  /** Вырезка карты из фото (WebP): обложка, если у карты нет скана в базе */
  thumb: string | null;
  /** Своё фото карты 720 px: уходит в Google Drive участника, если он хранит фото там */
  photo: string | null;
  /** «Моё фото»: сохранить фото в Drive и показывать его в альбоме вместо официального скана */
  keepPhoto: boolean;
  /** База карт не ответила: искать можно ещё раз */
  searchFailed: boolean;
  /** Отпечатки карты на фото (src/lib/card-look.ts): с ними варианты сравниваются с фото */
  look: Look[] | null;
  /** Сходство обложки каждого варианта с картой на фото: ID карты → от −1 до 1 */
  likeness: Record<string, number>;
  /** Варианты ещё сравниваются с фото */
  looking: boolean;
  /** Вариант, заметно больше других похожий на фото: «Похоже больше всего» */
  bestLook: string | null;
  /** Карта выбрана сама по сходству с фото, а не по прочитанному: её можно сменить */
  byLook: boolean;
  /** Метка «1 EDITION» на фото; reading — ещё ищем, null — не искали (у карты её не бывает) */
  edition?: EditionMark | 'reading' | null;
  /** Печати товара TCGplayer, если карта оттуда */
  printings?: string[] | null;
  /** Печать и версия карты: по метке на фото или выбранная человеком; null — как решит variantFor */
  print?: (CardVersion & { by: 'photo' | 'user' }) | null;
};

const samePrint = (a: CardVersion, b: CardVersion) => a.variant === b.variant && a.version === b.version;

let counter = 0;
const nextId = () => `${Date.now().toString(36)}-${(counter++).toString(36)}`;

/** Вариант печати для альбома: модель отличает голо от обычной, справочник знает, что бывает у карты. */
export function variantFor(detected: Pick<DetectedCard, 'holo'>, detail: Pick<CardDetail, 'variants'> | undefined): Variant {
  const variants = detail?.variants;
  if (detected.holo === true) return variants?.holo || !variants?.reverse ? 'holo' : 'reverse';
  if (variants && variants.normal === false && variants.holo) return 'holo';
  return 'normal';
}

/** Откуда карта, чтобы решить, бывает ли у неё первое издание (src/lib/card-version.ts). */
export function printContextOf(item: Pick<ScanItem, 'detected' | 'pick' | 'details' | 'printings'>): PrintContext {
  const { detected, pick } = item;
  const lang = detected.language;
  const promo = /-P$/i.test(detected.total ?? '');
  if (!pick) return { lang, catalog: null, setId: detected.setCode, promo };
  if (pick.source === 'tcgdex') {
    return { lang, catalog: pick.lang, setId: pick.setId, category: item.details[pick.cardId]?.category ?? null };
  }
  // У товаров TCGplayer без кода — старые колоды, с кодом — промо
  if (pick.source === 'tcgplayer') return { lang, catalog: null, setId: null, promo: Boolean(pick.setCode), printings: item.printings };
  return { lang, catalog: null, setId: pick.setId, promo };
}

/** Карта сканера для поиска цены (src/lib/price-finder.ts): выбранная печать или то, что напечатано. */
export function scanPriceCard(item: Pick<ScanItem, 'detected' | 'pick'>, print: CardVersion): PriceCard {
  const { detected, pick } = item;
  const art = pick ? candidateArt({ ...pick, approximate: false }) : null;
  const base: PriceCard = art
    ? // У товара TCGplayer имя английское, а магазинам нужно напечатанное; язык карты — как напечатан
      { ...art, lang: pick!.approximate ? 'en' : detected.language, name: pick!.source === 'tcgplayer' ? detected.name : art.name, englishName: art.englishName ?? detected.englishName }
    : { lang: detected.language, catalog: null, set: detected.setCode, number: detected.number ?? '', total: detected.total, name: detected.name, englishName: detected.englishName };
  return {
    ...base,
    ...(pick?.source === 'tcgplayer' ? { productId: Number(pick.cardId.replace(/^tp:/, '')), set: pick.setCode, total: pick.setCode ?? (pick.printedTotal ? String(pick.printedTotal).padStart(3, '0') : null) } : {}),
    variant: print.variant,
    ...(print.version ? { version: print.version } : {}),
  };
}

/** Из каких версий выбирать у этой карты. */
export function scanVersions(item: Pick<ScanItem, 'detected' | 'pick' | 'details' | 'printings'>): CardVersion[] {
  return versionOptions(item.pick ? item.details[item.pick.cardId] : undefined, printContextOf(item));
}

/** Печать и версия, с которыми карта ляжет в альбом. */
export function scanPrint(item: Pick<ScanItem, 'detected' | 'pick' | 'details' | 'printings' | 'print' | 'edition'>): CardVersion & { by: 'photo' | 'user' | null } {
  if (item.print?.by === 'user') return item.print;
  const guess = variantFor(item.detected, item.pick ? item.details[item.pick.cardId] : undefined);
  const options = scanVersions(item);
  const version = item.edition === 'first' ? FIRST : item.edition === 'none' ? UNLIMITED : null;
  const wanted = version ? options.filter((option) => option.version === version) : [];
  if (wanted.length > 0) return { ...(wanted.find((option) => option.variant === guess) ?? wanted[0]!), by: 'photo' };
  // Других версий у карты нет, а в базе она бывает только такой
  if (options.length === 1) return { ...options[0]!, by: null };
  return { variant: guess, version: null, by: null };
}

const clip = (value: string | null, max: number) => (value ? value.slice(0, max) : null);

/** Что напечатано на карте, в пределах длины из правил Firestore. */
export function printedOf(detected: DetectedCard): PrintedCard {
  return {
    name: detected.name.slice(0, PRINTED_LIMITS.name),
    englishName: clip(detected.englishName, PRINTED_LIMITS.englishName),
    number: detected.number?.slice(0, PRINTED_LIMITS.number) ?? NO_NUMBER,
    total: clip(detected.total, PRINTED_LIMITS.total),
    setCode: clip(detected.setCode, PRINTED_LIMITS.setCode),
  };
}

/**
 * Запись в альбом для готовой карты и обложка, которую надо сохранить в этом браузере:
 * только если у карты нет скана в базе.
 */
export function toNewCard(
  item: Pick<ScanItem, 'detected' | 'pick' | 'details' | 'thumb' | 'printings' | 'print' | 'edition'>,
): { card: NewCard; thumb: string | null } {
  const { card, thumb } = baseCard(item);
  const print = scanPrint(item);
  return {
    card: {
      ...card,
      variant: print.by ? print.variant : card.variant,
      ...(print.version ? { version: print.version } : {}),
      ...(print.by === 'user' ? { exact: true } : {}),
    },
    thumb,
  };
}

function baseCard(item: Pick<ScanItem, 'detected' | 'pick' | 'details' | 'thumb'>): { card: NewCard; thumb: string | null } {
  const lang = item.detected.language;
  const { pick } = item;
  if (pick?.source === 'tcgplayer') {
    // Печать из японского каталога TCGplayer: в альбом идёт напечатанное, но номер, число карт,
    // английское имя и код промо — из TCGplayer: по ним src/lib/card-art.ts найдёт обложку
    const printed: PrintedCard = {
      ...printedOf(item.detected),
      englishName: clip(pick.englishName ?? item.detected.englishName, PRINTED_LIMITS.englishName),
      number: pick.localId.slice(0, PRINTED_LIMITS.number),
      total: clip(pick.setCode ?? (pick.printedTotal ? String(pick.printedTotal).padStart(3, '0') : null), PRINTED_LIMITS.total),
      setCode: clip(pick.setCode, PRINTED_LIMITS.setCode),
    };
    const { docId, setId } = customCard(lang, printed);
    return { card: { docId, setId, lang, variant: variantFor(item.detected, undefined), printed }, thumb: pick.image ? null : item.thumb };
  }
  if (pick?.source === 'limitless' || pick?.source === 'asia') {
    // Карты нет в TCGdex: в альбом идёт напечатанное, но имя и код сета — сверенные с Limitless
    // (японские) или с официальным сайтом Pokémon Asia (тайваньские)
    const printed: PrintedCard = {
      ...printedOf(item.detected),
      name: pick.name.slice(0, PRINTED_LIMITS.name),
      englishName: clip(pick.englishName ?? item.detected.englishName, PRINTED_LIMITS.englishName),
      setCode: pick.setId.slice(0, PRINTED_LIMITS.setCode),
    };
    const { docId, setId } = customCard(lang, printed);
    return { card: { docId, setId, lang, variant: variantFor(item.detected, undefined), printed }, thumb: item.thumb };
  }
  if (pick) {
    return {
      card: {
        docId: albumDocId(pick.cardId, lang),
        setId: pick.setId,
        lang,
        variant: variantFor(item.detected, item.details[pick.cardId]),
      },
      thumb: pick.image ? null : item.thumb,
    };
  }
  const printed = printedOf(item.detected);
  const { docId, setId } = customCard(lang, printed);
  return { card: { docId, setId, lang, variant: variantFor(item.detected, undefined), printed }, thumb: item.thumb };
}

/** У карты нет официального скана ни в TCGdex, ни в Limitless: своё фото — единственная картинка. */
export function photoOnly(item: Pick<ScanItem, 'pick'>): boolean {
  return !item.pick || (!item.pick.image && item.pick.source !== 'limitless');
}

/**
 * Второй проход для фото с несколькими картами (страница биндера): рамки первого прохода подгоняются
 * к краям карт, и каждая карта вырезается по своей рамке из исходного файла, увеличивается до ~1000 px и читается заново.
 * На общем фото у карты слишком мало пикселей: мелкий номер и код сета не читаются, имена
 * соседних карт путаются. Прочитанное с вырезки заменяет первый проход, рамка остаётся;
 * рубашка выбрасывается; где второй проход не удался, остаётся первый.
 */
export async function readEachCard(key: string, file: Blob, detected: DetectedCard[], log?: PhotoLog): Promise<DetectedCard[]> {
  if (detected.length < 2) return detected;
  // Рамки модели стоят выше карт нижних рядов: без подгонки у них срезались номер и метка издания
  const boxes = await fitBoxes(file, detected.map((card) => card.box));
  const fitted = detected.map((card, index) => ({ ...card, box: boxes[index] ?? null }));
  const crops = await readingCrops(file, boxes);
  if (crops.every((crop) => crop === null)) return fitted;
  const rereads = await rereadCards(key, crops, (batch) => log?.secondPass.push(batch));
  return mergePasses(fitted, rereads);
}

/**
 * Кандидаты для прочитанной карты. Если два прохода назвали её по-разному (`alt`), ищутся оба
 * чтения, и ни один кандидат не узнаётся сам по оценке (weak): какое чтение верное, решают HP
 * и сходство с фото. HP и тип каждого кандидата сверены с тем чтением, по которому он найден.
 */
export async function candidatesOf(card: DetectedCard): Promise<Candidate[]> {
  const main = await findCandidates(card);
  if (!card.alt) return main;
  const other = await findCandidates({ ...card.alt, box: card.box }).catch(() => []);
  const byId = new Map<string, Candidate>();
  for (const candidate of [...main, ...other]) {
    const known = byId.get(candidate.cardId);
    if (!known || byScore(candidate, known) < 0) byId.set(candidate.cardId, { ...candidate, weak: true });
  }
  return [...byId.values()].sort(byScore);
}

/** Поиск в базе; если база не ответила, карта не найдена, но искать можно снова. */
export async function search(card: DetectedCard): Promise<{ decision: Decision; failed: boolean }> {
  try {
    return { decision: decide(await candidatesOf(card), card.confidence), failed: false };
  } catch {
    return { decision: { status: 'not-found' }, failed: true };
  }
}

function fromDecision(
  decision: Decision,
): Pick<ScanItem, 'status' | 'options' | 'pick' | 'likeness' | 'bestLook' | 'byLook'> {
  return {
    status: decision.status,
    options: decision.status === 'choose' ? decision.options : [],
    pick: decision.status === 'ready' ? decision.pick : null,
    likeness: {},
    bestLook: null,
    byLook: false,
  };
}

/**
 * Имя, похоже, прочитано неверно: на карте прочитаны HP и тип, а у каждой печати этого имени HP
 * известен и расходится (ゾロア HP 70 прочитана как «ソルロック», у печатей Solrock HP 110). Или печатей
 * с таким именем нет вовсе. Печать с неизвестным HP (у карточки нет поля) — не расхождение.
 * Тогда сканер ищет карту по HP, типу и художнику (findByStats).
 */
export function nameMisread(detected: Pick<DetectedCard, 'hp' | 'type'>, options: readonly Candidate[]): boolean {
  if (!detected.hp || !detected.type) return false;
  const named = options.filter((option) => !option.byStats);
  return named.length === 0 || named.every((option) => Boolean(option.hp) && statsAgree(detected, option) === false);
}

const TYPE_LABELS: Record<EnergyType, string> = {
  Grass: 'трава',
  Fire: 'огонь',
  Water: 'вода',
  Lightning: 'молния',
  Psychic: 'психика',
  Fighting: 'боевой',
  Darkness: 'тьма',
  Metal: 'металл',
  Fairy: 'фея',
  Dragon: 'дракон',
  Colorless: 'бесцветный',
};

/**
 * Пояснение к выбору, если ни одна печать прочитанного имени не сошлась по HP и типу:
 * «На карте HP 70, а у печатей «ソルロック» — 110: имя, похоже, прочитано неверно». Если по HP
 * и типу нашлись похожие на фото карты, сказано, что они ниже; если нет — что такой печати в
 * базе, может быть, нет (フライゴン HP 100 эпохи ex). null — пояснять нечего.
 */
export function misreadNote(
  detected: Pick<DetectedCard, 'name' | 'hp' | 'type'>,
  options: readonly Candidate[],
): string | null {
  const named = options.filter((option) => !option.byStats && option.hp);
  if (!detected.hp || named.length === 0 || !nameMisread(detected, options)) return null;
  const hps = [...new Set(named.map((option) => option.hp!))].sort((a, b) => b - a);
  const theirs = hps.length > 3 ? `${hps.slice(0, 3).join(', ')} и другие` : hps.join(', ');
  const sameHp = hps.includes(detected.hp);
  const kind = detected.type ? ` и типом «${TYPE_LABELS[detected.type]}»` : '';
  const ours = detected.type ? `HP ${detected.hp}, тип «${TYPE_LABELS[detected.type]}»` : `HP ${detected.hp}`;
  // Печать с тем же HP разошлась по типу: так и сказать, иначе HP выглядел бы совпавшим
  const head = `На карте ${ours}, а у печатей «${detected.name}» — HP ${theirs}${sameHp ? ' и другой тип' : ''}`;
  return options.some((option) => option.byStats)
    ? `${head}: имя, похоже, прочитано неверно. Ниже — карты с HP ${detected.hp}${kind}, похожие на фото.`
    : `${head}: такой печати в базе может не быть, или имя прочитано неверно. Найди карту поиском или добавь как напечатана.`;
}

/** Почти одинаковое сходство с фото: одна картинка у двух печатей (обычная и голо промо 032 и 033/ADV-P). */
const LOOK_TIE = 0.05;

/**
 * Если два соседних варианта похожи на фото почти одинаково (разница меньше LOOK_TIE), выше тот, чья
 * оценка заметно больше (на 0.1 и больше: обычно совпал прочитанный номер). フライゴン HP 120 «033»:
 * 032/ADV-P (без голо) — 0.807, 033/ADV-P (голо) — 0.769, у 033 номер совпал — он первый.
 */
export function breakLookTies(options: readonly Candidate[], likeness: Record<string, number>): Candidate[] {
  const result = [...options];
  for (let index = 0; index + 1 < result.length; index++) {
    const [a, b] = [result[index]!, result[index + 1]!];
    const [la, lb] = [likeness[a.cardId], likeness[b.cardId]];
    if (la === undefined || lb === undefined || la - lb >= LOOK_TIE || b.score - a.score < 0.1) continue;
    result[index] = b;
    result[index + 1] = a;
  }
  return result;
}

/**
 * Какие находки поиска по HP и типу оставить. Самая похожая на фото — если она от LOOK_FLOOR (0.35)
 * и заметно лучше следующей находки (на LOOK_LEAD, 0.12): ゾロア SV6a-072 — 0.448 против 0.228.
 * Остальные — только от LOOK_LIKELY (0.45). Две случайные карты по 0.38 без отрыва (у フライゴン HP 100)
 * не проходят. Не больше шести, по сходству.
 */
export function keptExtras(extras: readonly Candidate[], likeness: Record<string, number>): Candidate[] {
  const ranked = extras
    .filter((extra) => likeness[extra.cardId] !== undefined)
    .sort((a, b) => likeness[b.cardId]! - likeness[a.cardId]!);
  const [best, second] = ranked;
  const leader = best && likeness[best.cardId]! >= LOOK_FLOOR && likeness[best.cardId]! - (second ? likeness[second.cardId]! : 0) >= LOOK_LEAD;
  return ranked.filter((extra, index) => (index === 0 && leader) || likeness[extra.cardId]! >= LOOK_LIKELY).slice(0, STATS_KEEP);
}

/** Сколько карт поиска по HP и типу оставить в вариантах: только похожие на фото, лучшие. */
const STATS_KEEP = 6;

/**
 * Варианты по сходству с фото. Карты поиска по HP и типу (`extras`) добавляются, только если
 * заметно похожи на фото (от LOOK_LIKELY, 0.45: при 0.38 попадались случайные карты), не больше шести. Порядок — по группам, внутри группы по
 * сходству: печати имени, не разошедшиеся по HP и типу; потом находки поиска по HP и типу;
 * в конце печати с другим HP или типом. Печать имени с тем же HP никогда не уступает место
 * находке по HP (поиск по HP и включается, только если таких печатей нет).
 */
export function orderOptions(options: readonly Candidate[], extras: readonly Candidate[], likeness: Record<string, number>): Candidate[] {
  const have = new Set(options.map((option) => option.cardId));
  const kept = keptExtras(
    extras.filter((extra) => !have.has(extra.cardId)),
    likeness,
  );
  const ranked = breakLookTies(rankByLook([...options, ...kept], likeness), likeness);
  const group = (option: Candidate) => (otherCard(option) ? 2 : option.byStats ? 1 : 0);
  return [0, 1, 2].flatMap((wanted) => ranked.filter((option) => group(option) === wanted));
}

/**
 * Что сделать с вариантами после сравнения с фото: новый порядок, самый похожий и, если он
 * выигрывает с большим отрывом, — выбрать его сам. Похожую карту (язык не узнан) — никогда:
 * она не та же карта. Печать с другим HP или типом не бывает «самой похожей»: это другая карта.
 * Ненайденная карта, у которой нашлись похожие по HP и типу, переходит к выбору.
 */
export function applyLikeness(
  item: Pick<ScanItem, 'status' | 'options' | 'manual'>,
  likeness: Record<string, number>,
  extras: readonly Candidate[] = [],
): Pick<ScanItem, 'options' | 'likeness' | 'bestLook' | 'looking' | 'status'> & {
  auto: Candidate | null;
} {
  const options = orderOptions(item.options, extras, likeness);
  // Отрыв считается от всех вариантов, и с другим HP тоже: иначе печать, похожая на 0.56, «выигрывала»
  // у пустоты, когда вторая по сходству (0.49) разошлась по HP, и выбиралась сама (ナックラー δ на
  // странице Trapinch — печать, которой в базе нет). Самой похожей печать с другим HP не бывает.
  const verdict = lookVerdict(likeness);
  const best = options.find((option) => option.cardId === verdict.best && !otherCard(option)) ?? null;
  const status = item.status === 'not-found' && options.length > 0 ? 'choose' : item.status;
  const auto = verdict.sure && best && !best.approximate && status === 'choose' && !item.manual ? best : null;
  return {
    options,
    likeness,
    bestLook: best?.cardId ?? null,
    looking: false,
    status,
    auto,
  };
}

/**
 * Сравнение вариантов с картой на фото; если имя, похоже, прочитано неверно (nameMisread),
 * в сравнение идут и карты поиска по HP, типу и художнику (findByStats). Общая для сканера
 * и стенда проверки на настоящих фото (.output/stand-real).
 */
export async function comparePhoto(
  look: Look[],
  detected: DetectedCard,
  options: readonly Candidate[],
): Promise<{ likeness: Record<string, number>; extras: Candidate[] }> {
  const extras = nameMisread(detected, options) ? await findByStats(detected).catch(() => []) : [];
  const have = new Set(options.map((option) => option.cardId));
  const pool = [...options, ...extras.filter((extra) => !have.has(extra.cardId))];
  const likeness = pool.length > 0 ? await likenessOf(look, pool).catch(() => ({})) : {};
  return { likeness, extras };
}

export function useScan(uid: string, owned: ReadonlyMap<string, OwnedCard>) {
  /** Ключ DeepSeek клуба: null — читается, '' — админ его не добавил */
  const clubKey = useClubDeepseekKey();
  const key = clubKey.key;
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [items, setItems] = useState<ScanItem[]>([]);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const working = useRef(false);
  /** Сырые ответы модели по фото — для «Скопировать отчёт скана»; живут, пока открыт сканер */
  const logs = useRef<Record<string, PhotoLog>>({});
  /** Карты на сейчас: сравнение с фото кончается позже и проверяет, что карту ещё не выбрали */
  const itemsNow = useRef(items);
  itemsNow.current = items;
  const photosNow = useRef(photos);
  photosNow.current = photos;
  /** Поиски метки первого издания по картам: «Добавить» ждёт те, что ещё идут */
  const editions = useRef(new Map<string, Promise<void>>());

  const updateItem = useCallback((id: string, patch: (item: ScanItem) => Partial<ScanItem>) => {
    const apply = (list: ScanItem[]) => list.map((item) => (item.id === id ? { ...item, ...patch(item) } : item));
    // Сразу и в itemsNow: поиск метки и «Добавить» читают карту, не дожидаясь перерисовки
    itemsNow.current = apply(itemsNow.current);
    setItems(apply);
  }, []);

  const updatePhoto = useCallback((id: string, patch: Partial<Photo>) => {
    setPhotos((list) => list.map((photo) => (photo.id === id ? { ...photo, ...patch } : photo)));
  }, []);

  /**
   * Редкость, вариант печати и цена выбранной карты. Из TCGdex — редкость и цена, у японских
   * карт (из TCGdex и из Limitless) — ещё доллары JustTCG. У похожей карты цены нет:
   * она была бы чужой.
   */
  const loadPrice = useCallback(
    async (itemId: string, candidate: Candidate, detected: DetectedCard, print: CardVersion) => {
      const fromTcgdex = candidate.source === 'tcgdex';
      const japanese: JapaneseRef = {
        key: 'pick',
        setCode: candidate.setId,
        number: candidate.localId,
        total: candidate.printedTotal ? String(candidate.printedTotal) : detected.total,
        englishName: candidate.englishName ?? detected.englishName,
        printing: print.variant,
        version: print.version,
        verifyName: false,
      };
      const own = { docId: 'pick', cardId: candidate.cardId, catalog: candidate.lang, ...print };
      const special = fromTcgdex && !candidate.approximate && needsVersionPrice(own);
      const [prices, versions, dollars] = await Promise.all([
        fromTcgdex && !candidate.approximate
          ? loadPrices(binderDb(), [{ cardId: candidate.cardId, setId: candidate.setId, lang: candidate.lang }]).catch(
              () => new Map<string, CardPrice>(),
            )
          : new Map<string, CardPrice>(),
        special ? loadVersionPrices([own]) : new Map<string, CardPrice>(),
        candidate.lang === 'ja' && !candidate.approximate && candidate.source !== 'tcgplayer'
          ? loadJapanesePrices(binderDb(), [japanese]).catch(() => new Map<string, number>())
          : new Map<string, number>(),
      ]);
      // Цена 1-го издания или узора — своя; если её нет, общая цена карты была бы чужой
      const shared = special && print.version && print.version !== UNLIMITED ? null : (prices.get(priceKey(candidate.lang, candidate.cardId)) ?? null);
      const known = mergePrice(versions.get('pick') ?? shared, dollars.get('pick') ?? null);
      // Пока грузилась цена, могли выбрать другую карту или версию
      const show = (price: CardPrice | null, pricing: boolean) =>
        updateItem(itemId, (item) => (item.pick?.cardId === candidate.cardId && samePrint(scanPrint(item), print) ? { price, pricing } : {}));
      const rate = known?.u == null && known?.e != null ? await toUsdRate('EUR').catch(() => null) : null;
      show(inDollars(known, rate), known?.u == null);
      if (known?.u != null) return;
      const found = await findPrice(scanPriceCard({ detected, pick: candidate }, print)).catch(() => null);
      show(withFound(known, found, candidate.approximate, rate), false);
    },
    [updateItem],
  );

  /**
   * Метка «1 EDITION» на фото: один запрос на карту, и только если у неё бывает первое издание.
   * Ответ остаётся у карты, даже если потом выбрали другую печать.
   */
  const findEdition = useCallback(
    (itemId: string): Promise<void> => {
      const running = editions.current.get(itemId);
      if (running) return running;
      const item = itemsNow.current.find((entry) => entry.id === itemId);
      const file = item && photosNow.current.find((photo) => photo.id === item.photoId)?.file;
      if (!item || !file || !key || !mayHaveEdition(printContextOf(item))) return Promise.resolve();
      const { language, box } = item.detected;
      const style = language === 'ja' || language === 'ko' ? 'asian' : 'western';
      updateItem(itemId, () => ({ edition: 'reading' }));
      const task = (async () => {
        let mark: EditionMark = 'unclear';
        const crops = await editionCrops(file, box, style);
        if (crops) {
          const log = logs.current[item.photoId];
          mark = await readEdition(key, crops, style, (raw) => log && (log.editions ??= []).push({ card: item.detected.name, raw })).catch(
            () => 'unclear' as const,
          );
        }
        updateItem(itemId, () => ({ edition: mark }));
      })();
      editions.current.set(itemId, task);
      return task;
    },
    [key, updateItem],
  );

  /**
   * Что нужно знать о выбранной карте: карточка TCGdex (редкость, версии), метка издания на фото и
   * цена именно этой версии.
   */
  const enrich = useCallback(
    async (itemId: string, candidate: Candidate | null, detected: DetectedCard) => {
      if (candidate) {
        const [detail, printings] = await Promise.all([
          candidate.source === 'tcgdex' ? catalog.card(candidate.cardId, candidate.lang).catch(() => null) : null,
          candidate.source === 'tcgplayer' ? tcgplayerPrintings(Number(candidate.cardId.replace(/^tp:/, ''))).catch(() => null) : null,
        ]);
        updateItem(itemId, (item) => ({
          details: detail ? { ...item.details, [candidate.cardId]: detail } : item.details,
          printings,
        }));
      }
      await findEdition(itemId);
      const item = itemsNow.current.find((entry) => entry.id === itemId);
      if (candidate && item?.pick?.cardId === candidate.cardId) await loadPrice(itemId, candidate, detected, scanPrint(item));
      // Карты нет в базах: цена ищется по напечатанному
      if (!candidate && item && !item.pick && item.status === 'ready') {
        updateItem(itemId, () => ({ pricing: true }));
        const found = await findPrice(scanPriceCard(item, scanPrint(item))).catch(() => null);
        updateItem(itemId, (now) => (now.pick ? {} : { price: withFound(null, found), pricing: false }));
      }
    },
    [updateItem, findEdition, loadPrice],
  );

  /** Редкость вариантов на выбор, чтобы их было проще различить. */
  const describeOptions = useCallback(
    async (itemId: string, options: Candidate[]) => {
      const details = await Promise.all(
        options.map((option) =>
          option.source === 'tcgdex' ? catalog.card(option.cardId, option.lang).catch(() => null) : null,
        ),
      );
      const known = Object.fromEntries(details.filter((detail) => detail !== null).map((detail) => [detail.id, detail]));
      updateItem(itemId, (item) => ({ details: { ...item.details, ...known } }));
    },
    [updateItem],
  );

  /**
   * Сравнить варианты с картой на фото (src/lib/card-look.ts): самый похожий — первым, а если
   * он выигрывает с большим отрывом, карта выбирается сама («Похоже на фото»), сменить можно.
   */
  const rankOptions = useCallback(
    async (itemId: string, look: Look[] | null, detected: DetectedCard, options: Candidate[]) => {
      if (!look || (options.length < 2 && !nameMisread(detected, options))) return;
      updateItem(itemId, () => ({ looking: true }));
      const { likeness, extras } = await comparePhoto(look, detected, options);
      const have = new Set(options.map((option) => option.cardId));
      const item = itemsNow.current.find((entry) => entry.id === itemId);
      if (!item) return;
      const { auto, ...next } = applyLikeness(item, likeness, extras);
      const kept = next.options.filter((option) => option.byStats && !have.has(option.cardId));
      updateItem(itemId, (current) => {
        if (auto && (current.status === 'choose' || current.status === 'not-found') && !current.manual) return { ...next, status: 'ready', pick: auto, byLook: true, price: null };
        // Человек мог уже выбрать карту, пока шло сравнение: тогда меняется только порядок
        const options = orderOptions(current.options, extras, likeness);
        return { ...next, options, status: current.status === 'not-found' && options.length > 0 ? 'choose' : current.status };
      });
      if (auto && (item.status === 'choose' || item.status === 'not-found')) void enrich(itemId, auto, item.detected);
      if (kept.length > 0) void describeOptions(itemId, kept);
    },
    [updateItem, enrich, describeOptions],
  );

  const settle = useCallback(
    (itemId: string, detected: DetectedCard, decision: Decision, failed: boolean, look: Look[] | null) => {
      const next = fromDecision(decision);
      updateItem(itemId, () => ({ ...next, searchFailed: failed }));
      if (next.pick) void enrich(itemId, next.pick, detected);
      if (next.options.length > 0) void describeOptions(itemId, next.options);
      if (next.status !== 'ready') void rankOptions(itemId, look, detected, next.options);
    },
    [updateItem, enrich, describeOptions, rankOptions],
  );

  // Очередь фото обрабатывается по одному: так видно прогресс и не уходит лишних запросов
  useEffect(() => {
    if (working.current || !key) return;
    const photo = photos.find((item) => item.status === 'waiting');
    if (!photo) return;
    working.current = true;
    void (async () => {
      try {
        updatePhoto(photo.id, { status: 'reading' });
        const prepared = await preparePhoto(photo.file);
        const log: PhotoLog = { firstPass: null, secondPass: [] };
        logs.current[photo.id] = log;
        const first = await recognizeCards(key, prepared.dataUrl, (content) => {
          log.firstPass = content;
        });
        const detected = await readEachCard(key, photo.file, first, log);
        if (detected.length === 0) {
          updatePhoto(photo.id, { status: 'failed', message: 'На фото не нашлось карточек' });
          return;
        }
        updatePhoto(photo.id, { status: 'matching' });
        for (const card of detected) {
          const { decision, failed } = await search(card);
          const item: ScanItem = {
            id: nextId(),
            photoId: photo.id,
            detected: card,
            ...fromDecision(decision),
            manual: false,
            details: {},
            price: null,
            thumb: cropCard(prepared.canvas, card.box, detected.length === 1),
            photo: cropPhoto(prepared.canvas, card.box, detected.length === 1),
            keepPhoto: false,
            searchFailed: failed,
            look: photoLooks(prepared.canvas, card.box, detected.length === 1),
            looking: false,
          };
          setItems((list) => [...list, item]);
          itemsNow.current = [...itemsNow.current, item];
          if (item.pick) void enrich(item.id, item.pick, card);
          if (item.options.length > 0) void describeOptions(item.id, item.options);
          if (item.status !== 'ready') void rankOptions(item.id, item.look, card, item.options);
        }
        updatePhoto(photo.id, { status: 'done' });
      } catch (failure) {
        noteDeepseekFailure(failure);
        const message = failure instanceof PhotoError ? failure.message : recognizeErrorMessage(failure);
        updatePhoto(photo.id, { status: 'failed', message });
      } finally {
        working.current = false;
        setPhotos((list) => [...list]); // разбудить эффект ради следующего фото
      }
    })();
  }, [photos, key, enrich, describeOptions, rankOptions, updatePhoto]);

  const addPhotos = useCallback((files: File[]) => {
    if (files.length === 0) return;
    setAdded(null);
    setError(null);
    setPhotos((list) => [...list, ...files.map((file) => ({ id: nextId(), file, status: 'waiting' as const }))]);
  }, []);

  const choose = (itemId: string, candidate: Candidate) => {
    const item = items.find((entry) => entry.id === itemId);
    updateItem(itemId, () => ({
      status: 'ready',
      pick: candidate,
      manual: true,
      byLook: false,
      print: null,
      price: null,
    }));
    if (item) void enrich(itemId, candidate, item.detected);
  };

  /** Добавить карту как напечатана: в базе её нет или ни один вариант не подошёл. */
  const addAsPrinted = (itemId: string) => {
    updateItem(itemId, () => ({
      status: 'ready',
      pick: null,
      manual: true,
      byLook: false,
      print: null,
      price: null,
    }));
    const item = itemsNow.current.find((entry) => entry.id === itemId);
    if (item) void enrich(itemId, null, item.detected);
  };

  /** Печать и версия карты, выбранные человеком: цена перечитывается для этой версии. */
  const setPrint = (itemId: string, print: CardVersion) => {
    updateItem(itemId, () => ({ print: { ...print, by: 'user' }, price: null }));
    const item = itemsNow.current.find((entry) => entry.id === itemId);
    if (item?.pick) void loadPrice(itemId, item.pick, item.detected, print);
    else if (item) void enrich(itemId, null, item.detected);
  };

  /** «Другая печать»: снова выбор из тех же вариантов (у карты, выбранной по фото или вручную). */
  const reopen = (itemId: string) =>
    updateItem(itemId, (item) =>
      item.options.length > 0
        ? {
            status: 'choose',
            pick: null,
            manual: false,
            byLook: false,
            print: null,
            price: null,
          }
        : {},
    );

  const retry = (itemId: string) => {
    const item = items.find((entry) => entry.id === itemId);
    if (!item) return;
    updateItem(itemId, () => ({ searchFailed: false }));
    void search(item.detected).then(({ decision, failed }) => settle(itemId, item.detected, decision, failed, item.look));
  };

  const skip = (itemId: string) => updateItem(itemId, () => ({ status: 'skipped' }));

  /** «Официальный скан» или «Моё фото» для этой карты (с Google Drive в настройках). */
  const setKeepPhoto = (itemId: string, keep: boolean) => updateItem(itemId, () => ({ keepPhoto: keep }));

  const ready = items.filter((item) => item.status === 'ready');
  const pending = items.find((item) => item.status === 'choose') ?? null;
  const missing = items.find((item) => item.status === 'not-found') ?? null;
  const finished = photos.filter((photo) => photo.status === 'done' || photo.status === 'failed').length;
  const busy = photos.some((photo) => ['waiting', 'reading', 'matching'].includes(photo.status));

  const addAll = async () => {
    setAdding(true);
    setError(null);
    try {
      // Издание ещё ищется на фото: без него карта легла бы не в ту запись
      await Promise.all([...editions.current.values()]);
      const ready = itemsNow.current.filter((item) => item.status === 'ready');
      const entries = ready.map(toNewCard);
      await addToCollection(
        binderDb(),
        uid,
        entries.map((entry) => entry.card),
        owned,
      );
      // Обложки нужны только в этом браузере: если не сохранились, альбом покажет заглушку
      await Promise.all(
        entries.map((entry) => (entry.thumb ? saveThumb(entry.card.docId, entry.thumb).catch(() => undefined) : undefined)),
      );
      // Свои фото — в Google Drive, если он выбран в настройках: с «Моё фото» и у карт без скана
      await queuePhotos(
        ready.flatMap((item, index) =>
          item.photo && (item.keepPhoto || photoOnly(item))
            ? [{ docId: entries[index]!.card.docId, dataUrl: item.photo, show: 'mine' as const }]
            : [],
        ),
      ).catch(() => undefined);
      setAdded(entries.length);
      setItems([]);
      setPhotos([]);
    } catch {
      setError('Не получилось добавить карточки. Проверь интернет и попробуй ещё раз.');
    } finally {
      setAdding(false);
    }
  };

  /** Отчёт скана без картинок (src/scan/scan-report.ts): владелец пришлёт его, и ошибка уйдёт в тесты. */
  const report = () => scanReport(photos, items, logs.current);

  const reset = () => {
    logs.current = {};
    editions.current.clear();
    setItems([]);
    setPhotos([]);
    setAdded(null);
    setError(null);
  };

  return {
    key,
    /** Ключ клуба не прочитался (нет связи) и перечитать его */
    keyFailed: clubKey.failed,
    retryKey: clubKey.retry,
    photos,
    /** Все карты по порядку распознавания, с пропущенными: вкладка показывает их списком */
    items,
    ready,
    pending,
    missing,
    finished,
    busy,
    adding,
    added,
    error,
    addPhotos,
    choose,
    addAsPrinted,
    reopen,
    retry,
    skip,
    setKeepPhoto,
    setPrint,
    addAll,
    reset,
    report,
  };
}
