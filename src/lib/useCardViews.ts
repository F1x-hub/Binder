import { UNLIMITED } from '@/lib/card-version';
import { useEffect, useRef, useState } from 'react';
import { findTwCard } from '@/lib/asia-tw';
import { catalog } from '@/lib/catalog';
import { cnCatalog } from '@/lib/cn-catalog';
import { NO_NUMBER, setKey, type OwnedCard } from '@/lib/collection';
import { binderDb } from '@/lib/db';
import { catalogFor, type TcgdexLanguage } from '@/lib/languages';
import { loadJapanesePrices, type JapaneseRef } from '@/lib/jp-prices';
import { englishNameOf, findJapaneseCard, tcgdexJaLimitless, type LimitlessRef } from '@/lib/limitless';
import { nameVerdict } from '@/lib/matching';
import { toUsdRate } from '@/lib/fx';
import { findPrice, inDollars, priceCardOfView, withFound } from '@/lib/price-finder';
import { loadPrices, loadVersionPrices, mapLimit, needsVersionPrice, priceKey, type CardPrice } from '@/lib/prices';
import { liveSetName, needsLiveSetName } from '@/lib/set-names-live';
import type { SetDetail } from '@/lib/tcgdex';
import { loadThumbs } from '@/lib/thumbnails';

/** Карта альбома вместе с тем, что о ней знает справочник, её ценой и обложкой из фото. */
export type CardView = OwnedCard & {
  name: string;
  /** Английское имя, если карта не на английском: у карт вне базы — из скана, у японских карт TCGdex — перевод Limitless */
  englishName: string | null;
  localId: string;
  image?: string;
  /** Обложка из фото этого браузера: показывается, если у карты нет скана в базе */
  thumb: string | null;
  /** Имя сета в каталоге, на его языке; показывать — через setNames (src/lib/set-names.ts) */
  setName: string;
  /** Английское имя нового сета из сети, если в таблице имён его ещё нет */
  setEnglish?: string | null;
  printedTotal: number | null;
  releaseDate: string | null;
  price: CardPrice | null;
  /** Цена ещё ищется у TCGplayer и магазинов (src/lib/price-finder.ts) */
  pricing?: boolean;
  /** Не та же карта, а похожая из английской базы: язык карты не определён */
  approximate: boolean;
  /** Где взять скан в Limitless TCG, если в TCGdex его нет */
  limitless: LimitlessRef | null;
};

function viewOf(card: OwnedCard, set: SetDetail | null, thumb: string | null): CardView {
  const { printed } = card;
  if (printed || !card.cardId) {
    const total = printed?.total && /^\d+$/.test(printed.total) ? Number(printed.total) : null;
    return {
      ...card,
      name: printed?.name ?? card.docId,
      englishName: printed?.englishName && printed.englishName !== printed.name ? printed.englishName : null,
      // Номер не прочитан при скане (NO_NUMBER): номера нет, а не «?»
      localId: printed && printed.number !== NO_NUMBER ? printed.number : '',
      thumb,
      setName: printed?.setCode ?? 'Без сета',
      printedTotal: total,
      releaseDate: null,
      price: null,
      approximate: false,
      // Скан Limitless появится после сверки имени (verifiedLimitless)
      limitless: null,
    };
  }
  const brief = set?.cards.find((item) => item.id === card.cardId);
  const localId = brief?.localId ?? '';
  let limitless: LimitlessRef | null = null;
  // Код Limitless — по таблице: у промо и части сетов BW/XY он не равен ID сета TCGdex
  const jaCode = localId && card.catalog === 'ja' ? tcgdexJaLimitless(card.setId, set?.name) : null;
  if (jaCode) limitless = { region: 'jp', set: jaCode, number: localId };
  if (localId && card.catalog === 'en' && set?.abbreviation?.official) {
    limitless = { region: 'en', set: set.abbreviation.official, number: localId };
  }
  return {
    ...card,
    name: brief?.name ?? card.cardId,
    englishName: null,
    localId,
    image: brief?.image,
    thumb,
    setName: set?.name ?? card.setId,
    printedTotal: set?.cardCount.official ?? null,
    releaseDate: set?.releaseDate ?? null,
    price: null,
    approximate: !catalogFor(card.lang).exact,
    limitless,
  };
}

/**
 * Скан Limitless для японской карты вне TCGdex показывается, только если под этим кодом сета
 * и номером в Limitless лежит карта с тем же именем. Карту могли добавить как есть с неверно
 * прочитанным кодом сета, и тогда по коду и номеру нашёлся бы скан чужой карты.
 */
