import { useMemo } from 'react';
import { CLUB, clubList, clubPerson, friendAlbums } from '@/lib/club';
import type { OwnedCard } from '@/lib/collection';
import { friendsErrorMessage, type ClubMember } from '@/lib/friends';
import { useLive, type Live } from '@/lib/live-store';

/** stale — обновить не получилось, это данные с прошлого раза. */
export type Loaded<T> = { status: 'loading' } | { status: 'ready'; value: T; stale: boolean } | { status: 'error'; message: string };

const MINUTE = 60 * 1000;

export function loadedOf<T>(live: Live<T>): Loaded<T> {
  if (live.status === 'loading') return { status: 'loading' };
  if (live.status === 'error') return { status: 'error', message: friendsErrorMessage(live.problem) };
  return { status: 'ready', value: live.value, stale: live.problem !== null };
}

function useLoaded<T>(live: Live<T>): Loaded<T> {
  return useMemo(() => loadedOf(live), [live]);
}

/**
 * Участники клуба. Список старше freshFor экран перечитывает, когда его открыли: для поиска и главной
 * хватает десяти минут, на «Друзьях» новый участник виден сразу. enabled ложно — ничего не читается
 * (поиск в шапке ждёт фокуса), и на каждую букву запроса чтений нет.
 */
export function useClubMembers({ enabled = true, freshFor = 10 * MINUTE } = {}): Loaded<ClubMember[]> {
  return useLoaded(useLive(clubList, enabled ? CLUB : null, freshFor));
}

/** Участник по uid; null — такого в клубе нет. */
export function useClubMember(uid: string): Loaded<ClubMember | null> {
  return useLoaded(useLive(clubPerson, uid, MINUTE));
}

/** Альбом другого участника для чтения: со страницы на страницу за минуту второй раз не читается. */
export function useFriendAlbum(uid: string): Loaded<OwnedCard[]> {
  return useLoaded(useLive(friendAlbums, uid, MINUTE));
}
