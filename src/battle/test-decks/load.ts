/** Загрузка тестовых колод: боевые карты через тот же `toBattleCard`, что и у альбома. */
import { toBattleCard } from '../cards';
import type { BattleCard } from '../contract';
import { TEST_DECKS, expandDeck, testDeckCardIds, type TestDeckId } from './decks';

/** Книга карт обеих колод: docId → BattleCard. Нет связи — промис отклоняется. */
export async function loadTestBook(): Promise<Map<string, BattleCard>> {
  const ids = testDeckCardIds();
  const cards = await Promise.all(ids.map((id) => toBattleCard(id)));
  return new Map(cards.map((c) => [c.docId, c]));
}

/** Колода для движка: по карте на копию. */
export function deckCards(id: TestDeckId, book: ReadonlyMap<string, BattleCard>): BattleCard[] {
  return expandDeck(TEST_DECKS[id], (docId) => {
    const card = book.get(docId);
    if (!card) throw new Error(`Нет карты ${docId} в книге колод`);
    return card;
  });
}
