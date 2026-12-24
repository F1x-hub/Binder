import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import type { OwnedCard } from '@/lib/collection';
import { useLive, type Live, type Problem } from '@/lib/live-store';
import { byDocId, ownAlbum } from '@/lib/own';

export type CollectionState =
  | { status: 'loading' }
  /** live — альбом пришёл с сервера; иначе это копия с прошлого раза, и problem говорит, почему свежего нет */
  | { status: 'ready'; cards: OwnedCard[]; byId: ReadonlyMap<string, OwnedCard>; live: boolean; problem: Problem | null }
  /** code — код ошибки Firestore (`permission-denied`, `unavailable`…), если он есть */
  | { status: 'error'; message: string; code?: string };

const CollectionContext = createContext<CollectionState>({ status: 'loading' });
const RetryContext = createContext<() => void>(() => undefined);

export function collectionOf(live: Live<OwnedCard[]>): CollectionState {
  if (live.status === 'loading') return { status: 'loading' };
  if (live.status === 'error') return { status: 'error', ...live.problem };
  return { status: 'ready', cards: live.value, byId: byDocId(live.value), live: live.live, problem: live.problem };
}

/**
 * Альбом участника: копия с прошлого раза, а следом живая подписка на members/{uid}/cards
 * (src/lib/live-store.ts). byId — по ID документа. uid null — подписки нет, альбом «загружается»
 * (так поиск в шапке ждёт первого фокуса).
 */
export function CollectionProvider({ uid, children }: { uid: string | null; children: ReactNode }) {
  const live = useLive(ownAlbum, uid);
  const state = useMemo(() => collectionOf(live), [live]);
  const retry = useCallback(() => {
    if (uid) ownAlbum.retry(uid);
  }, [uid]);

  return (
    <RetryContext.Provider value={retry}>
      <CollectionContext.Provider value={state}>{children}</CollectionContext.Provider>
    </RetryContext.Provider>
  );
}

export function useCollection(): CollectionState {
  return useContext(CollectionContext);
}

/** Понятная причина по-русски, почему альбом не загрузился. */
export function albumErrorMessage(code: string | undefined): string {
  switch (code) {
    case 'unavailable':
    case 'deadline-exceeded':
      return 'Нет связи с базой Binder. Проверь интернет и обнови альбом.';
    case 'permission-denied':
      return 'База не пустила к альбому. Обнови его, а если не поможет, напиши админу клуба.';
    case 'unauthenticated':
      return 'Вход в Binder устарел. Обнови страницу, чтобы войти снова.';
    case 'resource-exhausted':
      return 'На сегодня кончился бесплатный лимит чтений базы. Он обновится в полночь по калифорнийскому времени.';
    default:
      return code
        ? `Не получилось загрузить альбом (ошибка базы: ${code}). Попробуй обновить.`
        : 'Не получилось загрузить альбом. Попробуй обновить.';
  }
}

const EMPTY: ReadonlyMap<string, OwnedCard> = new Map();
const NO_CARDS: OwnedCard[] = [];

export type Owned = {
  cards: OwnedCard[];
  byId: ReadonlyMap<string, OwnedCard>;
  /** Альбом есть: свежий или с прошлого раза */
  ready: boolean;
  /** Альбом свежий. По копии с прошлого раза нельзя сказать, что карты в альбоме нет */
  live: boolean;
  /** Причина по-русски, если альбом не загрузился; null — загружается или загружен */
  error: string | null;
  /** Причина по-русски, почему показан альбом с прошлого раза; null — он свежий или вот-вот обновится */
  stale: string | null;
};

/** То, что отдаёт useOwned, без React: пока альбом грузится или не загрузился — пусто. */
export function ownedOf(state: CollectionState): Owned {
  if (state.status === 'ready') {
    const { cards, byId, live, problem } = state;
    return { cards, byId, ready: true, live, error: null, stale: problem ? albumErrorMessage(problem.code) : null };
  }
  const error = state.status === 'error' ? albumErrorMessage(state.code) : null;
  return { cards: NO_CARDS, byId: EMPTY, ready: false, live: false, error, stale: null };
}

/** Карты альбома, пока он грузится — пусто. retry открывает подписку заново после ошибки. */
export function useOwned(): Owned & { retry: () => void } {
  const retry = useContext(RetryContext);
  const state = useCollection();
  return useMemo(() => ({ ...ownedOf(state), retry }), [state, retry]);
}
