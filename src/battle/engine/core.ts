/**
 * Ядро движка: поиск карт, перемещения, урон, нокауты, призы, победа,
 * проверка между ходами и начало хода. Всё работает с изменяемой копией
 * состояния внутри `Game` и пишет события в `g.ev`.
 */
import type {
  BattleCard,
  BattleEvent,
  CardView,
  InstanceId,
  PlayerId,
  SpecialCondition,
  Zone,
} from '../contract';
import { hpBonusOf } from './effects/passive';
import { flipCoin, shuffleInPlace } from './rng';
import {
  PLAYERS,
  other,
  type GameOverReason,
  type GameState,
  type PlayerState,
  type Prompt,
  type PromptKind,
  type Slot,
} from './state';

export interface Game {
  s: GameState;
  ev: BattleEvent[];
}

/** Недопустимое действие. Текст — причина по-русски для игрока. */
export class Reject extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Reject';
  }
}

export function reject(message: string): never {
  throw new Reject(message);
}

export function log(g: Game, text: string): void {
  g.ev.push({ t: 'log', text });
}

/* ───────────── Карты ───────────── */

export function cardOf(s: GameState, id: InstanceId): BattleCard {
  const c = s.cards[id];
  if (!c) reject('Такой карты в партии нет.');
  return c.card;
}

export function ownerOf(s: GameState, id: InstanceId): PlayerId {
  const c = s.cards[id];
  if (!c) reject('Такой карты в партии нет.');
  return c.owner;
}

export function nameOf(s: GameState, id: InstanceId): string {
  return s.cards[id]?.card.name ?? id;
}

export function isBasicPokemon(card: BattleCard): boolean {
  // Стадии может не быть в данных (у части старых карт TCGdex): тогда базовый — тот, кто ни из кого не эволюционирует.
  return card.category === 'Pokemon' && (card.stage === 'Basic' || (card.stage === undefined && !card.evolvesFrom));
}

export function isEnergy(card: BattleCard): boolean {
  return card.category === 'Energy';
}

/** Сколько призов отдаёт покемон. Если в карте нет prizeValue — по Rule Box. */
export function prizeValueOf(card: BattleCard): number {
  if (card.prizeValue) return card.prizeValue;
  switch (card.ruleBox) {
    case 'Mega ex':
    case 'VMAX':
    case 'TAG TEAM':
    case 'V-UNION':
      return 3;
    case 'ex':
    case 'EX':
    case 'V':
    case 'VSTAR':
    case 'GX':
      return 2;
    default:
      return 1;
  }
}

export function cardView(s: GameState, id: InstanceId, zone: Zone): CardView {
  return { id, docId: s.cards[id]?.card.docId, zone };
}

/* ───────────── Покемоны в игре ───────────── */

export interface SlotRef {
  owner: PlayerId;
  slot: Slot;
  /** 'active' или номер места на скамейке. */
  where: 'active' | number;
}

export function slotZone(ref: SlotRef): Zone {
  return ref.where === 'active'
    ? { kind: 'active', player: ref.owner }
    : { kind: 'bench', player: ref.owner, slot: ref.where };
}

export function inPlay(s: GameState, player: PlayerId): SlotRef[] {
  const p = s.players[player];
  const out: SlotRef[] = [];
  if (p.active) out.push({ owner: player, slot: p.active, where: 'active' });
  p.bench.forEach((slot, i) => {
    if (slot) out.push({ owner: player, slot, where: i });
  });
  return out;
}

export function allInPlay(s: GameState): SlotRef[] {
  return [...inPlay(s, 'p1'), ...inPlay(s, 'p2')];
}

/** Покемон по ID любой его карты (верхней, стадии под ней). */
export function findSlot(s: GameState, id: InstanceId): SlotRef | null {
  for (const ref of allInPlay(s)) {
    if (ref.slot.top === id || ref.slot.under.includes(id)) return ref;
  }
  return null;
}

