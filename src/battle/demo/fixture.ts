/**
 * Подменённые данные демо-партии: две колоды из настоящих карт TCGdex (данные сверены
 * с api.tcgdex.net 21 ноября 2026) и одна японская карта вне TCGdex со сканом Limitless —
 * на ней видно, как сцена берёт картинку без CORS (а без `host_permissions`, например
 * на стенде, показывает табличку с именем).
 *
 * Архетипы анимаций проставлены вручную: таблицу «атака → анимация» делает сессия боевых карт.
 */
import type { BattleCard } from '../contract';

const tcgdex = (set: string, n: string) => {
  const series = 'sv';
  const base = `https://assets.tcgdex.net/en/${series}/${set}/${n}`;
  return { high: `${base}/high.webp`, low: `${base}/low.webp` };
};

export const DEMO_CARDS: BattleCard[] = [
  // ── Колода игрока: огонь ──
  {
    docId: 'sv03.5-004',
    name: 'Charmander',
    category: 'Pokemon',
    source: 'tcgdex',
    image: tcgdex('sv03.5', '004'),
    hp: 70,
    types: ['Fire'],
    stage: 'Basic',
    prizeValue: 1,
    ruleBox: null,
    attacks: [
      { name: 'Blazing Destruction', cost: ['Fire'], damage: 0, text: 'Discard a Stadium in play.', archetype: 'fire' },
      { name: 'Steady Firebreathing', cost: ['Fire', 'Fire'], damage: 30, text: '', archetype: 'fire' },
    ],
    weakness: [{ type: 'Water', value: '×2' }],
    retreat: 1,
  },
  {
    docId: 'sv01-039',
    name: 'Charcadet',
    category: 'Pokemon',
    source: 'tcgdex',
    image: tcgdex('sv01', '039'),
    hp: 60,
    types: ['Fire'],
    stage: 'Basic',
    prizeValue: 1,
    ruleBox: null,
    attacks: [{ name: 'Ember', cost: ['Fire'], damage: 30, text: 'Discard an Energy from this Pokémon.', archetype: 'fire' }],
    weakness: [{ type: 'Water', value: '×2' }],
    retreat: 1,
  },
  {
    docId: 'sv01-036',
    name: 'Fuecoco',
    category: 'Pokemon',
    source: 'tcgdex',
    image: tcgdex('sv01', '036'),
    hp: 80,
    types: ['Fire'],
    stage: 'Basic',
    prizeValue: 1,
    ruleBox: null,
    attacks: [
      { name: 'Gnaw', cost: ['Colorless'], damage: 10, text: '', archetype: 'bite' },
      { name: 'Combustion', cost: ['Fire', 'Fire', 'Colorless'], damage: 50, text: '', archetype: 'fire' },
    ],
    weakness: [{ type: 'Water', value: '×2' }],
    retreat: 2,
  },
  {
    docId: 'sv01-032',
    name: 'Arcanine ex',
    category: 'Pokemon',
    source: 'tcgdex',
    image: tcgdex('sv01', '032'),
    hp: 280,
    types: ['Fire'],
    stage: 'Stage1',
    evolvesFrom: 'Growlithe',
    prizeValue: 2,
    ruleBox: 'ex',
    attacks: [
      { name: 'Raging Claws', cost: ['Fire', 'Fire'], damage: 30, damageMod: '+', text: '', archetype: 'slash' },
      { name: 'Bright Flame', cost: ['Fire', 'Fire', 'Fire'], damage: 250, text: '', archetype: 'fire' },
    ],
    weakness: [{ type: 'Water', value: '×2' }],
    retreat: 3,
  },
  {
    docId: 'sv03.5-005',
    name: 'Charmeleon',
    category: 'Pokemon',
    source: 'tcgdex',
    image: tcgdex('sv03.5', '005'),
    hp: 100,
    types: ['Fire'],
    stage: 'Stage1',
    evolvesFrom: 'Charmander',
    prizeValue: 1,
    ruleBox: null,
    attacks: [
      { name: 'Combustion', cost: ['Fire'], damage: 20, text: '', archetype: 'fire' },
      { name: 'Fire Blast', cost: ['Fire', 'Fire', 'Fire'], damage: 90, text: '', archetype: 'fire' },
    ],
    weakness: [{ type: 'Water', value: '×2' }],
    retreat: 2,
  },
  {
    docId: 'sv03-230',
    name: 'Basic Fire Energy',
    category: 'Energy',
    source: 'tcgdex',
    image: tcgdex('sv03', '230'),
    energyKind: 'Basic',
    provides: ['Fire'],
  },
  {
    docId: 'sv01-181',
    name: 'Nest Ball',
    category: 'Trainer',
    source: 'tcgdex',
    image: tcgdex('sv01', '181'),
    trainerType: 'Item',
    text: 'Search your deck for a Basic Pokémon and put it onto your Bench. Then, shuffle your deck.',
  },
  {
    docId: 'sv01-190',
    name: "Professor's Research",
    category: 'Trainer',
    source: 'tcgdex',
    image: tcgdex('sv01', '190'),
    trainerType: 'Supporter',
    text: 'Discard your hand and draw 7 cards.',
  },
  {
    docId: 'sv01-178',
    name: 'Mesagoza',
    category: 'Trainer',
    source: 'tcgdex',
    image: tcgdex('sv01', '178'),
    trainerType: 'Stadium',
    text: "Once during each player's turn, that player may flip a coin. If heads, that player searches their deck for a Pokémon, reveals it, and puts it into their hand. Then, that player shuffles their deck.",
  },

  // ── Колода соперника: трава ──
  {
    docId: 'sv01-001',
    name: 'Pineco',
    category: 'Pokemon',
    source: 'tcgdex',
    image: tcgdex('sv01', '001'),
    hp: 60,
    types: ['Grass'],
    stage: 'Basic',
    prizeValue: 1,
    ruleBox: null,
    attacks: [
      {
        name: 'Guard Press',
        cost: ['Colorless', 'Colorless'],
        damage: 10,
        text: "During your opponent's next turn, this Pokémon takes 30 less damage from attacks (after applying Weakness and Resistance).",
        archetype: 'tackle',
      },
    ],
    weakness: [{ type: 'Fire', value: '×2' }],
    retreat: 2,
  },
  {
    docId: 'sv01-008',
    name: 'Scatterbug',
    category: 'Pokemon',
    source: 'tcgdex',
    image: tcgdex('sv01', '008'),
    hp: 30,
    types: ['Grass'],
    stage: 'Basic',
    prizeValue: 1,
    ruleBox: null,
    attacks: [{ name: 'Tackle', cost: ['Grass', 'Colorless'], damage: 20, text: '', archetype: 'tackle' }],
    weakness: [{ type: 'Fire', value: '×2' }],
    retreat: 1,
  },
  {
    docId: 'sv01-013',
    name: 'Sprigatito',
    category: 'Pokemon',
    source: 'tcgdex',
    image: tcgdex('sv01', '013'),
    hp: 70,
    types: ['Grass'],
    stage: 'Basic',
    prizeValue: 1,
    ruleBox: null,
    attacks: [
      { name: 'Scratch', cost: ['Colorless'], damage: 10, text: '', archetype: 'slash' },
      { name: 'Leafage', cost: ['Grass', 'Colorless'], damage: 20, text: '', archetype: 'grass' },
    ],
    weakness: [{ type: 'Fire', value: '×2' }],
    retreat: 1,
  },
  {
    docId: 'sv02-278',
    name: 'Basic Grass Energy',
    category: 'Energy',
    source: 'tcgdex',
    image: tcgdex('sv02', '278'),
    energyKind: 'Basic',
    provides: ['Grass'],
  },
  {
    // Японская карта стартового набора, которой нет в TCGdex: скан с CDN Limitless без CORS.
    // Данных для боя нет (source: 'none') — такая карта играется руками.
    docId: 'x-ja-MBG-3',
    name: 'Mega Gengar ex',
    printedName: 'メガゲンガーex',
    category: 'Pokemon',
    source: 'none',
    image: {
      high: 'https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MBG/MBG_3_R_JP_LG.png',
      low: 'https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/MBG/MBG_3_R_JP_SM.png',
    },
  },
];

export const DEMO_BOOK: ReadonlyMap<string, BattleCard> = new Map(DEMO_CARDS.map((c) => [c.docId, c]));

/** Имена игроков демо. Соперник — заглушка, а не участник клуба. */
export const DEMO_PLAYERS = {
  me: { id: 'p1' as const, name: 'Ты' },
  opponent: { id: 'p2' as const, name: 'Ника', initial: 'Н' },
};
