/**
 * Карты-фикстуры: настоящие карты TCGdex (api.tcgdex.net/v2/en/cards/{id},
 * сверено 21 ноября 2026), вписанные руками как `BattleCard`.
 * Сокращённые колоды и хелперы для тестов движка.
 */
import type { BattleAttack, BattleCard, EnergyType, InstanceId, PlayerId } from '../../../../src/battle/contract';
import {
  apply,
  createGame,
  type ApplyResult,
  type GameConfig,
  type GameState,
} from '../../../../src/battle/engine';

function atk(name: string, cost: EnergyType[], damage: number, text = '', damageMod?: '+' | '×' | '-'): BattleAttack {
  return { name, cost, damage, text, archetype: 'tackle', ...(damageMod ? { damageMod } : {}) };
}

type PokemonInit = Partial<BattleCard> & Pick<BattleCard, 'docId' | 'name' | 'hp' | 'types'>;

function pokemon(init: PokemonInit): BattleCard {
  return { category: 'Pokemon', source: 'tcgdex', stage: 'Basic', prizeValue: 1, ruleBox: null, retreat: 1, ...init };
}

const W = (type: EnergyType) => [{ type, value: '×2' }];
const R = (type: EnergyType) => [{ type, value: '-30' }];

export const C = {
  bulbasaur: pokemon({
    docId: 'sv03.5-001', name: 'Bulbasaur', hp: 70, types: ['Grass'], retreat: 2, weakness: W('Fire'),
    attacks: [atk('Leech Seed', ['Grass', 'Colorless'], 20, 'Heal 20 damage from this Pokémon.')],
  }),
  charmander: pokemon({
    docId: 'sv03.5-004', name: 'Charmander', hp: 70, types: ['Fire'], retreat: 1, weakness: W('Water'),
    attacks: [
      atk('Blazing Destruction', ['Fire'], 0, 'Discard a Stadium in play.'),
      atk('Steady Firebreathing', ['Fire', 'Fire'], 30),
    ],
  }),
  charmeleon: pokemon({
    docId: 'sv03.5-005', name: 'Charmeleon', hp: 100, types: ['Fire'], stage: 'Stage1', evolvesFrom: 'Charmander',
    retreat: 2, weakness: W('Water'),
    attacks: [
      atk('Combustion', ['Fire'], 20),
      atk('Fire Blast', ['Fire', 'Fire', 'Fire'], 90, 'Discard an Energy from this Pokémon.'),
    ],
  }),
  charizardEx: pokemon({
    docId: 'sv03.5-006', name: 'Charizard ex', hp: 330, types: ['Fire'], stage: 'Stage2', evolvesFrom: 'Charmeleon',
    retreat: 2, weakness: W('Water'), ruleBox: 'ex', prizeValue: 2,
    attacks: [
      atk('Brave Wing', ['Fire'], 60, 'If this Pokémon has any damage counters on it, this attack does 100 more damage.', '+'),
      atk('Explosive Vortex', ['Fire', 'Fire', 'Fire', 'Fire'], 330, 'Discard 3 Energy from this Pokémon.'),
    ],
  }),
  pikachu: pokemon({
    docId: 'sv03.5-025', name: 'Pikachu', hp: 60, types: ['Lightning'], retreat: 1, weakness: W('Fighting'),
    attacks: [
      atk('Charge', ['Lightning'], 0, 'Search your deck for a Basic {L} Energy card and attach it to this Pokémon. Then, shuffle your deck.'),
      atk('Pika Punch', ['Lightning', 'Lightning', 'Colorless'], 50),
    ],
  }),
  raichu: pokemon({
    docId: 'sv03.5-026', name: 'Raichu', hp: 120, types: ['Lightning'], stage: 'Stage1', evolvesFrom: 'Pikachu',
    weakness: W('Fighting'),
    attacks: [atk('Thunder', ['Lightning', 'Lightning', 'Colorless'], 180, 'This Pokémon also does 50 damage to itself.')],
  }),
  pidgey: pokemon({
    docId: 'sv03.5-016', name: 'Pidgey', hp: 50, types: ['Colorless'], weakness: W('Lightning'), resistance: R('Fighting'),
    attacks: [
      atk('Call for Family', ['Colorless'], 0, 'Search your deck for up to 2 Basic Pokémon and put them onto your Bench. Then, shuffle your deck.'),
      atk('Tackle', ['Colorless', 'Colorless'], 20),
    ],
  }),
  rattata: pokemon({
    docId: 'sv03.5-019', name: 'Rattata', hp: 40, types: ['Colorless'], weakness: W('Fighting'),
    attacks: [
      atk('Gnaw the Wound', ['Colorless', 'Colorless'], 20,
        "This attack does 10 more damage for each damage counter on your opponent's Active Pokémon.", '+'),
    ],
  }),
  nidoranF: pokemon({
    docId: 'sv03.5-029', name: 'Nidoran♀', hp: 60, types: ['Darkness'], weakness: W('Fighting'),
    attacks: [atk('Poison Horn', ['Darkness', 'Colorless'], 20, "Your opponent's Active Pokémon is now Poisoned.")],
  }),
  vulpix: pokemon({
    docId: 'sv03.5-037', name: 'Vulpix', hp: 70, types: ['Fire'], weakness: W('Water'),
    attacks: [atk('Super Singe', ['Fire', 'Colorless'], 20, "Flip a coin. If heads, your opponent's Active Pokémon is now Burned.")],
  }),
  ninetalesEx: pokemon({
    docId: 'sv03.5-038', name: 'Ninetales ex', hp: 260, types: ['Fire'], stage: 'Stage1', evolvesFrom: 'Vulpix',
    retreat: 2, weakness: W('Water'), ruleBox: 'ex', prizeValue: 2,
    attacks: [atk('Heat Wave', ['Fire'], 30, "Your opponent's Active Pokémon is now Burned.")],
  }),
  paras: pokemon({
    docId: 'sv03.5-046', name: 'Paras', hp: 70, types: ['Grass'], retreat: 2, weakness: W('Fire'),
    attacks: [atk('Spore Ball', ['Grass', 'Colorless'], 20, "Your opponent's Active Pokémon is now Asleep.")],
  }),
  poliwag: pokemon({
    docId: 'sv03.5-060', name: 'Poliwag', hp: 60, types: ['Water'], weakness: W('Lightning'),
    attacks: [atk('Bubble', ['Water'], 10, "Flip a coin. If heads, your opponent's Active Pokémon is now Paralyzed.")],
  }),
  koffing: pokemon({
    docId: 'sv03.5-109', name: 'Koffing', hp: 60, types: ['Darkness'], weakness: W('Fighting'),
    attacks: [atk('Suspicious Gas', ['Colorless', 'Colorless'], 20, "Your opponent's Active Pokémon is now Confused.")],
  }),
  cubone: pokemon({
    docId: 'sv03.5-104', name: 'Cubone', hp: 70, types: ['Fighting'], weakness: W('Grass'),
    attacks: [atk('Hit Twice', ['Fighting'], 10, 'Flip 2 coins. This attack does 10 damage for each heads.', '×')],
    abilities: [{
      kind: 'Ability', name: 'Cheering Bone',
      text: "As long as this Pokémon is on your Bench, attacks used by your Marowak do 30 more damage to your opponent's Active Pokémon (before applying Weakness and Resistance).",
    }],
  }),
  marowak: pokemon({
    docId: 'sv03.5-105', name: 'Marowak', hp: 120, types: ['Fighting'], stage: 'Stage1', evolvesFrom: 'Cubone',
    retreat: 2, weakness: W('Grass'),
    attacks: [atk('Bone Throw', ['Fighting'], 30,
      "This attack also does 30 damage to 1 of your opponent's Benched Pokémon. (Don't apply Weakness and Resistance for Benched Pokémon.)")],
  }),
  weezing: pokemon({
    docId: 'sv03.5-110', name: 'Weezing', hp: 110, types: ['Darkness'], stage: 'Stage1', evolvesFrom: 'Koffing',
    retreat: 2, weakness: W('Fighting'),
    attacks: [atk('Spinning Fumes', ['Colorless', 'Colorless'], 50,
      "This attack also does 10 damage to each of your opponent's Benched Pokémon. (Don't apply Weakness and Resistance for Benched Pokémon.)")],
  }),
  drowzee: pokemon({
    docId: 'sv03.5-096', name: 'Drowzee', hp: 80, types: ['Psychic'], retreat: 2, weakness: W('Darkness'), resistance: R('Fighting'),
    attacks: [atk('Zen Headbutt', ['Psychic', 'Colorless'], 30)],
  }),
  jynxEx: pokemon({
    docId: 'sv03.5-124', name: 'Jynx ex', hp: 200, types: ['Water'], retreat: 2, weakness: W('Metal'), ruleBox: 'ex', prizeValue: 2,
    attacks: [atk('Icy Wind', ['Water', 'Water', 'Water'], 120, "Your opponent's Active Pokémon is now Asleep.")],
  }),
  magikarp: pokemon({
    docId: 'sv03.5-129', name: 'Magikarp', hp: 30, types: ['Water'], weakness: W('Lightning'),
    attacks: [atk('Splashy Splash', ['Water'], 0, 'Flip a coin until you get tails. For each heads, draw a card.')],
  }),
  megaVenusaurEx: pokemon({
    docId: 'me01-003', name: 'Mega Venusaur ex', hp: 380, types: ['Grass'], stage: 'Stage2', evolvesFrom: 'Ivysaur',
    retreat: 4, weakness: W('Fire'), ruleBox: 'Mega ex', prizeValue: 3,
    attacks: [atk('Jungle Dump', ['Grass', 'Grass', 'Grass', 'Grass'], 240, 'Heal 30 damage from this Pokémon.')],
  }),
  arceusV: pokemon({
    docId: 'swsh9-122', name: 'Arceus V', hp: 220, types: ['Colorless'], retreat: 2, weakness: W('Fighting'), ruleBox: 'V', prizeValue: 2,
    attacks: [atk('Power Edge', ['Colorless', 'Colorless', 'Colorless'], 130)],
  }),
  /**
   * Arceus VSTAR: у TCGdex нет способности Starbirth (сверено 21 ноября 2026),
   * поэтому в фикстуре она вписана по образцу печатной карты: силу VSTAR нужно проверить.
   */
  arceusVstar: pokemon({
    docId: 'swsh9-123', name: 'Arceus VSTAR', hp: 280, types: ['Colorless'], stage: 'VSTAR', evolvesFrom: 'Arceus V',
    retreat: 2, weakness: W('Fighting'), ruleBox: 'VSTAR', prizeValue: 2,
    attacks: [atk('Trinity Nova', ['Colorless', 'Colorless', 'Colorless'], 200,
      'Search your deck for up to 3 basic Energy cards and attach them to your Pokémon V in any way you like. Then, shuffle your deck.')],
    abilities: [{
      kind: 'VSTAR Power', name: 'Starbirth',
      text: "During your turn, you may search your deck for up to 2 cards and put them into your hand. Then, shuffle your deck. (You can't use more than 1 VSTAR Power in a game.)",
    }],
  }),
  /** Lycanroc-GX (sma-SV66): у TCGdex нет стадии, только evolvesFrom — движок должен понять, что это не базовый. */
  lycanrocGx: pokemon({
    docId: 'sma-SV66', name: 'Lycanroc-GX', hp: 200, types: ['Fighting'], stage: undefined, evolvesFrom: 'Rockruff',
    retreat: 2, weakness: W('Grass'), ruleBox: 'GX', prizeValue: 2,
    attacks: [
      atk('Claw Slash', ['Fighting', 'Colorless', 'Colorless'], 110),
      atk('Dangerous Rogue-GX', ['Fighting', 'Colorless'], 50,
        "This attack does 50 damage for each of your opponent's Benched Pokémon. (You can't use more than 1 GX attack in a game.)", '×'),
    ],
  }),
  professorsResearch: {
    docId: 'sv01-189', name: "Professor's Research", category: 'Trainer', source: 'tcgdex', trainerType: 'Supporter',
    text: 'Discard your hand and draw 7 cards.',
  } as BattleCard,
  nestBall: {
    docId: 'sv01-181', name: 'Nest Ball', category: 'Trainer', source: 'tcgdex', trainerType: 'Item',
    text: 'Search your deck for a Basic Pokémon and put it onto your Bench. Then, shuffle your deck.',
  } as BattleCard,
  artazon: {
    docId: 'sv02-171', name: 'Artazon', category: 'Trainer', source: 'tcgdex', trainerType: 'Stadium',
    text: "Once during each player's turn, that player may search their deck for a Basic Pokémon that doesn't have a Rule Box and put it onto their Bench. Then, that player shuffles their deck.",
  } as BattleCard,
  braveryCharm: {
    docId: 'sv02-173', name: 'Bravery Charm', category: 'Trainer', source: 'tcgdex', trainerType: 'Tool',
    text: 'The Basic Pokémon this card is attached to gets +50 HP.',
  } as BattleCard,
};