export function mustOwnSlot(s: GameState, id: InstanceId | undefined, player: PlayerId): SlotRef {
  if (!id) reject('Не выбран покемон.');
  const ref = findSlot(s, id);
  if (!ref) reject('Этого покемона нет в игре.');
  if (ref.owner !== player) reject('Это покемон соперника.');
  return ref;
}

export function topCard(s: GameState, slot: Slot): BattleCard {
  return cardOf(s, slot.top);
}

/** Здоровье покемона с прибавкой от инструментов. Без данных о здоровье — 0 (сам не выбывает). */
export function hpOf(s: GameState, slot: Slot): number {
  const card = topCard(s, slot);
  if (!card.hp) return 0;
  const stadium = s.stadium ? s.cards[s.stadium.id]?.card : null;
  return card.hp + hpBonusOf(card, slot.tools.map((id) => cardOf(s, id)), stadium);
}

export function newSlot(id: InstanceId, turn: number): Slot {
  return { top: id, under: [], energy: [], tools: [], damage: 0, conditions: [], playedTurn: turn, abilitiesUsed: [] };
}

export function benchCount(p: PlayerState): number {
  return p.bench.filter(Boolean).length;
}

export function freeBenchIndex(p: PlayerState): number {
  return p.bench.findIndex((b) => b === null);
}

export function hasPokemonInPlay(s: GameState, player: PlayerId): boolean {
  return inPlay(s, player).length > 0;
}

/** Все карты покемона: стадии, энергия, инструменты. */
export function slotCards(slot: Slot): InstanceId[] {
  return [...slot.under, slot.top, ...slot.energy, ...slot.tools];
}

/* ───────────── Где лежит карта ───────────── */

export function zoneOf(s: GameState, id: InstanceId): Zone | null {
  for (const player of PLAYERS) {
    const p = s.players[player];
    if (p.deck.includes(id)) return { kind: 'deck', player };
    const h = p.hand.indexOf(id);
    if (h >= 0) return { kind: 'hand', player, index: h };
    const pr = p.prizes.indexOf(id);
    if (pr >= 0) return { kind: 'prize', player, slot: pr };
    if (p.discard.includes(id)) return { kind: 'discard', player };
    if (p.lostZone.includes(id)) return { kind: 'lostZone', player };
  }
  if (s.stadium?.id === id) return { kind: 'stadium' };
  for (const ref of allInPlay(s)) {
    const sl = ref.slot;
    if (sl.top === id) return slotZone(ref);
    if (sl.under.includes(id)) return { kind: 'attached', to: sl.top, as: 'evolution' };
    if (sl.energy.includes(id)) return { kind: 'attached', to: sl.top, as: 'energy' };
    if (sl.tools.includes(id)) return { kind: 'attached', to: sl.top, as: 'tool' };
  }
  return null;
}

/** Убрать карту из её места. Верхнюю карту покемона так не убрать — для неё свои функции. */
export function detach(s: GameState, id: InstanceId): void {
  for (const player of PLAYERS) {
    const p = s.players[player];
    for (const list of [p.deck, p.hand, p.discard, p.lostZone]) {
      const i = list.indexOf(id);
      if (i >= 0) {
        list.splice(i, 1);
        return;
      }
    }
    const pr = p.prizes.indexOf(id);
    if (pr >= 0) {
      p.prizes[pr] = null;
      return;
    }
  }
  if (s.stadium?.id === id) {
    s.stadium = null;
    return;
  }
  for (const ref of allInPlay(s)) {
    const sl = ref.slot;
    if (sl.top === id) throw new Error('detach: верхняя карта покемона');
    for (const list of [sl.under, sl.energy, sl.tools]) {
      const i = list.indexOf(id);
      if (i >= 0) {
        list.splice(i, 1);
        return;
      }
    }
  }
}

/** Публичная ли зона: карту в ней видят оба. */
export function isPublicZone(z: Zone): boolean {
  return z.kind !== 'deck' && z.kind !== 'hand' && z.kind !== 'prize';
}

