/**
 * Две тестовые колоды для пробных партий на `#/battle`: настоящие карты TCGdex со сканами
 * (Scarlet & Violet и Mega Evolution), по 60 карт, легальные по `checkDeck`. Вместе они
 * задевают всё, что умеет движок; что какая карта проверяет — в COVERAGE.md рядом.
 * Альбом здесь ни при чём: колоды не читают и не пишут Firestore.
 */

export type TestDeckId = 'A' | 'B';

export interface TestDeckLine {
  /** ID карты в TCGdex (он же ID документа альбома английской карты). */
  docId: string;
  count: number;
  /** Что карта проверяет, коротко. */
  checks: string;
}

export interface TestDeck {
  id: TestDeckId;
  name: string;
  /** Одной строкой: чем колода играет. */
  summary: string;
  lines: TestDeckLine[];
}

export const TEST_DECKS: Record<TestDeckId, TestDeck> = {
  A: {
    id: 'A',
    name: 'Пламя и ветер',
    summary: 'Огонь и бесцветные: Charizard ex, Pidgeot ex, Mega Kangaskhan ex',
    lines: [
      { docId: 'sv03-026', count: 4, checks: 'базовый; отдача себе 10' },
      { docId: 'sv03.5-005', count: 3, checks: 'Stage 1; сброс одной энергии' },
      { docId: 'sv03.5-006', count: 2, checks: 'Stage 2 ex, 2 приза; сброс 3 энергий; Brave Wing — ручной режим' },
      { docId: 'sv03-162', count: 2, checks: 'базовый; сопротивление Fighting −30' },
      { docId: 'sv03-163', count: 2, checks: 'Stage 1; сопротивление' },
      { docId: 'sv03-164', count: 2, checks: 'Stage 2 ex; способность Quick Search (поиск); Blustery Wind — ручной режим; отступление 0' },
      { docId: 'me01-104', count: 2, checks: 'базовый Mega ex, 3 приза; Run Errand (взять 2); монетка до решки; слабость к Fighting' },
      { docId: 'sv03-031', count: 2, checks: 'ожог' },
      { docId: 'sv03-028', count: 1, checks: 'замешательство' },
      { docId: 'sv02-160', count: 1, checks: 'сон; слабость к Fighting' },
      { docId: 'sv01-181', count: 4, checks: 'Item: поиск базового на скамейку' },
      { docId: 'sv01-188', count: 2, checks: 'Item: лечение 30, выбор цели' },
      { docId: 'sv01-194', count: 2, checks: 'Item: смена активного' },
      { docId: 'sv01-189', count: 4, checks: 'Supporter: сбросить руку, взять 7' },
      { docId: 'sv02-172', count: 2, checks: 'Supporter: вывести покемона соперника' },
      { docId: 'sv02-173', count: 2, checks: 'Tool: +50 HP базовому' },
      { docId: 'sv02-171', count: 2, checks: 'Stadium без сценария — эффект руками' },
      { docId: 'sv03-230', count: 21, checks: 'базовая энергия огня' },
    ],
  },
  B: {
    id: 'B',
    name: 'Лес и кулак',
    summary: 'Трава и бой: Mega Venusaur ex, Mega Lucario ex',
    lines: [
      { docId: 'sv03.5-001', count: 4, checks: 'базовый; лечение себя 20; слабость к Fire' },
      { docId: 'sv03.5-002', count: 3, checks: 'Stage 1; отступление 3' },
      { docId: 'me01-003', count: 2, checks: 'Stage 2 Mega ex, 3 приза; Solar Transfer (перенос энергии, два выбора); лечение 30' },
      { docId: 'sv01-113', count: 3, checks: 'базовый; отдача себе 20' },
      { docId: 'me01-077', count: 2, checks: 'Stage 1 Mega ex, 3 приза; обе атаки — ручной режим' },
      { docId: 'sv02-114', count: 2, checks: 'отравление' },
      { docId: 'sv01-017', count: 2, checks: 'монетка: паралич' },
      { docId: 'sv06-024', count: 1, checks: '«за каждого» на скамейке соперника; Mountain Stroll — ручной режим' },
      { docId: 'me01-081', count: 2, checks: 'урон по скамейке (выбор цели); Boundless Power — ручной режим' },
      { docId: 'sv04.5-004', count: 1, checks: 'три монетки, урон за каждого орла' },
      { docId: 'sv01-181', count: 4, checks: 'Item: поиск базового на скамейку' },
      { docId: 'sv01-188', count: 2, checks: 'Item: лечение 30' },
      { docId: 'sv01-194', count: 2, checks: 'Item: смена активного' },
      { docId: 'sv01-189', count: 4, checks: 'Supporter: сбросить руку, взять 7' },
      { docId: 'sv02-172', count: 2, checks: 'Supporter: вывести покемона соперника' },
      { docId: 'sv02-173', count: 2, checks: 'Tool: +50 HP базовому' },
      { docId: 'sv06-153', count: 2, checks: 'Stadium: инструменты не действуют; замена стадиона' },
      { docId: 'sv02-278', count: 11, checks: 'базовая энергия травы' },
      { docId: 'sv01-258', count: 9, checks: 'базовая энергия боя' },
    ],
  },
};

/** Все ID карт обеих колод без повторов. */
export function testDeckCardIds(): string[] {
  return [...new Set(Object.values(TEST_DECKS).flatMap((d) => d.lines.map((l) => l.docId)))];
}

/** Список колоды по одной карте на копию (вход движка). */
export function expandDeck<T>(deck: TestDeck, card: (docId: string) => T): T[] {
  return deck.lines.flatMap((l) => Array.from({ length: l.count }, () => card(l.docId)));
}