async function verifiedLimitless(card: OwnedCard): Promise<LimitlessRef | null> {
  const { printed } = card;
  if (!printed || card.lang !== 'ja' || !printed.setCode || printed.number === NO_NUMBER) return null;
  const found = await findJapaneseCard(printed.setCode, printed.number).catch(() => null);
  if (!found) return null;
  const verdict = nameVerdict(
    { name: printed.name, englishName: printed.englishName, language: 'ja' },
    { name: found.name, lang: 'ja', englishName: found.englishName },
  );
  return verdict !== null && verdict >= 0.8 ? { region: 'jp', set: found.set, number: found.number } : null;
}

/**
 * Японские карты, которым нужна цена в долларах из JustTCG: карты японского каталога TCGdex
 * (код сета и номер точные, английское имя для поиска — из Limitless) и карты вне базы
 * с кодом сета и английским именем (их имя сверяется: код сета мог быть прочитан неверно).
 */
export function japaneseRefs(views: CardView[]): JapaneseRef[] {
  return views.flatMap((view): JapaneseRef[] => {
    const printing = view.variant ?? 'normal';
    // Корейская карта из японского каталога — похожая: японская цена была бы чужой
    if (view.catalog === 'ja' && view.localId && !view.approximate) {
      return [
        {
          key: view.docId,
          setCode: view.setId,
          number: view.localId,
          total: view.printedTotal ? String(view.printedTotal) : null,
          englishName: null,
          resolveEnglishName: () => findJapaneseCard(view.setId, view.localId).then((card) => card?.englishName ?? null),
          printing,
          ...(view.version ? { version: view.version } : {}),
          verifyName: false,
        },
      ];
    }
    const { printed } = view;
    if (printed && view.lang === 'ja' && printed.setCode && printed.englishName && printed.number !== NO_NUMBER) {
      return [
        {
          key: view.docId,
          setCode: printed.setCode,
          number: printed.number,
          total: printed.total,
          englishName: printed.englishName,
          printing,
          ...(view.version ? { version: view.version } : {}),
          verifyName: true,
        },
      ];
    }
    return [];
  });
}

/** Цена TCGdex и доллары JustTCG вместе: доллары JustTCG там, где TCGdex знает только евро. */
export function mergePrice(tcgdex: CardPrice | null, dollars: number | null): CardPrice | null {
  if (!tcgdex && dollars === null) return null;
  return { u: tcgdex?.u ?? dollars, e: tcgdex?.e ?? null };
}

/** Карты альбома и то, загружены ли уже цены. */
export type CardViewsState = {
  views: CardView[] | null;
  /**
   * Цены ещё грузятся: карты уже разложены, но цен у них пока нет, и сумма альбома была бы
   * нулём. После первой загрузки при смене состава альбома цены прежних карт остаются
   * на месте, и флаг поднимается, только если без цены осталась новая карта.
   */
  pricesLoading: boolean;
};

/** Поля, которые приходят вторым шагом: при смене состава альбома они остаются у прежних карт. */
type Late = Pick<CardView, 'price' | 'englishName' | 'limitless' | 'image' | 'setEnglish'>;

/**
 * Скан тайваньской карты с официального сайта Pokémon Asia: у карты тайваньского каталога
 * TCGdex, у которой там нет скана (так у большинства), и у карты, добавленной как есть
 * с кодом сета. Имя сверяется (findTwCard): по неверно прочитанному коду нашлась бы чужая карта.
 */
function twScanFor(view: CardView): Promise<string | null> | null {
  if (view.image) return null;
  if (view.catalog === 'zh-tw' && view.localId) {
    return findTwCard({ name: view.name, number: view.localId, setCode: view.setId }).then((card) => card?.image ?? null);
  }
  const { printed } = view;
  if (printed && view.lang === 'zh-tw' && printed.setCode && printed.number !== NO_NUMBER) {
    return findTwCard({ name: printed.name, number: printed.number, setCode: printed.setCode }).then((card) => card?.image ?? null);
  }
  return null;
}

/**
 * Имена и картинки берутся из сетов TCGdex (один запрос на сет, с кэшем), цены — из общего
 * кэша клуба, обложки карт без скана — из этого браузера. Сначала карты показываются без цен,
 * потом с ценами и сверенными сканами Limitless, последними — цены карт, которых нет у TCGdex и JustTCG
 * (src/lib/price-finder.ts): у них сказано, откуда цена. prices: false — без цен (поиску в шапке они не нужны, а второй
 * одновременный запрос цен удвоил бы чтения и записи общего кэша).
 */
