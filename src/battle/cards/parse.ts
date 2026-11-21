import type { BattleAbility, BattleCard, EnergyType } from '../contract';

/**
 * Разбор полей карты для боя: урон, стоимость, тип энергии, стадия, правило карты и призы.
 * Данные приходят в трёх видах: карточка TCGdex (и каталоги КНР и Кореи в той же форме),
 * JSON Limitless (буквы энергий, «stage2») и японский каталог TCGdex (типы по-английски,
 * имена по-японски). Здесь нет ни сети, ни React.
 */

export const ENERGY_TYPES: readonly EnergyType[] = [
  'Grass', 'Fire', 'Water', 'Lightning', 'Psychic', 'Fighting', 'Darkness', 'Metal', 'Dragon', 'Fairy', 'Colorless',
];

const TYPE_WORDS: Record<string, EnergyType> = {
  grass: 'Grass',
  fire: 'Fire',
  water: 'Water',
  lightning: 'Lightning',
  electric: 'Lightning',
  psychic: 'Psychic',
  fighting: 'Fighting',
  darkness: 'Darkness',
  dark: 'Darkness',
  metal: 'Metal',
  steel: 'Metal',
  dragon: 'Dragon',
  fairy: 'Fairy',
  colorless: 'Colorless',
  // Японские знаки типов: так пишет японский текст Limitless и базовая энергия («基本炎エネルギー»)
  草: 'Grass',
  炎: 'Fire',
  水: 'Water',
  雷: 'Lightning',
  超: 'Psychic',
  闘: 'Fighting',
  悪: 'Darkness',
  鋼: 'Metal',
  竜: 'Dragon',
  妖: 'Fairy',
  無色: 'Colorless',
};

/** Буквы энергий: стоимость у Limitless («dd»), обозначения в тексте («{R}», «[D]»). */
export const ENERGY_LETTERS: Record<string, EnergyType> = {
  G: 'Grass',
  R: 'Fire',
  W: 'Water',
  L: 'Lightning',
  P: 'Psychic',
  F: 'Fighting',
  D: 'Darkness',
  M: 'Metal',
  N: 'Dragon',
  Y: 'Fairy',
  C: 'Colorless',
};

/** Тип энергии из слова («Fire», «electric», «炎») или буквы («R»); null — не тип. */
export function energyType(value: unknown): EnergyType | null {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (raw.length === 1 && ENERGY_LETTERS[raw.toUpperCase()]) return ENERGY_LETTERS[raw.toUpperCase()]!;
  return TYPE_WORDS[raw.toLowerCase()] ?? null;
}

export function energyTypes(values: unknown): EnergyType[] {
  return Array.isArray(values) ? values.map(energyType).filter((type): type is EnergyType => type !== null) : [];
}

/** Стоимость атаки у Limitless: «dd» — две Тьмы, «rcc» — Огонь и две бесцветные. */
export function costFromLetters(value: unknown): EnergyType[] {
  if (typeof value !== 'string') return [];
  return [...value.trim()].map((letter) => ENERGY_LETTERS[letter.toUpperCase()]).filter((type): type is EnergyType => Boolean(type));
}

/**
 * Урон атаки: «180+» — база и «+», «30×» и «30x» — «×», «20-» и «20−» — «-», число как есть.
 * Пусто, «none», «?» и прочее — 0 без модификатора.
 */
export function parseDamage(value: unknown): { damage: number; damageMod?: '+' | '×' | '-' } {
  if (typeof value === 'number') return { damage: Number.isFinite(value) && value > 0 ? Math.round(value) : 0 };
  if (typeof value !== 'string') return { damage: 0 };
  const match = value.normalize('NFKC').trim().match(/^(\d+)\s*([+×xX*\-−])?$/);
  if (!match) return { damage: 0 };
  const damage = Number(match[1]);
  const sign = match[2];
  if (!sign) return { damage };
  if (sign === '+') return { damage, damageMod: '+' };
  if (sign === '-' || sign === '−') return { damage, damageMod: '-' };
  return { damage, damageMod: '×' };
}

