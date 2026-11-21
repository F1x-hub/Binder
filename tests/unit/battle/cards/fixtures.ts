/**
 * Настоящие ответы баз (21 ноября 2026), без цен и лишних полей: TCGdex en и ja, Limitless.
 */

export const CHARIZARD_EX_EN = {
  category: 'Pokemon',
  id: 'sv03-125',
  image: 'https://assets.tcgdex.net/en/sv/sv03/125',
  localId: '125',
  name: 'Charizard ex',
  rarity: 'Double rare',
  set: { cardCount: { official: 197, total: 230 }, id: 'sv03', name: 'Obsidian Flames' },
  hp: 330,
  types: ['Darkness'],
  evolveFrom: 'Charmeleon',
  stage: 'Stage2',
  suffix: 'ex',
  abilities: [
    {
      type: 'Ability',
      name: 'Infernal Reign',
      effect:
        'When you play this Pokémon from your hand to evolve 1 of your Pokémon during your turn, you may search your deck for up to 3 Basic {R} Energy cards and attach them to your Pokémon in any way you like. Then, shuffle your deck.',
    },
  ],
  attacks: [
    {
      cost: ['Fire', 'Fire'],
      name: 'Burning Darkness',
      effect: 'This attack does 30 more damage for each Prize card your opponent has taken.',
      damage: '180+',
    },
  ],
  weaknesses: [{ type: 'Grass', value: '×2' }],
  retreat: 2,
  regulationMark: 'G',
};

export const SECRET_BOX_EN = {
  category: 'Trainer',
  id: 'sv06-163',
  image: 'https://assets.tcgdex.net/en/sv/sv06/163',
  localId: '163',
  name: 'Secret Box',
  rarity: 'ACE SPEC Rare',
  set: { cardCount: { official: 167, total: 226 }, id: 'sv06', name: 'Twilight Masquerade' },
  effect:
    'You can use this card only if you discard 3 other cards from your hand.\n\nSearch your deck for an Item card, a Pokémon Tool card, a Supporter card, and a Stadium card, reveal them, and put them into your hand. Then, shuffle your deck.',
  trainerType: 'Item',
  regulationMark: 'H',
};

export const RADIANT_BLASTOISE_EN = {
  category: 'Pokemon',
  id: 'swsh10.5-018',
  image: 'https://assets.tcgdex.net/en/swsh/swsh10.5/018',
  localId: '018',
  name: 'Radiant Blastoise',
  rarity: 'Radiant Rare',
  set: { cardCount: { official: 78, total: 88 }, id: 'swsh10.5', name: 'Pokémon GO' },
  hp: 150,
  types: ['Water'],
  stage: 'Basic',
  abilities: [
    {
      type: 'Ability',
      name: 'Pump Shot',
      effect:
        "You must discard a Water Energy card from your hand in order to use this Ability. Once during your turn, you may put 2 damage counters on 1 of your opponent's Benched Pokémon.",
    },
  ],
  attacks: [
    {
      cost: ['Water', 'Water', 'Colorless'],
      name: 'Torrential Cannon',
      effect: "During your next turn, this Pokémon can't use Torrential Cannon.",
      damage: 170,
    },
  ],
  weaknesses: [{ type: 'Lightning', value: '×2' }],
  retreat: 2,
  regulationMark: 'F',
};

export const HELIOLISK_EN = {
  category: 'Pokemon',
  id: 'sm12-180',
  image: 'https://assets.tcgdex.net/en/sm/sm12/180',
  localId: '180',
  name: 'Heliolisk',
  rarity: 'Rare',
  set: { cardCount: { official: 236, total: 271 }, id: 'sm12', name: 'Cosmic Eclipse' },
  hp: 100,
  types: ['Colorless'],
  evolveFrom: 'Helioptile',
  stage: 'Stage1',
  attacks: [
    {
      cost: ['Colorless'],
      name: 'Parabolic Counter',
      effect: 'If your opponent has any Lightning Pokémon in play, this attack does 90 more damage.',
      damage: '30+',
    },
    { cost: ['Colorless', 'Colorless', 'Colorless'], name: 'Zap Kick', damage: 80 },
  ],
  weaknesses: [{ type: 'Fighting', value: '×2' }],
  retreat: 1,
};