export function energy(type: EnergyType): BattleCard {
  const ids: Record<string, string> = {
    Grass: 'sve-001', Fire: 'sve-002', Water: 'sve-003', Lightning: 'sve-004', Psychic: 'sve-005',
    Fighting: 'sve-006', Darkness: 'sve-007',
  };
  return { docId: ids[type] ?? `energy-${type}`, name: `${type} Energy`, category: 'Energy', source: 'tcgdex', energyKind: 'Basic', provides: [type] };
}

export function repeat(card: BattleCard, n: number): BattleCard[] {
  return Array.from({ length: n }, () => card);
}

/** Колода «огонь»: Charmander-линия, Vulpix, энергия. 60 карт. */
export function fireDeck(): BattleCard[] {
  return [
    ...repeat(C.charmander, 4), ...repeat(C.charmeleon, 3), ...repeat(C.charizardEx, 2),
    ...repeat(C.vulpix, 4), ...repeat(C.ninetalesEx, 2),
    ...repeat(C.professorsResearch, 4), ...repeat(C.nestBall, 4), ...repeat(C.artazon, 2), ...repeat(C.braveryCharm, 2),
    ...repeat(energy('Fire'), 33),
  ];
}

/** Колода «молния»: Pikachu, Raichu, Poliwag, энергия. 60 карт. */
export function lightningDeck(): BattleCard[] {
  return [
    ...repeat(C.pikachu, 4), ...repeat(C.raichu, 3), ...repeat(C.poliwag, 4), ...repeat(C.pidgey, 4),
    ...repeat(C.professorsResearch, 4), ...repeat(C.nestBall, 4),
    ...repeat(energy('Lightning'), 30), ...repeat(energy('Water'), 7),
  ];
}

export function config(p1 = fireDeck(), p2 = lightningDeck(), seed = 'test'): GameConfig {
  return { decks: { p1, p2 }, seeds: { p1: `${seed}-p1`, p2: `${seed}-p2`, coin: `${seed}-coin` } };
}

/** Применить и упасть с причиной, если отказ. */
export function must(state: GameState, by: PlayerId, action: Parameters<typeof apply>[2]): Extract<ApplyResult, { ok: true }> {
  const r = apply(state, by, action);
  if (!r.ok) throw new Error(`${by} ${JSON.stringify(action)}: ${r.error}`);
  return r;
}

export function nameOf(s: GameState, id: InstanceId): string {
  return s.cards[id]!.card.name;
}

export function findInHand(s: GameState, player: PlayerId, pred: (c: BattleCard) => boolean): InstanceId | undefined {
  return s.players[player].hand.find((id) => pred(s.cards[id]!.card));
}

export { createGame };
