import { useMemo, useReducer } from 'react';
import type { Atlas, AtlasSet } from '@/lib/atlas/format';
import type { OwnedCard } from '@/lib/collection';
import type { CardLanguage } from '@/lib/languages';
import { ownedInList, usualLanguage } from '@/lib/set-cards';

/** Выбранный человеком язык сета: страница карты этого же сета открывается уже с ним. */
const picked = new WeakMap<Atlas | AtlasSet, CardLanguage>();

/**
 * На каком языке «+» добавляет карты сета: выбранный, а пока не выбирали — какой у человека чаще (usualLanguage).
 * set null — карты из разных сетов, в поиске по всему списку.
 */
export function languageToAdd(atlas: Atlas, set: AtlasSet | null, album: readonly OwnedCard[]): CardLanguage {
  if (atlas.lang !== 'en') return atlas.lang;
  return picked.get(set ?? atlas) ?? usualLanguage(atlas, set ? ownedInList(atlas, album, (at) => at >= set.from && at < set.to) : [], album);
}

/** То же с выбором человека. */
export function useListLanguage(atlas: Atlas, set: AtlasSet | null, album: readonly OwnedCard[]): [CardLanguage, (language: CardLanguage) => void] {
  const [picks, pickedOne] = useReducer((count: number) => count + 1, 0);
  const language = useMemo(() => languageToAdd(atlas, set, album), [atlas, set, album, picks]);
  return [
    language,
    (choice) => {
      picked.set(set ?? atlas, choice);
      pickedOne();
    },
  ];
}
