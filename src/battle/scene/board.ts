/**
 * Модель стола глазами сцены: где лежит каждая карта, сколько у кого урона.
 *
 * Это не движок правил. Модель ничего не проверяет, она только раскладывает события
 * `BattleEvent` по местам, чтобы сцена и интерфейс знали, что рисовать. Одна чистая функция
 * `applyEvent`, без three.js и React: так её можно гонять в тестах и перематывать партию
 * на конец («только итог»), не проигрывая анимаций.
 *
 * Раздача (`setupDeal`) называет ID карт руки и призов. Если событие `move` называет ID карты,
 * которой модель ещё не знает, а в зоне `from` лежит временная карта `anon:…` (так раздаёт
 * демо), модель берёт её и переименовывает.
 */
import type { BattleEvent, InstanceId, PlayerId, SpecialCondition, Zone } from '../contract';

export const DECK_SIZE = 60;
export const BENCH_SIZE = 5;
export const PRIZE_COUNT = 6;

export interface BoardCard {
  id: InstanceId;
  /** Нет — карта скрыта от игрока (рубашкой вверх). */
  docId?: string;
  zone: Zone;
}

export interface PlayerBoard {
  /** Сколько карт в колоде (сами карты колоды сцена не знает). */
  deck: number;
  hand: InstanceId[];
  prizes: (InstanceId | null)[];
  discard: InstanceId[];
  active: InstanceId | null;
  bench: (InstanceId | null)[];
  prizesTaken: number;
}

export interface Board {
  cards: Record<InstanceId, BoardCard>;
  players: Record<PlayerId, PlayerBoard>;
  stadium: InstanceId | null;
  /** Карты, прицепленные к покемону: энергия, инструмент, прежние стадии. */
  attached: Record<InstanceId, InstanceId[]>;
  /**
   * Урон на покемоне по событиям damage/heal. Храним урон, а не остаток HP: при эволюции
   * и от инструментов полный HP меняется, а урон переходит как есть (остаток считает HUD).
   */
  damage: Record<InstanceId, number>;
  conditions: Record<InstanceId, SpecialCondition[]>;
  knockedOut: InstanceId[];
  current: PlayerId | null;
  turn: number;
  lastCoin: { player: PlayerId; heads: boolean } | null;
  winner: PlayerId | null | undefined;
  log: string[];
  /** Счётчик для временных ID. */
  anon: number;
}

function emptyPlayer(): PlayerBoard {
  return {
    deck: DECK_SIZE,
    hand: [],
    prizes: Array.from({ length: PRIZE_COUNT }, () => null),
    discard: [],
    active: null,
    bench: Array.from({ length: BENCH_SIZE }, () => null),
    prizesTaken: 0,
  };
}

export function emptyBoard(): Board {
  return {
    cards: {},
    players: { p1: emptyPlayer(), p2: emptyPlayer() },
    stadium: null,
    attached: {},
    damage: {},
    conditions: {},
    knockedOut: [],
    current: null,
    turn: 0,
    lastCoin: null,
    winner: undefined,
    log: [],
    anon: 0,
  };
}

/** Применить события по порядку. */
export function applyEvents(board: Board, events: readonly BattleEvent[]): Board {
  return events.reduce(applyEvent, board);
}

