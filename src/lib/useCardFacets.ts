import { useMemo } from 'react';
import { listedFacet } from '@/lib/atlas/listed';
import { factsFromLimitless, factsFromTcgdex } from '@/lib/card-facts';
import type { CardDetail } from '@/lib/card-details';
import { facetFromFacts, type CardFacet } from '@/lib/library-filters';
import { useCardDetails } from '@/lib/useCardDetails';
import type { CardView } from '@/lib/useCardViews';

/** Разбор карточки дорогой (атаки, способности): у одной карточки — один раз. */
const facetCache = new WeakMap<CardDetail, CardFacet>();

function facetOf(detail: CardDetail): CardFacet {
  let facet = facetCache.get(detail);
  if (!facet) {
    facet = facetFromFacts(detail.kind === 'tcgdex' ? factsFromTcgdex(detail.raw) : factsFromLimitless(detail.raw));
    facetCache.set(detail, facet);
  }
  return facet;
}

/** У похожей карты (язык не определён) тип и редкость были бы от другой карты. */
const outsideLists = (view: CardView) => !view.approximate && !view.listed;

/**
 * Тип и редкость карт альбома для фильтров: из списка карт расширения, сразу. О карте, которой там ещё нет,
 * рассказывает её карточка из общего загрузчика (src/lib/useCardDetails.ts).
 */
export function useCardFacets(views: CardView[] | null): { facets: ReadonlyMap<string, CardFacet>; loading: boolean } {
  const { details, loading } = useCardDetails(views, outsideLists);
  const facets = useMemo(() => {
    const map = new Map<string, CardFacet>();
    for (const view of views ?? []) {
      const detail = details.get(view.docId);
      const facet = view.approximate ? null : detail ? facetOf(detail) : listedFacet(view);
      if (facet) map.set(view.docId, facet);
    }
    return map;
  }, [views, details]);
  // Пока альбом не разложен, загружать нечего: фильтры не показывают загрузку
  return { facets, loading: views !== null && loading };
}
