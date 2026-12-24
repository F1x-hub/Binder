import { useMemo } from 'react';
import type { Deck } from '@/lib/decks';
import { useLive, type Live } from '@/lib/live-store';
import { ownDecks } from '@/lib/own';

export type DecksState =
  | { status: 'loading' }
  /** live — колоды пришли с сервера; иначе это копия с прошлого раза, менять их по ней нельзя */
  | { status: 'ready'; decks: Deck[]; live: boolean }
  | { status: 'error'; message: string };

export function decksOfLive(live: Live<Deck[]>): DecksState {
  if (live.status === 'loading') return { status: 'loading' };
  if (live.status === 'error') return { status: 'error', message: live.problem.message };
  return { status: 'ready', decks: live.value, live: live.live };
}

/** Колоды участника: копия с прошлого раза, а следом живая подписка на members/{uid}/decks. Новые изменения — сверху. */
export function useDecks(uid: string | null): DecksState {
  const live = useLive(ownDecks, uid);
  return useMemo(() => decksOfLive(live), [live]);
}