export function moveEvent(g: Game, id: InstanceId, from: Zone, to: Zone, reveal?: boolean): void {
  g.ev.push({
    t: 'move',
    card: cardView(g.s, id, to),
    from,
    to,
    reveal: reveal ?? (isPublicZone(from) || isPublicZone(to)),
  });
}

/** Карта уходит в сброс хозяина (или туда, куда велит её правило). */
export function toDiscard(g: Game, id: InstanceId): void {
  const from = zoneOf(g.s, id);
  if (!from) return;
  detach(g.s, id);
  const owner = ownerOf(g.s, id);
  g.s.players[owner].discard.push(id);
  moveEvent(g, id, from, { kind: 'discard', player: owner }, true);
}

/** Покемон целиком (все его карты) уходит в сброс; место освобождается. */
export function discardSlot(g: Game, ref: SlotRef): void {
  const p = g.s.players[ref.owner];
  const from = slotZone(ref);
  if (ref.where === 'active') p.active = null;
  else p.bench[ref.where] = null;
  const sl = ref.slot;
  for (const id of [...sl.energy, ...sl.tools]) {
    p.discard.push(id);
    moveEvent(g, id, { kind: 'attached', to: sl.top, as: zoneAsOf(sl, id) }, { kind: 'discard', player: ref.owner }, true);
  }
  for (const id of [...sl.under, sl.top]) {
    p.discard.push(id);
    moveEvent(g, id, from, { kind: 'discard', player: ref.owner }, true);
  }
}

function zoneAsOf(sl: Slot, id: InstanceId): 'energy' | 'tool' | 'evolution' {
  if (sl.energy.includes(id)) return 'energy';
  if (sl.tools.includes(id)) return 'tool';
  return 'evolution';
}

export function draw(g: Game, player: PlayerId, count: number): number {
  const p = g.s.players[player];
  let drawn = 0;
  for (let i = 0; i < count && p.deck.length > 0; i++) {
    const id = p.deck.shift()!;
    p.hand.push(id);
    moveEvent(g, id, { kind: 'deck', player }, { kind: 'hand', player, index: p.hand.length - 1 }, false);
    drawn++;
  }
  return drawn;
}

export function shuffleDeck(g: Game, player: PlayerId): void {
  shuffleInPlace(g.s.players[player].rng, g.s.players[player].deck);
  g.ev.push({ t: 'shuffle', player });
}

export function coin(g: Game, player: PlayerId, reason: 'firstTurn' | 'effect' | 'condition'): boolean {
  const heads = flipCoin(g.s.coin);
  g.ev.push({ t: 'coinFlip', player, heads, reason });
  return heads;
}

/* ───────────── Состояния ───────────── */

const ROTATING: SpecialCondition[] = ['asleep', 'confused', 'paralyzed'];

export function addCondition(g: Game, ref: SlotRef, cond: SpecialCondition): void {
  if (ref.where !== 'active') return; // состояния бывают только у активного
  const sl = ref.slot;
  if (ROTATING.includes(cond)) {
    for (const c of ROTATING) {
      if (c !== cond && sl.conditions.includes(c)) removeCondition(g, ref, c);
    }
  }
  if (!sl.conditions.includes(cond)) sl.conditions.push(cond);
  if (cond === 'paralyzed') sl.paralyzedTurn = g.s.turn;
  g.ev.push({ t: 'condition', target: sl.top, add: cond });
}

export function removeCondition(g: Game, ref: SlotRef, cond: SpecialCondition): void {
  const sl = ref.slot;
  const i = sl.conditions.indexOf(cond);
  if (i < 0) return;
  sl.conditions.splice(i, 1);
  if (cond === 'paralyzed') delete sl.paralyzedTurn;
  g.ev.push({ t: 'condition', target: sl.top, remove: cond });
}

export function clearConditions(g: Game, ref: SlotRef): void {
  for (const c of [...ref.slot.conditions]) removeCondition(g, ref, c);
}

/* ───────────── Урон ───────────── */

