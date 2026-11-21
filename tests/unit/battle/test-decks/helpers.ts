/**
 * Тестовые колоды на зафиксированных ответах TCGdex (`tcgdex-cards.json`, без цен):
 * боевые карты собираются тем же `fromCatalogCard`, что и в `toBattleCard`, без сети.
 */
import { fromCatalogCard } from '@/battle/cards/build';
import { cardImage } from '@/lib/tcgdex';
import type { BattleCard } from '@/battle/contract';
import { TEST_DECKS, expandDeck, type TestDeckId } from '@/battle/test-decks/decks';
import raw from './tcgdex-cards.json';

export const RAW = raw as Record<string, Record<string, unknown>>;

let book: Map<string, BattleCard> | null = null;

export function fixtureBook(): Map<string, BattleCard> {
  if (book) return book;
  book = new Map();
  for (const [id, card] of Object.entries(RAW)) {
    const image = typeof card.image === 'string' ? { high: cardImage(card.image, 'high')!, low: cardImage(card.image, 'low')! } : undefined;
    book.set(id, fromCatalogCard(card, { docId: id, source: 'tcgdex', ...(image ? { image } : {}) }));
  }
  return book;
}

export function fixtureDeck(id: TestDeckId): BattleCard[] {
  const b = fixtureBook();
  return expandDeck(TEST_DECKS[id], (docId) => b.get(docId)!);
}