/** Новое состояние стола после события. Старое не меняется. */
export function applyEvent(prev: Board, ev: BattleEvent): Board {
  const b = clone(prev);
  switch (ev.t) {
    case 'setupDeal': {
      const p = b.players[ev.player];
      for (const c of ev.prizes) {
        const slot = c.zone.kind === 'prize' ? c.zone.slot : p.prizes.findIndex((x) => x === null);
        if (slot < 0 || p.prizes[slot]) continue;
        p.prizes[slot] = c.id;
        b.cards[c.id] = { id: c.id, ...(c.docId ? { docId: c.docId } : {}), zone: { kind: 'prize', player: ev.player, slot } };
        p.deck--;
      }
      for (const c of ev.hand) {
        p.hand.push(c.id);
        b.cards[c.id] = { id: c.id, ...(c.docId ? { docId: c.docId } : {}), zone: { kind: 'hand', player: ev.player } };
        p.deck--;
      }
      break;
    }
    case 'reveal':
      for (const c of ev.cards) {
        const known = b.cards[c.id];
        if (known && c.docId) known.docId = c.docId;
      }
      break;
    case 'coinFlip':
      b.lastCoin = { player: ev.player, heads: ev.heads };
      break;
    case 'turnStart':
      b.current = ev.player;
      b.turn = ev.turn;
      break;
    case 'move': {
      const id = adopt(b, ev.card.id, ev.from);
      if (ev.card.docId) b.cards[id]!.docId = ev.card.docId;
      else if (!ev.reveal && ev.to.kind === 'deck') delete b.cards[id]!.docId;
      place(b, id, ev.to);
      break;
    }
    case 'shuffle':
      break;
    case 'evolve': {
      const from = b.cards[ev.from];
      if (!from) break;
      const id = adopt(b, ev.to.id, ev.to.zone);
      if (ev.to.docId) b.cards[id]!.docId = ev.to.docId;
      // Новая стадия встаёт на место старой, старая уходит под неё.
      const where = from.zone;
      detach(b, ev.from);
      place(b, id, where);
      b.attached[id] = [...(b.attached[ev.from] ?? []), ev.from];
      delete b.attached[ev.from];
      for (const sub of b.attached[id]!) b.cards[sub]!.zone = { kind: 'attached', to: id, as: sub === ev.from ? 'evolution' : attachedKind(b, sub) };
      if (b.damage[ev.from]) b.damage[id] = b.damage[ev.from]!;
      delete b.damage[ev.from];
      break;
    }
    case 'attachEnergy': {
      const id = adopt(b, ev.energy.id, ev.energy.zone);
      if (ev.energy.docId) b.cards[id]!.docId = ev.energy.docId;
      place(b, id, { kind: 'attached', to: ev.to, as: 'energy' });
      break;
    }
    case 'playTrainer': {
      const id = adopt(b, ev.card.id, ev.card.zone);
      if (ev.card.docId) b.cards[id]!.docId = ev.card.docId;
      break;
    }
    case 'retreat': {
      const fromCard = b.cards[ev.from];
      const toCard = b.cards[ev.to];
      if (!fromCard || !toCard) break;
      const benchZone = toCard.zone;
      const activeZone = fromCard.zone;
      for (const e of ev.discarded) place(b, e, { kind: 'discard', player: ownerOf(activeZone, b) ?? 'p1' });
      detach(b, ev.from);
      detach(b, ev.to);
      place(b, ev.to, activeZone);
      place(b, ev.from, benchZone);
      break;
    }
    case 'damage':
      b.damage[ev.target] = (b.damage[ev.target] ?? 0) + ev.amount;
      break;
    case 'heal': {
      const left = Math.max(0, (b.damage[ev.target] ?? 0) - ev.amount);
      if (left) b.damage[ev.target] = left;
      else delete b.damage[ev.target];
      break;
    }
    case 'condition': {
      const list = new Set(b.conditions[ev.target] ?? []);
      if (ev.add) list.add(ev.add);
      if (ev.remove) list.delete(ev.remove);
      b.conditions[ev.target] = [...list];
      break;
    }
    case 'knockout':
      if (!b.knockedOut.includes(ev.target)) b.knockedOut.push(ev.target);
      break;
    case 'takePrize':
      // Объявление и счёт: сами карты призов едут в руку следующими событиями `move`.
      b.players[ev.player].prizesTaken += ev.cards.length;
      for (const c of ev.cards) if (c.docId && b.cards[c.id]) b.cards[c.id]!.docId = c.docId;
      break;
    case 'useAbility':
    case 'attack':
    case 'manualEffect':
      break;
    case 'log':
      b.log.push(ev.text);
      break;
    case 'gameOver':
      b.winner = ev.winner;
      b.current = null;
      break;
  }
  return b;
}

/** Чья зона (у стадиона и прицепленных — по хозяину покемона). */
export function ownerOf(zone: Zone, board: Board): PlayerId | null {
  if ('player' in zone) return zone.player;
  if (zone.kind === 'attached') {
    const host = board.cards[zone.to];
    return host ? ownerOf(host.zone, board) : null;
  }
  return null;
}

function attachedKind(b: Board, id: InstanceId): 'energy' | 'tool' | 'evolution' {
  const z = b.cards[id]?.zone;
  return z?.kind === 'attached' ? z.as : 'energy';
}

/**
 * Найти карту по ID. Если модель её не знает — взять временную (или новую из колоды)
 * в зоне `from` и дать ей настоящий ID.
 */