export function placeDamage(
  g: Game,
  ref: SlotRef,
  amount: number,
  flags: { weakness?: boolean; resistance?: boolean } = {},
): void {
  if (amount <= 0) return;
  ref.slot.damage += amount;
  g.ev.push({
    t: 'damage',
    target: ref.slot.top,
    amount,
    weakness: !!flags.weakness,
    resistance: !!flags.resistance,
    hpLeft: Math.max(0, hpOf(g.s, ref.slot) - ref.slot.damage),
  });
}

export function heal(g: Game, ref: SlotRef, amount: number): void {
  const healed = Math.min(amount, ref.slot.damage);
  if (healed <= 0) return;
  ref.slot.damage -= healed;
  g.ev.push({ t: 'heal', target: ref.slot.top, amount: healed, hpLeft: hpOf(g.s, ref.slot) - ref.slot.damage });
}

/**
 * Нокауты: все покемоны с уроном не меньше HP уходят в сброс, соперник
 * хозяина берёт призы. Покемоны без HP (нет данных) не выбывают сами.
 */
export function processKnockouts(g: Game): void {
  const out = allInPlay(g.s).filter((r) => {
    const hp = hpOf(g.s, r.slot);
    return hp > 0 && r.slot.damage >= hp;
  });
  for (const ref of out) {
    const value = prizeValueOf(topCard(g.s, ref.slot));
    g.ev.push({ t: 'knockout', target: ref.slot.top });
    log(g, `${nameOf(g.s, ref.slot.top)} выбывает.`);
    discardSlot(g, ref);
    takePrizes(g, other(ref.owner), value);
  }
}

export function takePrizes(g: Game, player: PlayerId, count: number): void {
  const p = g.s.players[player];
  const taken: { id: InstanceId; slot: number }[] = [];
  for (let i = 0; i < p.prizes.length && taken.length < count; i++) {
    const id = p.prizes[i];
    if (id) taken.push({ id, slot: i });
  }
  if (taken.length === 0) return;
  // Сначала объявление (сцена поднимает эти карты), потом карты едут в руку.
  g.ev.push({ t: 'takePrize', player, cards: taken.map(({ id, slot }) => cardView(g.s, id, { kind: 'prize', player, slot })) });
  for (const { id, slot } of taken) {
    p.prizes[slot] = null;
    p.hand.push(id);
    moveEvent(g, id, { kind: 'prize', player, slot }, { kind: 'hand', player, index: p.hand.length - 1 }, false);
  }
}

export function prizesLeft(p: PlayerState): number {
  return p.prizes.filter(Boolean).length;
}

/* ───────────── Конец партии ───────────── */

export function gameOver(g: Game, winner: PlayerId | null, reason: GameOverReason): void {
  if (g.s.phase === 'over') return;
  g.s.phase = 'over';
  g.s.result = { winner, reason };
  g.s.prompt = null;
  g.s.promptStep = null;
  g.s.pending = [];
  g.ev.push({ t: 'gameOver', winner, reason });
}

/**
 * Победа по призам и по пустому столу. Если выиграли оба — у кого больше
 * условий, тот и победил; поровну — тай-брейк (`winner: null`).
 */
export function checkWin(g: Game): boolean {
  if (g.s.phase !== 'play') return g.s.phase === 'over';
  const wins: Record<PlayerId, GameOverReason[]> = { p1: [], p2: [] };
  for (const pl of PLAYERS) {
    if (prizesLeft(g.s.players[pl]) === 0) wins[pl].push('prizes');
    if (!hasPokemonInPlay(g.s, other(pl))) wins[pl].push('noPokemon');
  }
  const a = wins.p1.length;
  const b = wins.p2.length;
  if (a === 0 && b === 0) return false;
  if (a > b) gameOver(g, 'p1', wins.p1[0]!);
  else if (b > a) gameOver(g, 'p2', wins.p2[0]!);
  else gameOver(g, null, 'tiebreaker');
  return true;
}

/* ───────────── Запросы ───────────── */

