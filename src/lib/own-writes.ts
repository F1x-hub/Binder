import type { Atlas } from '@/lib/atlas/format';
import {
  addOne,
  addToCollection,
  removeOne,
  setCondition,
  setVersion,
  versionedDocId,
  type Condition,
  type NewCard,
  type OwnedCard,
  type Variant,
} from '@/lib/collection';
import { binderDb } from '@/lib/db';
import { createDeck, defaultDeckName, deleteDeck, renameDeck, setDeckCards } from '@/lib/decks';
import { baseDocId, safeId, type CardLanguage } from '@/lib/languages';
import { byDocId, ownAlbum, ownDecks } from '@/lib/own';
import { newListCard, ownedInList, recordFor } from '@/lib/set-cards';
import { saveShowcase } from '@/lib/showcase';

/**
 * Изменения своего альбома и своих колод. На экране может быть копия с прошлого раза, а новая ли это
 * карта, последняя ли это копия и что сейчас в колоде, решают свежие данные (LiveStore.write).
 * Нет связи — NotLiveError, и ничего не записывается.
 */
type Album = ReadonlyMap<string, OwnedCard>;

/** Карты в альбом: новые создаются, у известных растёт счётчик. Отдаёт записанное: ID могли уточниться по альбому. */
export function addCards(uid: string, plan: (album: Album) => NewCard[]): Promise<NewCard[]> {
  return ownAlbum.write(uid, async (cards) => {
    const album = byDocId(cards);
    const items = plan(album);
    await addToCollection(binderDb(), uid, items, album);
    return items;
  });
}

/** Печать, которую выбрал человек. */
export type Print = { variant: Variant; version: string | null };

/**
 * «+» у карты списка (src/lib/atlas), без скана: ещё одна копия к её записи на этом языке, а если такой нет — новая
 * запись. С print копия ложится к записи именно этой печати. Отдаёт ID записи.
 */
export function addListed(uid: string, atlas: Atlas, index: number, lang: CardLanguage, print?: Print): Promise<string> {
  return ownAlbum.write(uid, async (cards) => {
    const records = ownedInList(atlas, cards, (at) => at === index);
    const known = recordFor(records, lang);
    if (known && !print) {
      await addOne(binderDb(), uid, known.docId);
      return known.docId;
    }
    const card = newListCard(atlas, index, lang);
    return put(uid, cards, { ...card, ...(known ? { docId: baseDocId(known.docId) } : {}), ...(print ? { ...print, exact: true } : {}) });
  });
}

/**
 * «−» у карты списка: убирает копию, которую добавил бы «+», а если на этом языке карты нет — любую другую.
 * gone — ID записи, которая ушла из альбома вместе с последней копией.
 */
export function removeListed(uid: string, atlas: Atlas, index: number, lang: CardLanguage): Promise<{ gone: string | null }> {
  return ownAlbum.write(uid, async (cards) => {
    const records = ownedInList(atlas, cards, (at) => at === index);
    const record = recordFor(records, lang) ?? records[0];
    return { gone: record && (await removeOne(binderDb(), uid, record)) === 'deleted' ? record.docId : null };
  });
}

/** Ещё одна версия карты альбома отдельной записью: реверс рядом с обычной, 1-е издание рядом с Unlimited. */
export function addVersion(uid: string, docId: string, print: Print): Promise<string> {
  return ownAlbum.write(uid, async (cards) => {
    const card = byDocId(cards).get(docId);
    if (!card) throw new Error('Карты больше нет в альбоме');
    const { setId, lang, printed } = card;
    return put(uid, cards, { docId: baseDocId(docId), setId: safeId(setId), lang, ...(printed ? { printed } : {}), ...print, exact: true });
  });
}

/** Одна копия в запись своей версии; отдаёт ID этой записи. */
async function put(uid: string, cards: readonly OwnedCard[], card: NewCard): Promise<string> {
  const docId = versionedDocId(card, cards);
  await addToCollection(binderDb(), uid, [card], byDocId(cards));
  return docId;
}

/** Ещё одна копия карты, которая уже есть в альбоме. */
export function addCopy(uid: string, docId: string): Promise<void> {
  return ownAlbum.write(uid, () => addOne(binderDb(), uid, docId));
}

/** Убирает одну копию; с последней карта уходит из альбома. */
export function removeCopy(uid: string, docId: string): Promise<'decremented' | 'deleted'> {
  return ownAlbum.write(uid, async (cards) => {
    const card = byDocId(cards).get(docId);
    // Карту уже убрали в другом окне
    return card ? removeOne(binderDb(), uid, card) : 'deleted';
  });
}

export function changeCondition(uid: string, docId: string, condition: Condition): Promise<void> {
  return ownAlbum.write(uid, () => setCondition(binderDb(), uid, docId, condition));
}

export function changeVersion(uid: string, docId: string, print: { variant: Variant; version: string | null }): Promise<void> {
  return ownAlbum.write(uid, () => setVersion(binderDb(), uid, docId, print));
}

/** Витрина: только карты, которые сейчас есть в альбоме. */
export async function chooseShowcase(uid: string, docIds: readonly string[]): Promise<void> {
  await saveShowcase(binderDb(), uid, docIds, byDocId(await ownAlbum.fresh(uid)));
}

/** Новый состав колоды из того, что в ней сейчас. */
export function changeDeck(
  uid: string,
  deckId: string,
  change: (cards: Readonly<Record<string, number>>) => Record<string, number>,
): Promise<void> {
  return ownDecks.write(uid, async (decks) => {
    const deck = decks.find((item) => item.id === deckId);
    if (!deck) throw new Error('Колоды больше нет');
    await setDeckCards(binderDb(), uid, deckId, change(deck.cards));
  });
}

/** Новая колода с незанятым именем; отдаёт её ID и имя. */
export function addDeck(uid: string, cards: Record<string, number> = {}): Promise<{ id: string; name: string }> {
  return ownDecks.write(uid, async (decks) => {
    const name = defaultDeckName(decks);
    return { id: await createDeck(binderDb(), uid, name, cards), name };
  });
}

export function nameDeck(uid: string, deckId: string, name: string): Promise<void> {
  return ownDecks.write(uid, () => renameDeck(binderDb(), uid, deckId, name));
}

export function removeDeck(uid: string, deckId: string): Promise<void> {
  return ownDecks.write(uid, () => deleteDeck(binderDb(), uid, deckId));
}
