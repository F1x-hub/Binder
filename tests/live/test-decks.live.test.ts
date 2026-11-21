/**
 * Живая сверка тестовых колод боя с настоящим TCGdex: зафиксированные ответы
 * (tests/unit/battle/test-decks/tcgdex-cards.json) не разошлись с базой — те же тексты
 * атак, способностей и тренеров, здоровье, стадии и сканы. Разошлись — обновить фикстуру
 * (скрипт в отчёте сессии) и проверить, что парсер и сценарии по-прежнему узнают тексты.
 */
import { describe, expect, it } from 'vitest';
import { testDeckCardIds } from '@/battle/test-decks/decks';
import raw from '../unit/battle/test-decks/tcgdex-cards.json';

const FIXTURE = raw as Record<string, Record<string, unknown>>;

type Card = {
  name: string;
  category: string;
  hp?: number;
  stage?: string;
  evolveFrom?: string;
  image?: string;
  effect?: string;
  attacks?: { name: string; effect?: string; damage?: unknown; cost?: string[] }[];
  abilities?: { name: string; effect: string }[];
  weaknesses?: unknown;
  resistances?: unknown;
  retreat?: number;
};

function shape(c: Card) {
  return {
    name: c.name,
    category: c.category,
    hp: c.hp,
    stage: c.stage,
    evolveFrom: c.evolveFrom,
    image: c.image,
    effect: c.effect,
    attacks: c.attacks?.map((a) => ({ name: a.name, effect: a.effect, damage: a.damage, cost: a.cost })),
    abilities: c.abilities?.map((a) => ({ name: a.name, effect: a.effect })),
    weaknesses: c.weaknesses,
    resistances: c.resistances,
    retreat: c.retreat,
  };
}

describe('тестовые колоды боя: TCGdex не разошёлся с фикстурой', () => {
  it.each(testDeckCardIds())('%s', async (id) => {
    const r = await fetch(`https://api.tcgdex.net/v2/en/cards/${id}`);
    expect(r.ok).toBe(true);
    const live = (await r.json()) as Card;
    expect(shape(live)).toEqual(shape(FIXTURE[id] as unknown as Card));
  });
});
