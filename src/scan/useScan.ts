import { useCallback, useEffect, useRef, useState } from 'react';
import { albumCard, underKnownId } from '@/lib/atlas/album';
import { atlasNow, openAtlas } from '@/lib/atlas/load';
import { warmUp } from '@/lib/atlas/match';
import { photoLooks, type Look } from '@/lib/card-look';
import {
  FIRST,
  UNLIMITED,
  mayHaveEdition,
  versionOptions,
  type CardVersion,
  type PrintContext,
} from '@/lib/card-version';
import { catalog } from '@/lib/catalog';
import {
  NO_NUMBER,
  PRINTED_LIMITS,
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
import { albumDocId, catalogFor, safeId, type CardLanguage } from '@/lib/languages';
import { MAX_OPTIONS, type Candidate, type DetectedCard } from '@/lib/matching';
import { PhotoError, cropCard, editionCrops, fitBoxes, preparePhoto, readingCrops } from '@/lib/photo';
import { loadJapanesePrices, type JapaneseRef } from '@/lib/jp-prices';
import { candidateArt } from '@/lib/card-art';
import { toUsdRate } from '@/lib/fx';
import { findPrice, inDollars, withFound, type PriceCard } from '@/lib/price-finder';
import { loadPrices, loadVersionPrices, needsVersionPrice, priceKey, type CardPrice } from '@/lib/prices';
import type { CardDetail } from '@/lib/tcgdex';
import { tcgplayerPrintings } from '@/lib/tcgplayer';
import { cropPhoto, queuePhotos } from '@/lib/my-photos';
import { addCards } from '@/lib/own-writes';
import { saveThumb } from '@/lib/thumbnails';
import { mergePrice } from '@/lib/useCardViews';
import { applyLikeness, comparePhoto, search, type Compared, type Found } from '@/scan/identify';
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

/**
 * Язык карты: прочитанный, а если карта нашлась в списке другого языка (китайские иероглифы модель приняла за
 * японские), — тот. Язык не определён, а карту выбрали сами в английском списке — английский.
 */
export function languageOf({ detected, pick }: Pick<ScanItem, 'detected' | 'pick'>): CardLanguage {
  const { tcgdex, exact } = catalogFor(detected.language);
  return !pick || pick.approximate || (exact && tcgdex === pick.lang) ? detected.language : pick.lang;
}

/** Что известно о печатях выбранной карты: карточка каталога, а пока её нет — список. */
const printsOf = (item: Pick<ScanItem, 'pick' | 'details'>): Pick<CardDetail, 'variants'> | undefined =>
  item.pick ? (item.details[item.pick.cardId] ?? item.pick) : undefined;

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
  const lang = languageOf(item);
  const promo = /-P$/i.test(detected.total ?? '');
  if (!pick) return { lang, catalog: null, setId: detected.setCode, promo };
  const category = item.details[pick.cardId]?.category ?? pick.category ?? null;
  if (pick.source === 'tcgdex') return { lang, catalog: pick.lang, setId: pick.setId, category };
  // У старых колод кода сета нет, у бустеров и промо он напечатан: «ADV3», «ADV-P»
  if (pick.source === 'tcgplayer' || pick.source === 'list') return { lang, catalog: null, setId: pick.setCode, category, printings: item.printings };
  return { lang, catalog: null, setId: pick.setId, promo, category };
}