/** Число из числа или строки («330», 330); null — нет. */
export function numberOf(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) return Number(value.trim());
  return null;
}

type Stage = NonNullable<BattleCard['stage']>;

const STAGES: Record<string, Stage> = {
  basic: 'Basic',
  baby: 'Basic',
  stage1: 'Stage1',
  stage2: 'Stage2',
  vmax: 'VMAX',
  vstar: 'VSTAR',
  mega: 'MEGA',
  megaex: 'MEGA',
  break: 'BREAK',
  levelup: 'LevelUp',
  lvx: 'LevelUp',
  restored: 'Restored',
};

/**
 * Стадия: «Stage1» и «stage1», «LEVEL-UP» и «LV.X», «Baby» — базовый. V-UNION и LEGEND
 * в контракте нет, у них стадии не будет (это редкие карты из нескольких частей).
 */
export function parseStage(value: unknown): Stage | undefined {
  if (typeof value !== 'string') return undefined;
  return STAGES[value.replace(/[\s_.-]+/g, '').toLowerCase()];
}

const TRAINER_TYPES: Record<string, NonNullable<BattleCard['trainerType']>> = {
  item: 'Item',
  supporter: 'Supporter',
  stadium: 'Stadium',
  tool: 'Tool',
  pokemontool: 'Tool',
  technicalmachine: 'Technical Machine',
};

