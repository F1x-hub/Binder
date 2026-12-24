import { useEffect, useMemo, useState } from 'react';
import { recordsByCard } from '@/lib/atlas/album';
import type { Atlas, AtlasSet } from '@/lib/atlas/format';
import type { OwnedCard } from '@/lib/collection';
import type { CardLanguage } from '@/lib/languages';
import { ownedInList, recordFor, setCards } from '@/lib/set-cards';
import { loadSetPrices, type SetPrices } from '@/lib/set-prices';
import { useCardViews } from '@/lib/useCardViews';
import type { ListRow } from './ListTile';

type Album = { cards: OwnedCard[]; ready: boolean };

type Lists = {
  /** По списку карт на сет */
  lists: readonly ListRow[][];
  /** Альбом пришёл: видно, какие из карт в нём есть */
  known: boolean;
};

/** Все карты этих сетов, а у тех, что есть в альбоме, — их запись и число копий. Цены приходят следом. */
export function useListRows(atlas: Atlas, sets: readonly AtlasSet[], { cards, ready }: Album, language: CardLanguage): Lists {
  const owned = useMemo(() => {
    const wanted = new Set(sets.map((set) => set.index));
    return ownedInList(atlas, cards, (at) => wanted.has(atlas.setIndex[at]!));
  }, [atlas, sets, cards]);
  const views = useCardViews(owned, ready);
  const prices = usePrices(atlas, sets);
  const lists = useMemo(() => {
    const records = recordsByCard(atlas, views ?? []);
    return sets.map((set) =>
      setCards(atlas, set).map((card, at) => {
        const index = set.from + at;
        const own = records.get(index) ?? [];
        const record = recordFor(own, language) ?? own[0] ?? null;
        return {
          index,
          card,
          record,
          copies: own.reduce((sum, { count }) => sum + count, 0),
          price: record?.price ?? prices.get(card.listed!) ?? null,
        };
      }),
    );
  }, [atlas, sets, views, prices, language]);
  return { lists, known: views !== null };
}

const NO_PRICES: SetPrices = new Map();

/** Цены всех карт сетов: файл на сет, пока он не пришёл — пусто. */
function usePrices(atlas: Atlas, sets: readonly AtlasSet[]): SetPrices {
  const [prices, setPrices] = useState(NO_PRICES);
  useEffect(() => {
    let active = true;
    void Promise.all(sets.map((set) => loadSetPrices(atlas, set).catch(() => NO_PRICES))).then((all) => {
      if (active) setPrices(new Map(all.flatMap((part) => [...part])));
    });
    return () => {
      active = false;
    };
  }, [atlas, sets]);
  return prices;
}