export function setPrompt(
  g: Game,
  player: PlayerId,
  kind: PromptKind,
  text: string,
  options: string[],
  min = 1,
  max = 1,
): Prompt {
  const prompt: Prompt = { id: `${g.s.seq}:${kind}:${player}`, player, kind, text, options, min, max };
  g.s.prompt = prompt;
  g.s.promptStep = null;
  return prompt;
}

/* ───────────── Между ходами ───────────── */

/**
 * Двигает партию дальше, пока никто не должен выбирать: проверяет победу,
 * просит выставить нового активного, делает отложенные шаги (проверку между
 * ходами, начало следующего хода).
 */
export function advance(g: Game): void {
  for (let guard = 0; guard < 100; guard++) {
    if (g.s.phase !== 'play' || g.s.prompt) return;
    if (checkWin(g)) return;
    const order: PlayerId[] = [other(g.s.current), g.s.current];
    const needs = order.find((pl) => !g.s.players[pl].active && benchCount(g.s.players[pl]) > 0);
    if (needs) {
      const options = inPlay(g.s, needs).map((r) => r.slot.top);
      setPrompt(g, needs, 'promote', 'Выберите нового активного покемона со скамейки.', options);
      return;
    }
    const step = g.s.pending.shift();
    if (!step) return;
    if (step === 'checkup') checkup(g);
    else startTurn(g, other(g.s.current));
  }
  throw new Error('advance: зациклился');
}

/** Ход кончился: дальше проверка между ходами и ход соперника. */
export function endTurn(g: Game): void {
  g.s.afterAttack = false;
  g.s.pending = ['checkup', 'nextTurn'];
  advance(g);
}

/** Проверка между ходами: отравление, ожог, сон, паралич — по книге, для обоих. */
export function checkup(g: Game): void {
  const ending = g.s.current;
  const order: PlayerId[] = [ending, other(ending)];
  const actives = (): { pl: PlayerId; ref: SlotRef }[] =>
    order.flatMap((pl) => {
      const slot = g.s.players[pl].active;
      return slot ? [{ pl, ref: { owner: pl, slot, where: 'active' as const } }] : [];
    });
  for (const { ref } of actives()) {
    if (ref.slot.conditions.includes('poisoned')) placeDamage(g, ref, 10);
  }
  for (const { pl, ref } of actives()) {
    if (ref.slot.conditions.includes('burned')) {
      placeDamage(g, ref, 20);
      if (coin(g, pl, 'condition')) removeCondition(g, ref, 'burned');
    }
  }
  for (const { pl, ref } of actives()) {
    if (ref.slot.conditions.includes('asleep')) {
      if (coin(g, pl, 'condition')) removeCondition(g, ref, 'asleep');
    }
  }
  for (const { pl, ref } of actives()) {
    if (
      ref.slot.conditions.includes('paralyzed') &&
      pl === ending &&
      g.s.turn > (ref.slot.paralyzedTurn ?? -1)
    ) {
      removeCondition(g, ref, 'paralyzed');
    }
  }
  processKnockouts(g);
}

export function startTurn(g: Game, player: PlayerId): void {
  const s = g.s;
  s.turn += 1;
  s.current = player;
  const p = s.players[player];
  p.turnsTaken += 1;
  p.energyAttached = false;
  p.supporterPlayed = false;
  p.stadiumPlayed = false;
  p.retreated = false;
  p.turnFlags = [];
  for (const pl of PLAYERS) for (const r of inPlay(s, pl)) r.slot.abilitiesUsed = [];
  g.ev.push({ t: 'turnStart', player, turn: s.turn });
  if (p.deck.length === 0) {
    log(g, 'Колода пуста: взять карту нечем.');
    gameOver(g, other(player), 'deckOut');
    return;
  }
  draw(g, player, 1);
}

/** Первый ли это ход того игрока, который ходит первым. */
export function isFirstPlayersFirstTurn(s: GameState): boolean {
  return s.current === s.first && s.players[s.current].turnsTaken === 1;
}