export function useCardViews(cards: OwnedCard[], ready: boolean, options: { prices?: boolean } = {}): CardView[] | null {
  return useCardViewsState(cards, ready, options).views;
}

/** То же, что useCardViews, и вместе с картами — грузятся ли ещё цены (pricesLoading). */
export function useCardViewsState(cards: OwnedCard[], ready: boolean, { prices: withPrices = true } = {}): CardViewsState {
  const [state, setState] = useState<CardViewsState>({ views: null, pricesLoading: false });
  const late = useRef(new Map<string, Late>());
  const key = cards
    .map((card) => `${card.docId}:${card.count}:${card.variant ?? ''}:${card.version ?? ''}`)
    .sort()
    .join('|');

  useEffect(() => {
    if (!ready) return;
    let active = true;
    void (async () => {
      const wanted = new Map<string, { lang: TcgdexLanguage; setId: string }>();
      for (const card of cards) if (card.catalog) wanted.set(setKey(card), { lang: card.catalog, setId: card.setId });
      const [sets, thumbs] = await Promise.all([
        Promise.all(
          [...wanted].map(async ([id, { lang, setId }]) => [id, await catalog.set(setId, lang).catch(() => null)] as const),
        ).then((entries) => new Map(entries)),
        loadThumbs(cards.map((card) => card.docId)).catch(() => new Map<string, string>()),
      ]);
      const fresh = cards.map((card) => viewOf(card, sets.get(setKey(card)) ?? null, thumbs.get(card.docId) ?? null));
      // Прежние цены, английские имена и сканы остаются, пока второй шаг не пришлёт новые
      const known = late.current;
      const base = fresh.map((view) => {
        const before = known.get(view.docId);
        return before
          ? { ...view, ...before, englishName: view.englishName ?? before.englishName, image: view.image ?? before.image }
          : view;
      });

      const priced = withPrices ? fresh.filter((view) => view.cardId && view.catalog && !view.approximate) : [];
      const custom = fresh.filter((view) => view.printed && view.lang === 'ja' && view.printed.setCode);
      const japanese = withPrices ? japaneseRefs(fresh) : [];
      // У японских карт TCGdex имя японское: английское берём из перевода Limitless, по 4 запроса за раз.
      // У китайских карт для КНР — из PikaQian, один запрос на сет (кэш на неделю).
      // У корейских — тоже из Limitless, у японской пары под тем же кодом сета и номером
      const unnamed = fresh.filter(
        (view) =>
          (view.catalog === 'ja' || view.catalog === 'zh-cn' || view.catalog === 'ko') &&
          view.cardId &&
          view.localId &&
          !view.englishName,
      );
      const taiwanese = fresh.filter((view) => !known.get(view.docId)?.image && twScanFor(view) !== null);
      // Новые сеты, которых нет в таблице английских имён: имя из сети, один список на все
      const newSets = fresh.filter(needsLiveSetName);
      const needsPrices = priced.length > 0 || japanese.length > 0;
      const waiting = [...priced, ...japanese.map((ref) => ({ docId: ref.key }))].some((view) => !known.has(view.docId));
      if (active) setState({ views: base, pricesLoading: needsPrices && waiting });
      if (!withPrices && !needsPrices && custom.length === 0 && unnamed.length === 0 && taiwanese.length === 0 && newSets.length === 0) return;
      const [prices, covers, dollars, english, scans, versions, setTitles, rate] = await Promise.all([
        priced.length > 0
          ? loadPrices(
              binderDb(),
              priced.map((view) => ({ cardId: view.cardId!, setId: view.setId, lang: view.catalog! })),
            ).catch(() => new Map<string, CardPrice>())
          : new Map<string, CardPrice>(),
        Promise.all(custom.map(async (view) => [view.docId, await verifiedLimitless(view)] as const)).then(
          (entries) => new Map(entries),
        ),
        loadJapanesePrices(binderDb(), japanese).catch(() => new Map<string, number>()),
        mapLimit(unnamed, 4, async (view) => {
          const name =
            view.catalog === 'zh-cn' ? cnCatalog.englishName(view.cardId!) : englishNameOf(view.setId, view.localId);
          return [view.docId, await name.catch(() => null)] as const;
        }).then((entries) => new Map(entries)),
        // Страница поиска и страницы карт сайта, по 3 карты за раз (ответы кэшируются)
        mapLimit(taiwanese, 3, async (view) => [view.docId, await (twScanFor(view) ?? Promise.resolve(null)).catch(() => null)] as const).then(
          (entries) => new Map(entries),
        ),
        // Цена 1-го издания, узора или реверса — своя, а не общая цена карты
        loadVersionPrices(priced.filter(needsVersionPrice)).catch(() => new Map<string, CardPrice>()),
        Promise.all(newSets.map(async (view) => [view.docId, await liveSetName(view).catch(() => null)] as const)).then(
          (entries) => new Map(entries),
        ),
        withPrices ? toUsdRate('EUR').catch(() => null) : null,
      ]);
      if (!active) return;
      /** Цены до пересчёта евро: по ним решается, искать ли доллары дальше */
      const listed = new Map<string, CardPrice | null>();
      const done = fresh.map((view) => {
        const shared =
          view.cardId && view.catalog && !view.approximate ? (prices.get(priceKey(view.catalog, view.cardId)) ?? null) : null;
        // Своей цены нет: у реверса и Unlimited видна общая, у 1-го издания и узоров она была бы чужой
        const tcgdex = versions.get(view.docId) ?? (needsVersionPrice(view) && view.version && view.version !== UNLIMITED ? null : shared);
        const price = withPrices ? mergePrice(tcgdex, dollars.get(view.docId) ?? null) : null;
        listed.set(view.docId, price);
        return {
          ...view,
          englishName: view.englishName ?? english.get(view.docId) ?? null,
          price: inDollars(price, rate),
          limitless: covers.get(view.docId) ?? view.limitless,
          image: view.image ?? scans.get(view.docId) ?? known.get(view.docId)?.image,
          setEnglish: setTitles.get(view.docId) ?? null,
        };
      });
      for (const view of done) {
        known.set(view.docId, {
          price: view.price,
          englishName: view.englishName,
          limitless: view.limitless,
          image: view.image,
          setEnglish: view.setEnglish,
        });
      }
      const lacking = withPrices ? new Set(done.filter((view) => listed.get(view.docId)?.u == null).map((view) => view.docId)) : new Set<string>();
      setState({ views: done.map((view) => (lacking.has(view.docId) ? { ...view, pricing: view.price === null } : view)), pricesLoading: false });
      if (lacking.size === 0) return;
      // Третий шаг: карты без долларов ищутся у TCGplayer и магазинов; цены приходят по мере готовности
      const found = new Map<string, CardPrice | null>();
      let timer: ReturnType<typeof setTimeout> | null = null;
      const flush = () => {
        timer = null;
        if (active) setState((now) => ({ ...now, views: now.views?.map((view) => (found.has(view.docId) ? { ...view, price: found.get(view.docId) ?? null, pricing: false } : view)) ?? null }));
      };
      await Promise.all(
        done
          .filter((view) => lacking.has(view.docId))
          .map(async (view) => {
            const price = withFound(listed.get(view.docId) ?? null, await findPrice(priceCardOfView(view)).catch(() => null), view.approximate, rate);
            if (!active) return;
            found.set(view.docId, price);
            if (price) known.set(view.docId, { ...known.get(view.docId)!, price });
            timer ??= setTimeout(flush, 400);
          }),
      );
      if (timer) clearTimeout(timer);
      if (found.size > 0) flush();
    })();
    return () => {
      active = false;
    };
    // cards меняются вместе с key: пересчитываем только при изменении состава альбома
  }, [key, ready, withPrices]);

  return state;
}

const cents = (value: number) => Math.round(value * 100) / 100;

/**
 * Итоги альбома: копии, сеты и стоимость в долларах. euro — по картам, у которых есть только цена
 * Cardmarket, а курса нет: обычно 0, евро пересчитаны в доллары (inDollars).
 */
export function collectionTotals(cards: Array<Pick<CardView, 'catalog' | 'setId' | 'lang' | 'count' | 'price'>>) {
  let copies = 0;
  let value = 0;
  let euro = 0;
  for (const card of cards) {
    copies += card.count;
    if (card.price?.u != null) value += card.price.u * card.count;
    else if (card.price?.e != null) euro += card.price.e * card.count;
  }
  return { copies, sets: new Set(cards.map(setKey)).size, value: cents(value), euro: cents(euro) };
}

/** Новые сверху; у только что добавленных время ещё не пришло с сервера — они самые новые. */
export function newestFirst<T extends Pick<OwnedCard, 'addedAt'>>(cards: T[]): T[] {
  const time = (card: T) => card.addedAt?.toMillis() ?? Number.MAX_SAFE_INTEGER;
  return [...cards].sort((a, b) => time(b) - time(a));
}