function adopt(b: Board, id: InstanceId, from: Zone): InstanceId {
  if (b.cards[id]) return id;
  const player = ownerOf(from, b) ?? 'p1';
  const p = b.players[player];
  let anon: InstanceId | undefined;
  if (from.kind === 'hand') anon = p.hand.find((x) => x.startsWith('anon:'));
  else if (from.kind === 'prize') {
    const at = p.prizes[from.slot];
    anon = at && at.startsWith('anon:') ? at : p.prizes.find((x): x is string => !!x && x.startsWith('anon:'));
  }
  if (anon) {
    const card = b.cards[anon]!;
    delete b.cards[anon];
    b.cards[id] = { ...card, id };
    p.hand = p.hand.map((x) => (x === anon ? id : x));
    p.prizes = p.prizes.map((x) => (x === anon ? id : x));
    return id;
  }
  // Карта из колоды (взять карту, поиск) или зона, которую модель не вела.
  if (from.kind === 'deck') p.deck = Math.max(0, p.deck - 1);
  b.cards[id] = { id, zone: from };
  return id;
}

/** Убрать карту с текущего места (не удаляя из `cards`). */
function detach(b: Board, id: InstanceId): void {
  const card = b.cards[id];
  if (!card) return;
  const z = card.zone;
  if (z.kind === 'attached') {
    b.attached[z.to] = (b.attached[z.to] ?? []).filter((x) => x !== id);
    return;
  }
  if (z.kind === 'stadium') {
    if (b.stadium === id) b.stadium = null;
    return;
  }
  const p = b.players[z.player];
  switch (z.kind) {
    case 'hand':
      p.hand = p.hand.filter((x) => x !== id);
      break;
    case 'active':
      if (p.active === id) p.active = null;
      break;
    case 'bench':
      p.bench = p.bench.map((x) => (x === id ? null : x));
      break;
    case 'prize':
      p.prizes = p.prizes.map((x) => (x === id ? null : x));
      break;
    case 'discard':
    case 'lostZone':
      p.discard = p.discard.filter((x) => x !== id);
      break;
    case 'deck':
      break;
  }
}

/** Положить карту в зону. Прицепленные карты покемона, ушедшего со стола, идут за ним. */
function place(b: Board, id: InstanceId, to: Zone): void {
  const card = b.cards[id] ?? (b.cards[id] = { id, zone: to });
  detach(b, id);
  card.zone = to;
  switch (to.kind) {
    case 'attached':
      (b.attached[to.to] ??= []).push(id);
      return;
    case 'stadium': {
      const old = b.stadium;
      b.stadium = id;
      if (old && old !== id) {
        const owner = ownerOf(b.cards[old]!.zone, b) ?? 'p1';
        b.cards[old]!.zone = { kind: 'discard', player: owner };
        b.players[owner].discard.push(old);
      }
      return;
    }
  }
  const p = b.players[to.player];
  switch (to.kind) {
    case 'hand':
      p.hand.push(id);
      break;
    case 'active':
      p.active = id;
      break;
    case 'bench':
      p.bench[to.slot] = id;
      break;
    case 'prize':
      p.prizes[to.slot] = id;
      break;
    case 'discard':
    case 'lostZone':
      p.discard.push(id);
      break;
    case 'deck':
      p.deck++;
      delete b.cards[id];
      break;
  }
  // Покемон ушёл со стола: прицепленные карты уходят туда же, урон и состояния забываются.
  // В сбросе покемон ложится сверху своих энергий.
  if (to.kind !== 'active' && to.kind !== 'bench') {
    const subs = b.attached[id] ?? [];
    if ((to.kind === 'discard' || to.kind === 'lostZone') && subs.length) {
      p.discard = p.discard.filter((x) => x !== id);
      p.discard.push(...subs.filter((sub) => b.cards[sub]), id);
    }
    for (const sub of subs) {
      const subCard = b.cards[sub];
      if (!subCard) continue;
      subCard.zone = { ...to };
      if (to.kind === 'hand') p.hand.push(sub);
    }
    delete b.attached[id];
    delete b.damage[id];
    delete b.conditions[id];
    b.knockedOut = b.knockedOut.filter((x) => x !== id);
  }
}

function clone(b: Board): Board {
  return {
    ...b,
    cards: Object.fromEntries(Object.entries(b.cards).map(([k, v]) => [k, { ...v }])),
    players: {
      p1: clonePlayer(b.players.p1),
      p2: clonePlayer(b.players.p2),
    },
    attached: Object.fromEntries(Object.entries(b.attached).map(([k, v]) => [k, [...v]])),
    damage: { ...b.damage },
    conditions: Object.fromEntries(Object.entries(b.conditions).map(([k, v]) => [k, [...v]])),
    knockedOut: [...b.knockedOut],
    log: [...b.log],
  };
}

function clonePlayer(p: PlayerBoard): PlayerBoard {
  return { ...p, hand: [...p.hand], prizes: [...p.prizes], discard: [...p.discard], bench: [...p.bench] };
}
