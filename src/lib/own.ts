import { onSnapshot, type CollectionReference, type DocumentData } from 'firebase/firestore';
import { listLanguage } from '@/lib/atlas/listed';
import { openAtlas } from '@/lib/atlas/load';
import { cardData } from '@/lib/card-data';
import { cardsOf, ownedFromDoc, type OwnedCard } from '@/lib/collection';
import { binderDb } from '@/lib/db';
import { deckFromDoc, decksOf, type Deck } from '@/lib/decks';
import { cacheGet, cachePut, storeDelete } from '@/lib/kv-cache';
import type { TcgdexLanguage } from '@/lib/languages';
import { LiveStore, joinBy, sameData, type Problem } from '@/lib/live-store';
import { memberRef, type Member } from '@/lib/membership';
import { forgetInvite } from '@/lib/pending-invite';
import { packDoc, unpackDoc } from '@/lib/stamps';
import { forgetStart, patchStart, startRecord } from '@/lib/start';

/**
 * Свои данные участника: документ в members, альбом и колоды (src/lib/live-store.ts). Копии с прошлого
 * раза лежат в этом браузере: документ — в записи старта, альбом и колоды — в IndexedDB.
 */

/** Документ members/{uid}; null — такого участника в клубе нет. */
export const ownMember = new LiveStore<Member | null>({
  listen: (uid, next, fail) =>
    onSnapshot(
      memberRef(binderDb(), uid),
      (snapshot) => {
        const member = snapshot.exists() ? (snapshot.data() as Member) : null;
        // Участнику отложенный код с экрана входа больше не нужен
        if (member) void forgetInvite().catch(() => undefined);
        next(member, snapshot.metadata.fromCache);
      },
      fail,
    ),
  saved: (uid) => {
    const record = startRecord();
    return record?.user.uid === uid && record.member ? (unpackDoc(record.member) as Member) : undefined;
  },
  save: (uid, member) => patchStart(uid, { member: member ? packDoc(member) : undefined }),
  join: (before, next) => (sameData(before, next) ? before : next),
});

/** Подписка на коллекцию: из ответа разбираются только те документы, что поменялись. */
function listenAll<T>(
  source: CollectionReference,
  parse: (id: string, data: DocumentData) => T,
  next: (items: T[], cached: boolean) => void,
  fail: (problem: Problem) => void,
): () => void {
  const known = new Map<string, T>();
  return onSnapshot(
    source,
    (snapshot) => {
      for (const { type, doc } of snapshot.docChanges()) {
        if (type === 'removed') known.delete(doc.id);
        else known.set(doc.id, parse(doc.id, doc.data()));
      }
      next(
        snapshot.docs.map((doc) => known.get(doc.id)!),
        snapshot.metadata.fromCache,
      );
    },
    fail,
  );
}

type Rows = Array<Record<string, unknown>>;

/** Несколько изменений альбома или колод подряд — одна запись копии. */
const SAVE_AFTER = 300;

const albumKey = (uid: string) => `own-album:${uid}`;
const decksKey = (uid: string) => `own-decks:${uid}`;

/** Копия из прошлой версии приложения проходит тот же разбор, что документ из базы. */
async function savedRows<T>(key: string, parse: (row: Record<string, unknown>) => T): Promise<T[] | undefined> {
  const rows = await cacheGet<Rows>(key, Number.POSITIVE_INFINITY);
  return Array.isArray(rows) ? rows.map((row) => parse(unpackDoc(row))) : undefined;
}

const languagesOf = (cards: readonly OwnedCard[]) =>
  [...new Set(cards.map(listLanguage))].filter((lang): lang is TcgdexLanguage => lang !== null);

/** Свой альбом: members/{uid}/cards. */
export const ownAlbum = new LiveStore<OwnedCard[]>({
  listen: (uid, next, fail) => listenAll(cardsOf(binderDb(), uid), ownedFromDoc, next, fail),
  saved: (uid) => savedRows(albumKey(uid), (row) => ownedFromDoc(String(row.docId), row)),
  save: (uid, cards) => {
    void cachePut(albumKey(uid), cards.map(packDoc));
    patchStart(uid, { langs: languagesOf(cards) });
  },
  saveAfter: SAVE_AFTER,
  drop: (uid) => void storeDelete('kv', albumKey(uid)).catch(() => undefined),
  join: (before, next) => joinBy(before, next, (card) => card.docId),
});

/** Новые изменения — сверху; время только что сохранённой колоды сервер ещё не прислал. */
function byChange(decks: Deck[]): Deck[] {
  const time = (deck: Deck) => deck.updatedAt?.toMillis() ?? Number.MAX_SAFE_INTEGER;
  return [...decks].sort((a, b) => time(b) - time(a));
}

/** Свои колоды: members/{uid}/decks. */
export const ownDecks = new LiveStore<Deck[]>({
  listen: (uid, next, fail) => listenAll(decksOf(binderDb(), uid), deckFromDoc, (decks, cached) => next(byChange(decks), cached), fail),
  saved: (uid) => savedRows(decksKey(uid), (row) => deckFromDoc(String(row.id), row)),
  save: (uid, decks) => void cachePut(decksKey(uid), decks.map(packDoc)),
  saveAfter: SAVE_AFTER,
  drop: (uid) => void storeDelete('kv', decksKey(uid)).catch(() => undefined),
  join: (before, next) => joinBy(before, next, (deck) => deck.id),
});

const maps = new WeakMap<readonly OwnedCard[], ReadonlyMap<string, OwnedCard>>();

/** Карты альбома по ID документа. */
export function byDocId(cards: readonly OwnedCard[]): ReadonlyMap<string, OwnedCard> {
  let map = maps.get(cards);
  if (!map) maps.set(cards, (map = new Map(cards.map((card) => [card.docId, card]))));
  return map;
}

/** Пока рисуется первый кадр, уже читаются копии альбома, колод и цен и списки карт нужных языков. */
export function warmUp(): void {
  const record = startRecord();
  if (!record?.member) return;
  ownAlbum.now(record.user.uid);
  ownDecks.now(record.user.uid);
  void cardData.restore();
  for (const lang of record.langs ?? []) void openAtlas(lang);
}

/** Человек вышел: его данных в этом браузере не остаётся. */
export function forgetOwn(): void {
  forgetStart();
  for (const store of [ownMember, ownAlbum, ownDecks]) store.forget();
}
