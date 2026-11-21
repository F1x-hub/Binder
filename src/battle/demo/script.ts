/**
 * Сценарий демо-партии: вступление → ход соперника → свой ход → таран соперника →
 * своя атака пламенем → нокаут → приз. События — ровно типы контракта, как их будет
 * отдавать движок. Ждать нажатия игрока сценарий умеет шагом `wait`.
 *
 * Ход партии (правила SV: первый игрок не атакует в первый ход):
 * 1. Монетка: первой ходит Ника.
 * 2. Ход 1, Ника: берёт карту, цепляет траву к Scatterbug.
 * 3. Ход 2, ты: берёшь карту, цепляешь огонь к Charmander, кладёшь стадион Mesagoza,
 *    играешь Professor's Research (сброс руки, 7 новых карт).
 *    На «Steady Firebreathing» не хватает энергии — меню показывает почему.
 * 4. Ход 3, Ника: вторая энергия, Scatterbug — «Tackle» (таран) по Charmander, 20 урона.
 * 5. Ход 4, ты: вторая энергия, «Steady Firebreathing» (пламя) — 30, слабость ×2 = 60,
 *    Scatterbug (30 HP) в нокауте, ты берёшь приз, Ника выводит Pineco.
 */
import type { BattleEvent, CardView, PlayerId, Zone } from '../contract';

export type DemoStep =
  | { kind: 'events'; events: BattleEvent[] }
  /** Ждать нажатия: атаки или «Завершить ход». Через `autoMs` сценарий нажмёт сам. */
  | { kind: 'wait'; for: 'attack' | 'endTurn'; autoMs: number };

const hand = (player: PlayerId): Zone => ({ kind: 'hand', player });
const deck = (player: PlayerId): Zone => ({ kind: 'deck', player });
const active = (player: PlayerId): Zone => ({ kind: 'active', player });
const bench = (player: PlayerId, slot: number): Zone => ({ kind: 'bench', player, slot });
const discard = (player: PlayerId): Zone => ({ kind: 'discard', player });

function card(id: string, docId: string | undefined, zone: Zone): CardView {
  return docId ? { id, docId, zone } : { id, zone };
}

function move(id: string, docId: string | undefined, from: Zone, to: Zone, reveal = true): BattleEvent {
  return { t: 'move', card: card(id, docId, from), from, to, reveal };
}

/** Своя рука после раздачи: контракт не даёт ID розданных карт, поэтому карты «открываются» в руке. */
const MY_OPENING: Array<[string, string]> = [
  ['a1', 'sv03.5-004'], // Charmander
  ['a2', 'sv01-039'], // Charcadet
  ['a3', 'sv01-036'], // Fuecoco
  ['a4', 'sv03-230'], // Fire Energy
  ['a5', 'sv01-032'], // Arcanine ex
  ['a6', 'sv01-181'], // Nest Ball
  ['a7', 'sv01-178'], // Mesagoza
];

/** Семь карт после Professor's Research. */
const RESEARCH_DRAW: Array<[string, string]> = [
  ['a11', 'sv03-230'], // Fire Energy
  ['a12', 'sv03.5-005'], // Charmeleon
  ['a13', 'sv01-032'], // Arcanine ex
  ['a14', 'sv01-036'], // Fuecoco
  ['a15', 'sv01-181'], // Nest Ball
  ['a16', 'sv03-230'], // Fire Energy
  ['a17', 'sv01-039'], // Charcadet
];

/**
 * Раздача демо: карты без docId с временными ID `anon:…`. Сценарий потом называет их
 * своими ID (`a10`, `b2`), и модель стола переименовывает временную карту из зоны `from`.
 */
function deal(player: PlayerId): BattleEvent {
  return {
    t: 'setupDeal',
    player,
    hand: Array.from({ length: 7 }, (_, index) => ({ id: `anon:demo:${player}:hand${index}`, zone: { kind: 'hand' as const, player, index } })),
    prizes: Array.from({ length: 6 }, (_, slot) => ({ id: `anon:demo:${player}:prize${slot}`, zone: { kind: 'prize' as const, player, slot } })),
  };
}

/** События вступления: раздача и монетка (камера облетает стол, пока они играют). */
export const INTRO_EVENTS: BattleEvent[] = [
  { t: 'log', text: 'Партия началась: у каждого 7 карт в руке и 6 призов.' },
  deal('p2'),
  deal('p1'),
  { t: 'coinFlip', player: 'p2', heads: true, reason: 'firstTurn' },
  { t: 'log', text: 'Монетка: орёл. Первой ходит Ника.' },
];

