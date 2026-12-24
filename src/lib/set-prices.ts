import type { Atlas, AtlasSet } from '@/lib/atlas/format';
import { productOf } from '@/lib/atlas/listed';
import { binderDb } from '@/lib/db';
import { groupPrice, priceCardOfView, withFound } from '@/lib/price-finder';
import { loadPrices, priceKey, utcDay, type CardPrice } from '@/lib/prices';
import { setCards, usualVariant } from '@/lib/set-cards';

/**
 * Цены всех карт сета сразу, и тех, которых в альбоме нет: для страницы сета. Запросов — один-два на сет, а не по карте:
 * английские и японские — файл цен сета TCGplayer (src/lib/tcgcsv.ts), китайские для КНР и корейские — страница сета
 * PikaQian и pokepolio. Корейским и китайским без своей цены, тайваньским, индонезийским и тайским — цена японской
 * пары, с «≈». Сет для КНР собран из многих японских: файлов цен у него в среднем девять, у самого большого 45.
 * Где не нашлось и так, цены нет: по одной карте цена ищется, только когда карту открыли (src/lib/price-finder.ts).
 *
 * Ключ — ID карты в списке (CardView.listed).
 */
export type SetPrices = ReadonlyMap<string, CardPrice>;

const known = new WeakMap<AtlasSet, { day: string; task: Promise<SetPrices> }>();

export function loadSetPrices(atlas: Atlas, set: AtlasSet): Promise<SetPrices> {
  const day = utcDay();
  const before = known.get(set);
  if (before?.day === day) return before.task;
  const task = load(atlas, set);
  known.set(set, { day, task });
  return task;
}

async function load(atlas: Atlas, set: AtlasSet): Promise<SetPrices> {
  const cards = setCards(atlas, set);
  const market = await ownMarket(atlas, set);
  const prices = new Map<string, CardPrice>();
  await Promise.all(
    cards.map(async (card, at) => {
      const own = card.cardId && market.get(priceKey(atlas.lang, card.cardId));
      if (own && own.u !== null) return void prices.set(card.listed!, own);
      const index = set.from + at;
      const variant = usualVariant(atlas.data.cards.variants[index]!) ?? undefined;
      const found = await groupPrice(priceCardOfView({ ...card, variant }, await productOf(atlas, index)), { offers: true }).catch(() => null);
      const price = withFound(null, found);
      if (price) prices.set(card.listed!, price);
    }),
  );
  return prices;
}

/** Свой рынок есть у карт для КНР и у корейских: цены всего сета там на одной странице. */
async function ownMarket(atlas: Atlas, set: AtlasSet): Promise<ReadonlyMap<string, CardPrice>> {
  const { lang } = atlas;
  if (lang !== 'zh-cn' && lang !== 'ko') return new Map();
  const refs = setCards(atlas, set).flatMap(({ cardId, setId }) => (cardId ? [{ cardId, setId, lang }] : []));
  return loadPrices(binderDb(), refs).catch(() => new Map());
}