/** Японский каталог TCGdex: типы по-английски, имена и тексты по-японски. */
export const CHARIZARD_EX_JA = {
  category: 'Pokemon',
  id: 'SV2a-006',
  image: 'https://assets.tcgdex.net/ja/SV/SV2a/006',
  localId: '006',
  name: 'リザードンex',
  rarity: 'Double rare',
  set: { cardCount: { official: 165, total: 210 }, id: 'SV2a', name: 'ポケモンカード151' },
  hp: 330,
  types: ['Fire'],
  evolveFrom: 'リザード',
  stage: 'Stage2',
  suffix: 'EX',
  attacks: [
    { cost: ['Fire'], name: 'ブレイブウイング', effect: 'このポケモンにダメカンがのっているなら、100ダメージ追加。', damage: '60+' },
    { cost: ['Fire', 'Fire', 'Fire', 'Fire'], name: 'ばくえんのうず', effect: 'このポケモンについているエネルギーを3個選び、トラッシュする。', damage: 330 },
  ],
  weaknesses: [{ type: 'Water', value: 'x2' }],
  resistances: [],
  retreat: 2,
  regulationMark: 'G',
};

const LIMITLESS_EMPTY = {
  a1_name: null, a1_effect: null, a1_cost: null, a1_dmg: null,
  a2_name: null, a2_effect: null, a2_cost: null, a2_dmg: null,
  a3_name: null, a3_effect: null, a3_cost: null, a3_dmg: null,
  a4_name: null, a4_effect: null, a4_cost: null, a4_dmg: null,
  ability_name: null, ability_effect: null, trait_name: null, trait_effect: null, effect: null,
};

/** Limitless, SV2a 6, ?translate. */
export const CHARIZARD_EX_LIMITLESS_EN = {
  ...LIMITLESS_EMPTY,
  region: 'tpc', set: 'SV2a', number: '6', regulation: 'g', rarity: 'rr',
  card_type: 'pokemon', type: 'fire', hp: 330, stage: 'stage2',
  a1_cost: 'r', a1_dmg: '60+', a2_cost: 'rrrr', a2_dmg: '330',
  weakness: 'water', resistance: 'none', retreat: 2, language: 'en', translation: 1,
  name: 'Charizard ex',
  a1_name: 'Brave Wing', a1_effect: 'If this Pokémon has any damage counters on it, this attack does 100 more damage.',
  a2_name: 'Explosive Whirlpool', a2_effect: 'Discard 3 Energy from this Pokémon.',
};

/** Limitless, MBG 3: японская карта стартового набора, которой нет в TCGdex. */
export const MEGA_GENGAR_LIMITLESS_JP = {
  ...LIMITLESS_EMPTY,
  region: 'tpc', set: 'MBG', number: '3', regulation: 'i', rarity: null,
  card_type: 'pokemon', type: 'darkness', hp: 350, stage: 'stage2',
  a1_cost: 'dd', a1_dmg: '230', weakness: 'fighting', resistance: 'none', retreat: 2, language: 'jp', translation: 0,
  name: 'メガゲンガーex',
  ability_name: 'かげかくし',
  ability_effect: 'このポケモンがいるかぎり、自分の[D]ポケモンが、相手の「ポケモンex」からワザのダメージを受けてきぜつしたとき、とられるサイドは1枚少なくなる。この特性の効果は重ならない。',
  a1_name: 'ヴォイドゲイル',
  a1_effect: 'このポケモンについているエネルギーを1個選び、ベンチポケモンにつけ替える。',
};

export const MEGA_GENGAR_LIMITLESS_EN = {
  ...MEGA_GENGAR_LIMITLESS_JP,
  language: 'en', translation: 1,
  name: 'Mega Gengar ex',
  ability_name: 'Shadow Hiding',
  ability_effect:
    "Whenever any of your [D] Pokémon is Knocked Out by damage from an attack from your opponent's Pokémon ex, that player takes 1 fewer Prize card. This effect does not stack.",
  a1_name: 'Void Gale',
  a1_effect: 'Move an Energy from this Pokémon to 1 of your Benched Pokémon.',
};

/** Карточка китайского каталога КНР (CSV1C 008) в форме TCGdex, как её отдаёт cnCatalog.card. */
export const DECIDUEYE_EX_CN_DETAILS = {
  id: 11835,
  evolveText: '2阶进化',
  cardName: '狙射树枭ex',
  regulationMarkText: 'G',
  collectionNumber: '008/127',
  rarityText: 'RR',
  hp: 320,
  attribute: '1',
  cardType: '1',
  cardFeatureItemList: [
    {
      featureName: '无拘无束',
      featureDesc: '在自己的回合可以使用1次。将处于备战区的这只宝可梦，与战斗宝可梦互换。或者，将处于战斗场上的这只宝可梦，与备战宝可梦互换。',
    },
  ],
  abilityItemList: [
    { abilityName: '狩猎之矢', abilityText: '给对手的1只备战宝可梦，也造成30伤害。[备战宝可梦不计算弱点、抗性。]', abilityCost: '1,11', abilityDamage: '130' },
  ],
  ruleText: '当宝可梦ex【昏厥】时，对手将拿取2张奖赏卡。',
  weaknessType: '2',
  weaknessFormula: '×2',
  retreatCost: 2,
  pokemonType: '11',
};