export const DEMO_STEPS: DemoStep[] = [
  {
    kind: 'events',
    events: [
      ...MY_OPENING.map(([id, docId]) => move(id, docId, hand('p1'), hand('p1'), false)),
      // Выкладка: активные и скамейка
      move('a1', 'sv03.5-004', hand('p1'), active('p1')),
      move('b1', 'sv01-008', hand('p2'), active('p2')),
      move('a2', 'sv01-039', hand('p1'), bench('p1', 0)),
      move('b2', 'sv01-001', hand('p2'), bench('p2', 0)),
      move('b3', 'sv01-013', hand('p2'), bench('p2', 1)),
      move('b4', 'x-ja-MBG-3', hand('p2'), bench('p2', 2)),
      { t: 'log', text: 'Активные: Charmander против Scatterbug.' },

      // Ход 1 — Ника
      { t: 'turnStart', player: 'p2', turn: 1 },
      move('b5', undefined, deck('p2'), hand('p2'), false),
      { t: 'attachEnergy', energy: card('b6', 'sv02-278', hand('p2')), to: 'b1' },
      { t: 'log', text: 'Ника прицепила траву к Scatterbug.' },

      // Ход 2 — ты
      { t: 'turnStart', player: 'p1', turn: 2 },
      move('a8', 'sv01-190', deck('p1'), hand('p1'), false),
      { t: 'attachEnergy', energy: card('a4', 'sv03-230', hand('p1')), to: 'a1' },
      move('a7', 'sv01-178', hand('p1'), { kind: 'stadium' }),
      { t: 'log', text: 'Ты прицепил огонь к Charmander и выложил стадион Mesagoza.' },
      // Professor's Research: сбросить руку и взять 7 карт
      { t: 'playTrainer', card: card('a8', 'sv01-190', hand('p1')) },
      move('a8', 'sv01-190', hand('p1'), discard('p1')),
      move('a3', 'sv01-036', hand('p1'), discard('p1')),
      move('a5', 'sv01-032', hand('p1'), discard('p1')),
      move('a6', 'sv01-181', hand('p1'), discard('p1')),
      ...RESEARCH_DRAW.map(([id, docId]) => move(id, docId, deck('p1'), hand('p1'), false)),
      { t: 'log', text: "Professor's Research: ты сбросил руку и взял 7 карт." },
    ],
  },
  { kind: 'wait', for: 'endTurn', autoMs: 3500 },
  {
    kind: 'events',
    events: [
      // Ход 3 — Ника: таран
      { t: 'turnStart', player: 'p2', turn: 3 },
      move('b7', undefined, deck('p2'), hand('p2'), false),
      { t: 'attachEnergy', energy: card('b8', 'sv02-278', hand('p2')), to: 'b1' },
      { t: 'attack', attacker: 'b1', name: 'Tackle', archetype: 'tackle', energy: 'Grass', targets: ['a1'] },
      { t: 'damage', target: 'a1', amount: 20, weakness: false, resistance: false, hpLeft: 50 },
      { t: 'log', text: 'Scatterbug: Tackle — 20 урона по Charmander.' },

      // Ход 4 — ты
      { t: 'turnStart', player: 'p1', turn: 4 },
      move('a9', 'sv03-230', deck('p1'), hand('p1'), false),
      { t: 'attachEnergy', energy: card('a9', 'sv03-230', hand('p1')), to: 'a1' },
    ],
  },
  { kind: 'wait', for: 'attack', autoMs: 5000 },
];

/** Своя атака в ходе 4: пламя, нокаут, приз, соперник выводит нового покемона. */
export function finisherEvents(): BattleEvent[] {
  return [
    { t: 'attack', attacker: 'a1', name: 'Steady Firebreathing', archetype: 'fire', energy: 'Fire', targets: ['b1'] },
    { t: 'damage', target: 'b1', amount: 60, weakness: true, resistance: false, hpLeft: 0 },
    { t: 'log', text: 'Charmander: Steady Firebreathing — 30, слабость ×2: 60 урона.' },
    { t: 'knockout', target: 'b1' },
    { t: 'log', text: 'Scatterbug в нокауте.' },
    move('b1', 'sv01-008', active('p2'), discard('p2')),
    { t: 'takePrize', player: 'p1', cards: [{ id: 'anon:demo:p1:prize0', zone: { kind: 'prize', player: 'p1', slot: 0 } }] },
    move('a10', 'sv01-190', { kind: 'prize', player: 'p1', slot: 0 }, hand('p1'), false),
    { t: 'log', text: 'Ты взял приз: осталось 5.' },
    move('b2', 'sv01-001', bench('p2', 0), active('p2')),
    { t: 'log', text: 'Ника выводит Pineco. Демо закончено — «Начать заново» в меню настроек.' },
  ];
}

/** Атака без урона из меню (например, «Blazing Destruction»): эффект показывается текстом. */
export function effectOnlyEvents(name: string, text: string): BattleEvent[] {
  return [
    { t: 'attack', attacker: 'a1', name, archetype: 'fire', energy: 'Fire', targets: ['b1'] },
    { t: 'manualEffect', source: 'a1', text },
    { t: 'log', text: `Charmander: ${name}. Эффект: ${text}` },
    { t: 'log', text: 'Демо закончено — «Начать заново» в меню настроек.' },
  ];
}

/** Концовка для показа: партия кончилась победой или поражением. */
export function gameOverEvents(win: boolean): BattleEvent[] {
  return [{ t: 'gameOver', winner: win ? 'p1' : 'p2', reason: win ? 'prizes' : 'concede' }];
}
