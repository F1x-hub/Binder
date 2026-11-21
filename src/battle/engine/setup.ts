/**
 * Начало партии: карты получают ID, колоды тасуются по зёрнам игроков,
 * монетка решает, кто выбирает очерёдность, раздача, муллиганы, призы.
 */
import type { BattleCard, BattleEvent, PlayerId } from '../contract';
import { draw, isBasicPokemon, log, moveEvent, setPrompt, shuffleDeck, coin, type Game } from './core';
import { rngFrom, shuffleInPlace } from './rng';
import {
  BENCH_SIZE,
  HAND_SIZE,
  MIN_DECK,
  PLAYERS,
  PRIZE_COUNT,
  type GameConfig,
  type GameState,
  type PlayerState,
  type Prompt,
} from './state';

export class SetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SetupError';
  }
}

function checkDeckForBattle(player: PlayerId, deck: BattleCard[]): void {
  if (deck.length < MIN_DECK) {
    throw new SetupError(`В колоде игрока ${player} ${deck.length} карт, нужно хотя бы ${MIN_DECK}.`);
  }
  if (!deck.some(isBasicPokemon)) {
    throw new SetupError(`В колоде игрока ${player} нет базового покемона.`);
  }
}

function emptyPlayer(seed: string): PlayerState {
  return {
    deck: [],
    hand: [],
    prizes: [],
    discard: [],
    lostZone: [],
    active: null,
    bench: Array.from({ length: BENCH_SIZE }, () => null),
    benchSize: BENCH_SIZE,
    rng: rngFrom(seed),
    turnsTaken: 0,
    energyAttached: false,
    supporterPlayed: false,
    stadiumPlayed: false,
    retreated: false,
    vstarUsed: false,
    gxUsed: false,
    mulligans: 0,
    mulliganBonus: 0,
    ready: false,
  };
}

export interface CreateResult {
  state: GameState;
  events: BattleEvent[];
  prompt?: Prompt;
}

/**
 * Новая партия. ID карт — `p1-00`…: номер даётся после тасовки по секретному
 * зерну, поэтому по ID и списку колоды нельзя узнать, какая это карта.
 */
export function createGame(config: GameConfig): CreateResult {
  for (const pl of PLAYERS) checkDeckForBattle(pl, config.decks[pl]);
  const s: GameState = {
    version: 1,
    phase: 'setup',
    turn: 0,
    current: 'p1',
    first: null,
    seq: 0,
    cards: {},
    players: { p1: emptyPlayer(`deck:${config.seeds.p1}`), p2: emptyPlayer(`deck:${config.seeds.p2}`) },
    stadium: null,
    coin: rngFrom(`coin:${config.seeds.coin}`),
    prompt: null,
    pending: [],
    afterAttack: false,
    result: null,
  };
  const g: Game = { s, ev: [] };

  // Сначала монетка (книга, с. 8). Бросают за p1: орёл — очерёдность выбирает p1, решка — p2.
  const chooser: PlayerId = coin(g, 'p1', 'firstTurn') ? 'p1' : 'p2';

  for (const pl of PLAYERS) {
    const p = s.players[pl];
    const list = config.decks[pl].map((card) => structuredClone(card));
    shuffleInPlace(p.rng, list);
    const width = String(list.length - 1).length;
    list.forEach((card, i) => {
      const id = `${pl}-${String(i).padStart(Math.max(2, width), '0')}`;
      s.cards[id] = { owner: pl, card };
      p.deck.push(id);
    });
    shuffleInPlace(p.rng, p.deck);
  }

  // Муллиганы обязательны, поэтому движок делает их сам.
  for (const pl of PLAYERS) {
    const p = s.players[pl];
    for (;;) {
      draw(g, pl, HAND_SIZE);
      if (p.hand.some((id) => isBasicPokemon(s.cards[id]!.card))) break;
      p.mulligans += 1;
      log(g, `Муллиган: у игрока ${pl} нет базового покемона, рука показана сопернику.`);
      for (const id of [...p.hand]) {
        moveEvent(g, id, { kind: 'hand', player: pl }, { kind: 'deck', player: pl }, true);
      }
      p.deck.push(...p.hand);
      p.hand = [];
      shuffleDeck(g, pl);
    }
  }
  const [m1, m2] = [s.players.p1.mulligans, s.players.p2.mulligans];
  s.players.p1.mulliganBonus = Math.max(0, m2 - m1);
  s.players.p2.mulliganBonus = Math.max(0, m1 - m2);

  for (const pl of PLAYERS) {
    const p = s.players[pl];
    const prizes = p.deck.splice(0, PRIZE_COUNT);
    p.prizes = prizes;
    prizes.forEach((id, slot) => moveEvent(g, id, { kind: 'deck', player: pl }, { kind: 'prize', player: pl, slot }, false));
    g.ev.push({ t: 'setupDeal', player: pl, hand: p.hand.length, prizes: p.prizes.length });
  }

  const prompt = setPrompt(g, chooser, 'chooseFirst', 'Вы выиграли монетку. Ходить первым или вторым?', ['first', 'second']);
  return { state: s, events: g.ev, prompt };
}