/** Карта сканера для поиска цены (src/lib/price-finder.ts): выбранная печать или то, что напечатано. */
export function scanPriceCard(item: Pick<ScanItem, 'detected' | 'pick'>, print: CardVersion): PriceCard {
  const { detected, pick } = item;
  const art = pick ? candidateArt({ ...pick, approximate: false }) : null;
  const base: PriceCard = art
    ? {
        ...art,
        lang: pick!.approximate ? 'en' : languageOf(item),
        // Магазинам нужно напечатанное имя, а у товара TCGplayer оно бывает только английским
        name: pick!.source === 'tcgplayer' && pick!.name === pick!.englishName ? detected.name : art.name,
        englishName: art.englishName ?? detected.englishName,
        ...(pick!.source === 'tcgplayer' ? { total: afterSlash(pick!) } : {}),
      }
    : { lang: detected.language, catalog: null, set: detected.setCode, number: detected.number ?? '', total: detected.total, name: detected.name, englishName: detected.englishName };
  // Товар из списка — обычная карта; у узоров и штампов товар свой, его находит price-finder
  const plain = print.version === null || print.version === FIRST || print.version === UNLIMITED;
  const product = pick?.source === 'tcgplayer' ? Number(pick.cardId.replace(/^tp:/, '')) : plain ? pick?.product : null;
  return {
    ...base,
    ...(product ? { productId: product } : {}),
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
  const guess = variantFor(item.detected, printsOf(item));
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
  const { pick } = item;
  const lang = languageOf(item);
  const variant = variantFor(item.detected, printsOf(item));
  // Вырезка из фото — запасная обложка для этого браузера, если у базы скана нет
  const thumb = pick?.image ? null : item.thumb;
  if (pick?.source === 'tcgdex') {
    return { card: { docId: albumDocId(pick.cardId, lang), setId: safeId(pick.setId), lang, variant }, thumb };
  }
  // Карты вне каталога из списка: напечатанное известно точно, его пишет сам список
  const atlas = pick && atlasNow(pick.lang);
  const index = atlas ? atlas.find(pick.cardId) : -1;
  if (atlas && index >= 0) return { card: { ...albumCard(atlas, index, lang), variant }, thumb };
  const printed = pick ? foundPrint(item.detected, pick) : printedOf(item.detected);
  const { docId, setId } = customCard(lang, printed);
  return { card: { docId, setId, lang, variant, printed }, thumb: pick?.source === 'asia' ? item.thumb : thumb };
}

/** Что напечатано после дроби на карте из каталога TCGplayer: у промо — код. */
const afterSlash = (pick: Candidate) => pick.total ?? pick.setCode ?? (pick.printedTotal ? String(pick.printedTotal).padStart(3, '0') : null);

/** Напечатанное на карте, которую вне каталога нашла сеть: прочитанное, уточнённое базой. */
function foundPrint(detected: DetectedCard, pick: Candidate): PrintedCard {
  const printed: PrintedCard = { ...printedOf(detected), englishName: clip(pick.englishName ?? detected.englishName, PRINTED_LIMITS.englishName) };
  // Печать из японского каталога TCGplayer: номер, число карт и код промо — оттуда, по ним src/lib/card-art.ts найдёт обложку
  if (pick.source === 'tcgplayer') {
    return {
      ...printed,
      number: pick.localId.slice(0, PRINTED_LIMITS.number),
      total: clip(afterSlash(pick), PRINTED_LIMITS.total),
      setCode: clip(pick.setCode, PRINTED_LIMITS.setCode),
    };
  }
  // Имя и код сета сверены с Limitless (японские) или с официальным сайтом Pokémon Asia (тайваньские)
  return { ...printed, name: pick.name.slice(0, PRINTED_LIMITS.name), setCode: pick.setId.slice(0, PRINTED_LIMITS.setCode) };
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

/** Карта сразу после поиска: узнана по надписям, ждёт выбора или не нашлась. */
function fromFound({ decision, candidates, listed }: Found): Pick<ScanItem, 'status' | 'options' | 'pick' | 'likeness' | 'bestLook' | 'byLook'> {
  return {
    status: decision.status,
    // У узнанной карты — остальные печати, для «Другая печать»: список отдаёт их сразу
    options: decision.status === 'choose' ? decision.options : listed ? candidates.slice(0, MAX_OPTIONS) : [],
    pick: decision.status === 'ready' ? decision.pick : null,
    likeness: {},
    bestLook: null,
    byLook: false,
  };
}

/** Копия карты, которая уже лежит в альбоме как напечатана (её добавили до появления списка), ложится к ней же. */
function besideCopies(pick: Candidate | null, card: NewCard, owned: ReadonlyMap<string, OwnedCard>): NewCard {
  const atlas = pick && atlasNow(pick.lang);
  const index = atlas ? atlas.find(pick.cardId) : -1;
  return atlas && index >= 0 ? underKnownId(atlas, index, card, owned.values()) : card;
}

/** Открыть списки карт прочитанных языков, пока второй проход читает вырезки: поиск их уже не ждёт. */
function prepareLists(cards: readonly DetectedCard[]): void {
  for (const lang of new Set(cards.map((card) => catalogFor(card.language).tcgdex))) {
    if (lang) void openAtlas(lang).then((atlas) => atlas && warmUp(atlas));
  }
}

export function useScan(uid: string) {
  /** Ключ DeepSeek клуба: null — читается, '' — админ его не добавил */
  const clubKey = useClubDeepseekKey();
  const key = clubKey.key;
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [items, setItems] = useState<ScanItem[]>([]);
  const [adding, setAdding] = useState(false);
  /** ID записей альбома, куда легли карты последнего «Добавить»; null — ещё не добавляли */
  const [added, setAdded] = useState<readonly string[] | null>(null);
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
  /** Сверки узнанных карт с фото: их «Добавить» тоже ждёт, номер другой печати модель иногда вспоминает */
  const checks = useRef(new Map<string, Promise<void>>());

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
        total: candidate.total ?? (candidate.printedTotal ? String(candidate.printedTotal) : detected.total),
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
      const { box } = item.detected;
      const language = languageOf(item);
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

  /** Редкость вариантов на выбор, чтобы их было проще различить; у карт из списка она уже есть. */
  const describeOptions = useCallback(
    async (itemId: string, options: Candidate[]) => {
      const details = await Promise.all(
        options.map((option) =>
          option.source === 'tcgdex' && option.rarity === undefined ? catalog.card(option.cardId, option.lang).catch(() => null) : null,
        ),
      );
      const known = Object.fromEntries(details.filter((detail) => detail !== null).map((detail) => [detail.id, detail]));
      if (Object.keys(known).length > 0) updateItem(itemId, (item) => ({ details: { ...item.details, ...known } }));
    },
    [updateItem],
  );

  /**
   * Сравнить варианты с картой на фото (comparePhoto): самый похожий — первым, а если карта этим решена, она
   * выбирается сама, сменить можно. Узнанная по надписям сверяется со своей обложкой.
   */
  const rankOptions = useCallback(
    async (itemId: string, look: Look[] | null, detected: DetectedCard, found: Found) => {
      const settle = ({ options, extras, likeness, failed }: Compared, looking: boolean) => {
        const before = itemsNow.current.find((entry) => entry.id === itemId);
        if (!before) return;
        const { auto, ...next } = applyLikeness({ ...before, options }, likeness, extras);
        const switched = auto && auto.cardId !== before.pick?.cardId ? auto : null;
        updateItem(itemId, (current) => {
          // Человек мог уже выбрать карту, пока шло сравнение: тогда меняется только порядок
          if (switched && !current.manual && current.status !== 'skipped') {
            return { ...next, looking, status: 'ready', pick: switched, byLook: true, print: null, price: null };
          }
          const same = next.options.find((option) => option.cardId === current.pick?.cardId);
          return {
            ...next,
            looking,
            searchFailed: failed,
            status: current.status === 'not-found' ? next.status : current.status,
            // Уверенность в узнанной карте — уже с учётом фото
            pick: (!current.manual && same) || current.pick,
          };
        });
        if (switched && !before.manual) void enrich(itemId, switched, detected);
        void describeOptions(itemId, next.options);
      };
      updateItem(itemId, () => ({ looking: true }));
      const compared = await comparePhoto(look, detected, found, (step) => settle(step, true)).catch(() => null);
      if (compared) settle(compared, false);
      else updateItem(itemId, () => ({ looking: false }));
    },
    [updateItem, enrich, describeOptions],
  );

  /** Карта найдена: редкость, цена и сверка с фото. */
  const follow = useCallback(
    (item: Pick<ScanItem, 'id' | 'detected' | 'look'>, found: Found) => {
      const { decision } = found;
      if (decision.status === 'ready') void enrich(item.id, decision.pick, item.detected);
      if (decision.status === 'choose') void describeOptions(item.id, decision.options);
      const check = rankOptions(item.id, item.look, item.detected, found);
      if (decision.status === 'ready') checks.current.set(item.id, check);
    },
    [enrich, describeOptions, rankOptions],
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
        prepareLists(first);
        const detected = await readEachCard(key, photo.file, first, log);
        if (detected.length === 0) {
          updatePhoto(photo.id, { status: 'failed', message: 'На фото не нашлось карточек' });
          return;
        }
        updatePhoto(photo.id, { status: 'matching' });
        // Все карты фото ищутся сразу и встают в список вместе, по порядку на фото
        const found = await Promise.all(detected.map(search));
        const fresh = detected.map(
          (card, index): ScanItem => ({
            id: nextId(),
            photoId: photo.id,
            detected: card,
            ...fromFound(found[index]!),
            manual: false,
            details: {},
            price: null,
            thumb: cropCard(prepared.canvas, card.box, detected.length === 1),
            photo: cropPhoto(prepared.canvas, card.box, detected.length === 1),
            keepPhoto: false,
            searchFailed: found[index]!.failed,
            look: photoLooks(prepared.canvas, card.box, detected.length === 1),
            looking: false,
          }),
        );
        setItems((list) => [...list, ...fresh]);
        itemsNow.current = [...itemsNow.current, ...fresh];
        fresh.forEach((item, index) => follow(item, found[index]!));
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
  }, [photos, key, follow, updatePhoto]);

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
    void search(item.detected).then((found) => {
      updateItem(itemId, () => ({ ...fromFound(found), searchFailed: found.failed }));
      follow(item, found);
    });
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
      // Издание ещё ищется на фото, а узнанная карта сверяется с обложкой: без них карта легла бы не в ту запись
      await Promise.all([...checks.current.values()]);
      await Promise.all([...editions.current.values()]);
      const ready = itemsNow.current.filter((item) => item.status === 'ready');
      const entries = ready.map(toNewCard);
      const added = await addCards(uid, (album) => entries.map(({ card }, index) => besideCopies(ready[index]!.pick, card, album)));
      // Обложки нужны только в этом браузере: если не сохранились, альбом покажет заглушку
      await Promise.all(
        entries.map(({ thumb }, index) => (thumb ? saveThumb(added[index]!.docId, thumb).catch(() => undefined) : undefined)),
      );
      // Свои фото — в Google Drive, если он выбран в настройках: с «Моё фото» и у карт без скана
      await queuePhotos(
        ready.flatMap((item, index) =>
          item.photo && (item.keepPhoto || photoOnly(item))
            ? [{ docId: added[index]!.docId, dataUrl: item.photo, show: 'mine' as const }]
            : [],
        ),
      ).catch(() => undefined);
      setAdded(added.map(({ docId }) => docId));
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
    checks.current.clear();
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
