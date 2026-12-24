import type { OwnedCard } from '@/lib/collection';
import { binderDb } from '@/lib/db';
import { browserAlbumCache, cardsOfAlbum, clubMember, clubMembers, isCachedAlbum, loadAlbum, type ClubMember } from '@/lib/friends';
import { cacheGet, cachePut, storeDelete } from '@/lib/kv-cache';
import { LiveStore, joinBy, once, sameData } from '@/lib/live-store';
import { packDoc, unpackDoc } from '@/lib/stamps';

/**
 * Участники клуба и альбомы друзей. Firestore берёт плату за каждый прочитанный документ, поэтому это
 * не подписки: данные перечитывает экран, который открыли, когда они устарели (src/lib/useClub.ts).
 * А до ответа — и вместо него, если связи нет, — на экране то, что известно с прошлого раза.
 */

/** Единственный ключ списка: клуб один. */
export const CLUB = 'club';
const LIST_KEY = 'club-members';

async function savedMembers(): Promise<ClubMember[] | undefined> {
  const rows = await cacheGet<Array<Record<string, unknown>>>(LIST_KEY, Number.POSITIVE_INFINITY);
  return Array.isArray(rows) ? rows.map((row) => unpackDoc(row) as ClubMember) : undefined;
}

/** Все участники по имени: чтение списка — одно на участника. */
export const clubList = new LiveStore<ClubMember[]>({
  listen: once(() => clubMembers(binderDb())),
  saved: savedMembers,
  save: (_, members) => void cachePut(LIST_KEY, members.map(packDoc)),
  drop: () => void storeDelete('kv', LIST_KEY).catch(() => undefined),
  join: (before, next) => joinBy(before, next, (member) => member.uid),
});

/** Один участник: сначала из списка с прошлого раза; null — такого в клубе нет. */
export const clubPerson = new LiveStore<ClubMember | null>({
  listen: once((uid) => clubMember(binderDb(), uid)),
  saved: async (uid) => (await savedMembers())?.find((member) => member.uid === uid),
  join: (before, next) => (sameData(before, next) ? before : next),
});

/** Альбом друга: копия в браузере и дочитывание изменений (loadAlbum в src/lib/friends.ts). */
export const friendAlbums = new LiveStore<OwnedCard[]>({
  listen: once((uid) => loadAlbum(binderDb(), uid)),
  saved: async (uid) => {
    const album = await browserAlbumCache.get(uid);
    return isCachedAlbum(album) ? cardsOfAlbum(album) : undefined;
  },
  join: (before, next) => joinBy(before, next, (card) => card.docId),
});

/** Человек вышел: клуб ему больше не виден. */
export function forgetClub(): void {
  for (const store of [clubList, clubPerson, friendAlbums]) store.forget();
}
