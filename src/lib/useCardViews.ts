import { useEffect, useSyncExternalStore } from 'react';
import { listLanguage, listedFacts, placeOf } from '@/lib/atlas/listed';
import type { Atlas } from '@/lib/atlas/format';
import { atlasNow, openAtlas, subscribeAtlas } from '@/lib/atlas/load';
import { refreshAtlas } from '@/lib/atlas/refresh';
import { cardData, type LateData } from '@/lib/card-data';
import { recordView, type CardView } from '@/lib/card-view';
import type { OwnedCard } from '@/lib/collection';
import type { TcgdexLanguage } from '@/lib/languages';
import { prepareThumbs, subscribeThumbs, thumbNow } from '@/lib/thumbnails';

export { collectionTotals, japaneseRefs, mergePrice, newestFirst, type CardView } from '@/lib/card-view';

/** Карты альбома и то, загружены ли уже цены. */
export type CardViewsState = {
  views: CardView[] | null;
  /** Цен многих карт ещё нет: сумма альбома была бы неполной. */
  pricesLoading: boolean;
};

const LOADING: CardViewsState = { views: null, pricesLoading: false };

type Known = { list: Atlas | null | undefined; facts: LateData['facts']; base: CardView; view: CardView };
const known = new WeakMap<OwnedCard, Known>();

/** Карта на экране. Ничего о ней не поменялось — тот же объект: рисовать её заново не нужно. */
function viewOf(card: OwnedCard): CardView {
  const lang = listLanguage(card);
  const list = lang && atlasNow(lang);
  const late = cardData.get(card);
  const before = known.get(card);
  const base =
    before && before.list === list && before.facts === late?.facts ? before.base : { ...recordView(card), ...(listedFacts(card) ?? late?.facts) };
  const thumb = thumbNow(card.docId);
  const price = late?.price ?? null;
  const pricing = price === null && cardData.isSearching(card);
  if (before?.base === base && before.view.thumb === thumb && before.view.price === price && Boolean(before.view.pricing) === pricing) return before.view;
  const view = { ...base, thumb, price, ...(pricing ? { pricing } : {}) };
  known.set(card, { list, facts: late?.facts, base, view });
  return view;
}

const languagesOf = (cards: readonly OwnedCard[]) =>
  new Set(cards.map(listLanguage).filter((lang): lang is TcgdexLanguage => lang !== null));

/** Из-за цены одной только что добавленной карты сумма всего альбома не прячется. */
const FEW = 0.05;

const memory = { priced: new WeakMap<readonly OwnedCard[], CardViewsState>(), plain: new WeakMap<readonly OwnedCard[], CardViewsState>() };

function stateOf(cards: readonly OwnedCard[], withPrices: boolean): CardViewsState {
  if (!cardData.ready() || [...languagesOf(cards)].some((lang) => atlasNow(lang) === undefined)) return LOADING;
  const states = withPrices ? memory.priced : memory.plain;
  const before = states.get(cards);
  const views = cards.map(viewOf);
  const pricesLoading = withPrices && cards.filter((card) => cardData.get(card)?.asked === undefined).length > cards.length * FEW;
  if (before?.pricesLoading === pricesLoading && before.views!.every((view, at) => view === views[at])) return before;
  const state = { views, pricesLoading };
  states.set(cards, state);
  return state;
}

function subscribe(listener: () => void): () => void {
  const stops = [subscribeAtlas(listener), cardData.subscribe(listener), subscribeThumbs(listener)];
  return () => stops.forEach((stop) => stop());
}

const HOUR = 60 * 60 * 1000;

async function prepare(cards: readonly OwnedCard[]): Promise<void> {
  void prepareThumbs(cards);
  await Promise.all([cardData.restore(), ...[...languagesOf(cards)].map(openAtlas)]);
  const unlisted = cards.filter((card) => !placeOf(card));
  // Карта каталога свежее списка: он сверяется с источниками, не дожидаясь своего часа, и её сет открывается в каталоге
  for (const lang of languagesOf(unlisted.filter((card) => card.catalog))) void refreshAtlas(lang, HOUR);
  await cardData.loadFacts(unlisted);
}

/**
 * Карты альбома с именами, сканами и ценами. Имена, сеты, номера и сканы — из списков карт расширения
 * (src/lib/atlas), сразу; цены — из сохранённой копии, а свежие приходят следом (src/lib/card-data.ts).
 * prices: false — цены не спрашивать: поиску в шапке они не нужны.
 */
export function useCardViews(cards: OwnedCard[], ready: boolean, options: { prices?: boolean } = {}): CardView[] | null {
  return useCardViewsState(cards, ready, options).views;
}

/** То же, что useCardViews, и вместе с картами — грузятся ли ещё цены (pricesLoading). */
export function useCardViewsState(cards: OwnedCard[], ready: boolean, { prices: withPrices = true } = {}): CardViewsState {
  const state = useSyncExternalStore(subscribe, () => (ready ? stateOf(cards, withPrices) : LOADING));
  const { views } = state;

  useEffect(() => {
    if (ready) void prepare(cards);
  }, [cards, ready]);

  useEffect(() => {
    if (!views || !withPrices) return;
    void cardData.refresh(views);
    // Вкладка могла простоять открытой до следующего дня
    const returned = () => {
      if (!document.hidden) void cardData.refresh(views);
    };
    document.addEventListener('visibilitychange', returned);
    return () => document.removeEventListener('visibilitychange', returned);
  }, [views, withPrices]);

  return state;
}
