/**
 * Что видит игрок. Карты, которых он не должен знать, приходят без docId:
 * чужая рука, все колоды (свою он тоже не видит), все призы, чужие покемоны
 * рубашкой вверх во время подготовки. Колода — только число карт: порядок ID
 * в колоде выдал бы, где лежит уже виденная карта.
 */
import type { BattleEvent, CardView, InstanceId, PlayerId, PokemonView, Zone } from '../contract';
import { ownerOf, slotZone, type SlotRef } from './core';
import { PLAYERS, type GameResult, type GameState, type Prompt, type Slot } from './state';

export interface SideView {
  active: PokemonView | null;
  /** Ровно столько ячеек, сколько мест на скамейке; пустое место — null. */
  bench: (PokemonView | null)[];
  hand: CardView[];
  deckCount: number;
  prizes: (CardView | null)[];
  discard: CardView[];
  lostZone: CardView[];
  energyAttached: boolean;
  supporterPlayed: boolean;
  stadiumPlayed: boolean;
  retreated: boolean;
  vstarUsed: boolean;
  gxUsed: boolean;
  mulligans: number;
  ready: boolean;
}

export interface BattleView {
  me: PlayerId;
  phase: GameState['phase'];
  turn: number;
  current: PlayerId;
  first: PlayerId | null;
  seq: number;
  stadium: CardView | null;
  players: Record<PlayerId, SideView>;
  /** Запрос, если выбирать этому игроку. */
  prompt: Prompt | null;
  /** Кто сейчас выбирает, если запрос чужой. */
  waitingFor: PlayerId | null;
  afterAttack: boolean;
  result: GameResult | null;
}

function shown(s: GameState, id: InstanceId, zone: Zone, visible: boolean): CardView {
  return visible ? { id, docId: s.cards[id]!.card.docId, zone } : { id, zone };
}

function pokemonView(s: GameState, ref: SlotRef, visible: boolean): PokemonView {
  const sl: Slot = ref.slot;
  const zone = slotZone(ref);
  const attached: CardView[] = [
    ...sl.under.map((id) => shown(s, id, { kind: 'attached', to: sl.top, as: 'evolution' }, visible)),
    ...sl.energy.map((id) => shown(s, id, { kind: 'attached', to: sl.top, as: 'energy' }, visible)),
    ...sl.tools.map((id) => shown(s, id, { kind: 'attached', to: sl.top, as: 'tool' }, visible)),
  ];
  return {
    ...shown(s, sl.top, zone, visible),
    damage: sl.damage,
    conditions: [...sl.conditions],
    attached,
  };
}

function sideView(s: GameState, owner: PlayerId, viewer: PlayerId): SideView {
  const p = s.players[owner];
  const mine = owner === viewer;
  // Во время подготовки покемоны лежат рубашкой вверх: соперник их не видит.
  const inPlayVisible = mine || s.phase !== 'setup';
  return {
    active: p.active ? pokemonView(s, { owner, slot: p.active, where: 'active' }, inPlayVisible) : null,
    bench: p.bench.map((slot, i) => (slot ? pokemonView(s, { owner, slot, where: i }, inPlayVisible) : null)),
    hand: p.hand.map((id, index) => shown(s, id, { kind: 'hand', player: owner, index }, mine)),
    deckCount: p.deck.length,
    prizes: p.prizes.map((id, slot) => (id ? shown(s, id, { kind: 'prize', player: owner, slot }, false) : null)),
    discard: p.discard.map((id) => shown(s, id, { kind: 'discard', player: owner }, true)),
    lostZone: p.lostZone.map((id) => shown(s, id, { kind: 'lostZone', player: owner }, true)),
    energyAttached: p.energyAttached,
    supporterPlayed: p.supporterPlayed,
    stadiumPlayed: p.stadiumPlayed,
    retreated: p.retreated,
    vstarUsed: p.vstarUsed,
    gxUsed: p.gxUsed,
    mulligans: p.mulligans,
    ready: p.ready,
  };
}

export function viewFor(s: GameState, viewer: PlayerId): BattleView {
  const players = Object.fromEntries(PLAYERS.map((pl) => [pl, sideView(s, pl, viewer)])) as Record<PlayerId, SideView>;
  const mine = s.prompt?.player === viewer;
  return {
    me: viewer,
    phase: s.phase,
    turn: s.turn,
    current: s.current,
    first: s.first,
    seq: s.seq,
    stadium: s.stadium ? shown(s, s.stadium.id, { kind: 'stadium' }, true) : null,
    players,
    prompt: mine ? structuredClone(s.prompt) : null,
    waitingFor: s.prompt && !mine ? s.prompt.player : null,
    afterAttack: s.afterAttack,
    result: s.result ? { ...s.result } : null,
  };
}

/**
 * События глазами игрока: у перемещений, которых он не видел (взял соперник,
 * карта ушла в призы), docId убирается. Свою взятую карту игрок видит.
 */
export function eventsFor(s: GameState, events: BattleEvent[], viewer: PlayerId): BattleEvent[] {
  return events.map((e) => {
    if (e.t !== 'move' || e.reveal) return e;
    const owner = ownerOf(s, e.card.id);
    const touchesOwnHand =
      owner === viewer && ((e.from.kind === 'hand' && e.from.player === viewer) || (e.to.kind === 'hand' && e.to.player === viewer));
    if (touchesOwnHand) return e;
    const card: CardView = { id: e.card.id, zone: e.card.zone };
    return { ...e, card };
  });
}