/** Вид тренера: «Item», «supporter», «Pokémon Tool»; «Rocket's Secret Machine» и прочее — нет. */
export function parseTrainerType(value: unknown): BattleCard['trainerType'] {
  if (typeof value !== 'string') return undefined;
  const key = plain(value).replace(/[\s_'-]+/g, '');
  return TRAINER_TYPES[key];
}

/** Нижний регистр без диакритики: «Pokémon» → «pokemon». */
function plain(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Вид способности: «Ability», «Poke-POWER», «Pokémon Power», «Poke-BODY», «VSTAR Power». */
export function abilityKind(value: unknown): BattleAbility['kind'] {
  const key = typeof value === 'string' ? plain(value) : '';
  if (!key || key === 'ability') return 'Ability';
  if (key.includes('vstar')) return 'VSTAR Power';
  if (key.includes('body')) return 'Poké-Body';
  if (key.includes('power')) return 'Poké-Power';
  if (key.includes('ability')) return 'Ability';
  return 'Other';
}

export type RuleBox = NonNullable<BattleCard['ruleBox']>;

/**
 * Правило карты и сколько призов за её нокаут, по имени (английскому или напечатанному):
 * - «Mega Venusaur ex», «メガゲンガーex», «超级…ex» — Mega ex, 3 приза (эпоха Mega Evolution);
 * - «Charizard ex», «リザードンex» и старые «Charizard-EX», «M Charizard-EX» — ex, 2 приза
 *   («Charizard-EX» и «M Charizard-EX» — EX, см. ниже);
 * - VMAX — 3, VSTAR — 2, V — 2, V-UNION — 3; старые EX (XY, BW) — EX и 2; Prism Star — 1;
 * - GX — 2, TAG TEAM («Pikachu & Zekrom-GX») — TAG TEAM и 3;
 * - Radiant («Radiant Charizard», «かがやくリザードン», «光辉喷火龙») — 1;
 * - остальные — без правила, 1 приз.
 */
export function ruleBoxOf(name: string, stage?: string | null): { ruleBox: RuleBox | null; prizeValue: 1 | 2 | 3 } {
  const key = name.normalize('NFKC').trim();
  const stageKey = (stage ?? '').replace(/[\s_-]+/g, '').toLowerCase();
  if (/^(?:radiant\s|かがやく|光辉|光輝)/i.test(key)) return { ruleBox: 'Radiant', prizeValue: 1 };
  if (/[◇◆]$|prism star$/i.test(key)) return { ruleBox: 'Prism Star', prizeValue: 1 };
  if (/V[\s-]?UNION$/i.test(key) || stageKey === 'vunion') return { ruleBox: 'V-UNION', prizeValue: 3 };
  if (/(?:^|[^A-Za-z])VMAX$/i.test(key)) return { ruleBox: 'VMAX', prizeValue: 3 };
  if (/(?:^|[^A-Za-z])VSTAR$/i.test(key)) return { ruleBox: 'VSTAR', prizeValue: 2 };
  if (/(?:^|[^A-Za-z])GX$/i.test(key)) return /&/.test(key) ? { ruleBox: 'TAG TEAM', prizeValue: 3 } : { ruleBox: 'GX', prizeValue: 2 };
  // Современный «ex» пишется строчными; «-EX» и «EX» — эпохи XY и Black & White
  if (/(?:^|[^A-Za-z])ex$/.test(key)) {
    const mega = /^(?:mega\s|メガ|超级|超級)/i.test(key);
    return mega ? { ruleBox: 'Mega ex', prizeValue: 3 } : { ruleBox: 'ex', prizeValue: 2 };
  }
  if (/(?:^|[^A-Za-z])EX$/.test(key)) return { ruleBox: 'EX', prizeValue: 2 };
  if (/(?:^|[^A-Za-z])V$/.test(key)) return { ruleBox: 'V', prizeValue: 2 };
  return { ruleBox: null, prizeValue: 1 };
}

/** Тип базовой энергии по имени: «Fire Energy», «Basic {R} Energy», «基本炎エネルギー»; null — не базовая. */
export function basicEnergyType(name: string): EnergyType | null {
  const key = name.normalize('NFKC').trim();
  const english = key.match(/^(?:basic\s+)?([a-z]+|\{[a-z]\})\s+energy$/i);
  if (english) return energyType(english[1]!.replace(/[{}]/g, ''));
  const japanese = key.match(/^基本(.{1,2})エネルギー$/);
  if (japanese) return energyType(japanese[1]);
  const chinese = key.match(/^基本(.)能量$/);
  if (chinese) return CN_TYPE_SIGNS[chinese[1]!] ?? null;
  return null;
}

/** Знаки типов в именах китайской базовой энергии КНР («基本火能量»). */
const CN_TYPE_SIGNS: Record<string, EnergyType> = {
  草: 'Grass',
  火: 'Fire',
  水: 'Water',
  雷: 'Lightning',
  超: 'Psychic',
  斗: 'Fighting',
  恶: 'Darkness',
  钢: 'Metal',
  妖: 'Fairy',
};

/**
 * Слабость и сопротивление: у TCGdex «x2», «×2», «-30»; у Limitless значения нет, только тип.
 * Тогда берётся значение современных карт: слабость ×2, сопротивление −30.
 */
export function modifierValue(value: unknown, kind: 'weakness' | 'resistance'): string {
  const raw = typeof value === 'string' ? value.normalize('NFKC').trim().replace(/^x/i, '×').replace(/−/g, '-') : '';
  if (raw) return raw;
  return kind === 'weakness' ? '×2' : '-30';
}

/** Категория из «Pokemon», «Pokémon», «pokemon», «Trainer», «Energy»; null — неизвестна. */
export function categoryOf(value: unknown): BattleCard['category'] | null {
  const key = typeof value === 'string' ? value.toLowerCase() : '';
  if (key.startsWith('pok')) return 'Pokemon';
  if (key.startsWith('trainer')) return 'Trainer';
  if (key.startsWith('energy')) return 'Energy';
  return null;
}

/**
 * Тип энергии атаки для цвета анимации: первый цветной знак стоимости, иначе тип покемона,
 * иначе бесцветная.
 */
export function attackEnergy(cost: readonly EnergyType[], pokemonTypes?: readonly EnergyType[]): EnergyType {
  return cost.find((type) => type !== 'Colorless') ?? pokemonTypes?.[0] ?? 'Colorless';
}
