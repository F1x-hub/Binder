import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CatalogError } from '@/lib/tcgdex';
import { checkDeck, infoFromTcgdex } from '@/lib/deck-rules';
import { abilityEffectFor, attackEffectFor, registerStandardScripts, trainerEffectFor } from '@/battle/engine';
import { TEST_DECKS, testDeckCardIds } from '@/battle/test-decks/decks';
import { RAW, fixtureBook } from './helpers';

const catalogCard = vi.fn(async (id: string) => {
  const found = RAW[id];
  if (!found) throw new CatalogError('not-found');
  return structuredClone(found);
});
vi.mock('@/lib/catalog', () => ({ catalog: { card: (id: string) => catalogCard(id) } }));

const details = await import('@/lib/card-details');
let store = details.createDetailStore();
vi.mock('@/lib/card-details', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/card-details')>();
  return {
    ...actual,
    get cardDetails() {
      return store;
    },
  };
});

const { toBattleCard, resetBattleCardsForTests } = await import('@/battle/cards/to-battle-card');
const { loadTestBook, deckCards } = await import('@/battle/test-decks/load');

beforeAll(() => registerStandardScripts());
beforeEach(() => {
  store = details.createDetailStore();
  resetBattleCardsForTests();
});

/** Атаки, которые парсер шаблонов не разбирает: их доделывают руками (так и задумано). */
const MANUAL_ATTACKS = new Set([
  'Charizard ex: Brave Wing',
  'Pidgeot ex: Blustery Wind',
  'Mega Lucario ex: Aura Jab',
  'Mega Lucario ex: Mega Brave',
  'Teal Mask Ogerpon: Mountain Stroll',
  'Stonjourner: Boundless Power',
]);

/** Тренеры и способности без сценария: их эффект показывается текстом, делается руками. */
const MANUAL_TEXTS = new Set(['Artazon']);

describe('тестовые колоды', () => {
  it('у каждой карты есть ответ TCGdex со сканом', () => {
    for (const id of testDeckCardIds()) {
      expect(RAW[id], id).toBeDefined();
      expect(typeof RAW[id]!.image, id).toBe('string');
    }
  });

  it.each(['A', 'B'] as const)('колода %s легальна по checkDeck: 60 карт, ≤4 копий, есть базовый', (id) => {
    const lines = TEST_DECKS[id].lines.map((l) => ({
      docId: l.docId,
      count: l.count,
      owned: l.count,
      info: infoFromTcgdex(String(RAW[l.docId]!.name), RAW[l.docId]!),
    }));
    const report = checkDeck(lines);
    expect(report.problems).toEqual([]);
    expect(report.ready).toBe(true);
    expect(report.total).toBe(60);
  });

  it('toBattleCard разбирает каждую карту: сканы, категории, атаки', async () => {
    const book = await loadTestBook();
    expect(book.size).toBe(testDeckCardIds().length);
    for (const card of book.values()) {
      expect(card.source, card.docId).toBe('tcgdex');
      expect(card.category, card.docId).not.toBeNull();
      expect(card.image?.low, card.docId).toMatch(/^https:\/\/assets\.tcgdex\.net\/en\/.+\/low\.webp$/);
      if (card.category === 'Pokemon') {
        expect(card.hp, card.docId).toBeGreaterThan(0);
        expect(card.attacks?.length, card.docId).toBeGreaterThan(0);
      }
      if (card.category === 'Energy') {
        expect(card.energyKind).toBe('Basic');
        expect(card.provides).toHaveLength(1);
      }
    }
    // Тот же разбор, что у фикстуры тестов партий
    const fixture = fixtureBook();
    for (const [id, card] of book) expect(card, id).toEqual(fixture.get(id));
    expect(deckCards('A', book)).toHaveLength(60);
    expect(deckCards('B', book)).toHaveLength(60);
  });

  it('правило карт: ex — 2 приза, Mega ex — 3, остальные — 1', async () => {
    const book = await loadTestBook();
    const prizes = (id: string) => book.get(id)!.prizeValue;
    expect(prizes('sv03.5-006')).toBe(2);
    expect(prizes('sv03-164')).toBe(2);
    expect(prizes('me01-104')).toBe(3);
    expect(prizes('me01-003')).toBe(3);
    expect(prizes('me01-077')).toBe(3);
    expect(prizes('sv03-026')).toBe(1);
    expect(book.get('me01-104')!.ruleBox).toBe('Mega ex');
    expect(book.get('me01-104')!.stage).toBe('Basic');
    expect(book.get('me01-003')!.stage).toBe('Stage2');
    expect(book.get('me01-077')!.stage).toBe('Stage1');
  });

  it('каждая атака либо разобрана движком, либо ожидаемо уходит в ручной режим', async () => {
    const book = await loadTestBook();
    const manual: string[] = [];
    for (const card of book.values()) {
      for (const atk of card.attacks ?? []) {
        if (!atk.text.trim()) continue;
        const key = `${card.name}: ${atk.name}`;
        if (!attackEffectFor(atk)) manual.push(key);
      }
    }
    expect(new Set(manual)).toEqual(MANUAL_ATTACKS);
  });

  it('у каждого тренера и способности есть сценарий, кроме ожидаемых', async () => {
    const book = await loadTestBook();
    const missing: string[] = [];
    for (const card of book.values()) {
      if (card.category === 'Trainer' && !trainerEffectFor(card)) missing.push(card.name);
      for (const ab of card.abilities ?? []) if (!abilityEffectFor(ab)) missing.push(`${card.name}: ${ab.name}`);
    }
    expect(new Set(missing)).toEqual(MANUAL_TEXTS);
  });

  it('слабость и сопротивление на месте', async () => {
    const book = await loadTestBook();
    expect(book.get('sv03.5-001')!.weakness).toEqual([{ type: 'Fire', value: '×2' }]);
    expect(book.get('me01-104')!.weakness).toEqual([{ type: 'Fighting', value: '×2' }]);
    expect(book.get('sv03-164')!.resistance).toEqual([{ type: 'Fighting', value: '-30' }]);
  });

  it('нет связи — промис отклоняется, а не «карта без данных»', async () => {
    catalogCard.mockRejectedValueOnce(new CatalogError('unavailable'));
    await expect(toBattleCard('sv03-026')).rejects.toBeInstanceOf(CatalogError);
  });
});
