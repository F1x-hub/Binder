import { infoFromLimitless, infoFromTcgdex, isAceSpecName, isBasicEnergyName } from '@/lib/deck-rules';
import type { BattleAbility, BattleAttack, BattleCard, BattleDataSource, CardCategory, EnergyType } from '../contract';
import { archetypeFor } from './anims';
import { effectKey } from './effect-key';
import {
  abilityKind,
  basicEnergyType,
  categoryOf,
  costFromLetters,
  energyType,
  energyTypes,
  modifierValue,
  numberOf,
  parseDamage,
  parseStage,
  parseTrainerType,
  ruleBoxOf,
} from './parse';

/**
 * Боевая карта из уже загруженных данных, без сети: карточка каталога в форме TCGdex
 * (английский, японский, тайваньский каталоги TCGdex, каталоги КНР и Кореи) с английским
 * переводом Limitless или без него, либо JSON Limitless (японские карты вне TCGdex).
 */

export type Raw = Record<string, unknown>;

export type BuildContext = {
  docId: string;
  source: BattleDataSource;
  /** Английское имя карты, если оно известно не из самих данных (перевод, PikaQian, скан) */
  englishName?: string | null;
  /** Как напечатано, если это не английское имя (корейское имя у карты из японского каталога) */
  printedName?: string | null;
  image?: BattleCard['image'];
  /** Язык текстов, если перевода нет ('ja', 'zh-cn'…); у английского каталога не задаётся */
  textLang?: string;
};

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter((item): item is Raw => Boolean(item) && typeof item === 'object') : []);

/** Атаки и способности английского перевода Limitless: поля a1_name…a4_effect, ability_*, trait_*. */
function limitlessAttacks(raw: Raw): Array<{ name: string; cost: unknown; damage: unknown; effect: string }> {
  const attacks = [];
  for (let index = 1; index <= 4; index++) {
    const name = text(raw[`a${index}_name`]);
    if (name) attacks.push({ name, cost: raw[`a${index}_cost`], damage: raw[`a${index}_dmg`], effect: text(raw[`a${index}_effect`]) });
  }
  return attacks;
}

function limitlessAbilities(raw: Raw): Array<{ kind: BattleAbility['kind']; name: string; effect: string }> {
  const abilities: Array<{ kind: BattleAbility['kind']; name: string; effect: string }> = [];
  const ability = text(raw.ability_name);
  if (ability) abilities.push({ kind: 'Ability', name: ability, effect: text(raw.ability_effect) });
  const trait = text(raw.trait_name);
  if (trait) abilities.push({ kind: 'Other', name: trait, effect: text(raw.trait_effect) });
  return abilities;
}

function attackOf(
  printed: { name: string; effect: string },
  english: { name: string; effect: string } | null,
  cost: EnergyType[],
  damageValue: unknown,
  cardName: string,
): BattleAttack {
  const name = english?.name || printed.name;
  const attackText = english ? english.effect : printed.effect;
  const { damage, damageMod } = parseDamage(damageValue);
  const printedName = english && english.name !== printed.name ? printed.name : undefined;
  const key = effectKey(attackText, cardName);
  return {
    name,
    ...(printedName ? { printedName } : {}),
    cost,
    damage,
    ...(damageMod ? { damageMod } : {}),
    text: attackText,
    ...(key ? { effectKey: key } : {}),
    archetype: archetypeFor({ name, ...(printedName ? { printedName } : {}) }),
  };
}

function abilityOf(kind: BattleAbility['kind'], name: string, abilityText: string, cardName: string): BattleAbility {
  const key = effectKey(abilityText, cardName);
  return { kind, name, text: abilityText, ...(key ? { effectKey: key } : {}) };
}

/**
 * Категория, если данных о ней нет: базовая энергия и ACE SPEC узнаются по имени однозначно,
 * про остальное карта не знает ничего — null (контракт v2: карта играется только руками).
 */
export function guessCategory(name: string): CardCategory | null {
  if (isBasicEnergyName(name) || basicEnergyType(name)) return 'Energy';
  if (isAceSpecName(name)) return 'Trainer';
  return null;
}

/** Карта без боевых данных: играется только руками. */
export function emptyCard(context: BuildContext & { name: string; category?: CardCategory | null }): BattleCard {
  const { docId, name, printedName, image } = context;
  return {
    docId,
    name,
    ...(printedName && printedName !== name ? { printedName } : {}),
    category: context.category !== undefined && context.category !== null ? context.category : guessCategory(name),
    source: 'none',
    ...(image ? { image } : {}),
  };
}

/** Общая часть: имя, правило карты и стадия по английскому имени, если оно есть, иначе по напечатанному. */
function ruleOf(names: string[], stage: unknown) {
  for (const name of names) {
    const rule = ruleBoxOf(name, typeof stage === 'string' ? stage : null);
    if (rule.ruleBox) return rule;
  }
  return { ruleBox: null, prizeValue: 1 as const };
}

/**
 * Карточка каталога в форме TCGdex. translation — английский перевод Limitless той же карты
 * (у японских, корейских и тайваньских карт): из него берутся имена и тексты, а стоимость,
 * урон, здоровье и слабость — из каталога. Перевод накладывается, только если в нём столько же
 * атак: иначе это не та карта или другая печать, и тексты остаются как напечатаны.
 */
export function fromCatalogCard(raw: Raw, context: BuildContext, translation?: Raw | null): BattleCard {
  const printed = text(raw.name);
  const englishName = context.englishName || text(translation?.name) || null;
  const name = englishName || printed || context.docId;
  const printedName = context.printedName || (printed && printed !== name ? printed : '');
  const category = categoryOf(raw.category);
  // Тексты по-английски, если есть перевод или это английский каталог; иначе — язык каталога
  const textLang = translation ? undefined : context.textLang;
  const base = {
    docId: context.docId,
    name,
    ...(printedName && printedName !== name ? { printedName } : {}),
    source: context.source,
    ...(textLang && textLang !== 'en' ? { textLang } : {}),
    ...(context.image ? { image: context.image } : {}),
  };
  if (!category) return emptyCard({ ...context, name, printedName, category: null });
  const deckInfo = infoFromTcgdex(name, raw);

  if (category === 'Pokemon') {
    const rawAttacks = list(raw.attacks).filter((attack) => text(attack.name));
    const english = translation ? limitlessAttacks(translation) : [];
    const translated = english.length === rawAttacks.length ? english : null;
    const attacks = rawAttacks.map((attack, index) =>
      attackOf(
        { name: text(attack.name), effect: text(attack.effect) },
        translated?.[index] ?? null,
        energyTypes(attack.cost),
        attack.damage,
        name,
      ),
    );
    const rawAbilities = list(raw.abilities).filter((ability) => text(ability.name));
    const englishAbilities = translation ? limitlessAbilities(translation) : [];
    const abilities = rawAbilities.map((ability, index) => {
      const tr = englishAbilities.length === rawAbilities.length ? englishAbilities[index] : undefined;
      return abilityOf(abilityKind(ability.type), tr?.name || text(ability.name), tr ? tr.effect : text(ability.effect), name);
    });
    const types = energyTypes(raw.types);
    const stage = parseStage(raw.stage);
    const rule = deckInfo.radiant ? { ruleBox: 'Radiant' as const, prizeValue: 1 as const } : ruleOf([name, printed], raw.stage);
    const hp = numberOf(raw.hp);
    const retreat = numberOf(raw.retreat);
    const evolvesFrom = text(raw.evolveFrom);
    // У неанглийского каталога имя предка напечатанное: английское неизвестно
    const printedCatalog = Boolean(context.textLang && context.textLang !== 'en');
    return {
      ...base,
      category,
      ...(hp !== null ? { hp } : {}),
      ...(types.length > 0 ? { types } : {}),
      ...(stage ? { stage } : {}),
      ...(evolvesFrom ? (printedCatalog ? { evolvesFromPrinted: evolvesFrom } : { evolvesFrom }) : {}),
      prizeValue: rule.prizeValue,
      ruleBox: rule.ruleBox,
      attacks,
      abilities,
      weakness: modifiers(raw.weaknesses, 'weakness'),
      resistance: modifiers(raw.resistances, 'resistance'),
      ...(retreat !== null ? { retreat } : {}),
    };
  }

  const cardText = (translation ? text(translation.effect) : '') || text(raw.effect);
  const key = effectKey(cardText, name);
  const common = { ...(cardText ? { text: cardText } : {}), ...(key ? { effectKey: key } : {}), aceSpec: deckInfo.aceSpec };
  if (category === 'Trainer') {
    const trainerType = parseTrainerType(raw.trainerType);
    return { ...base, category, ...(trainerType ? { trainerType } : {}), ...common };
  }
  return { ...base, category, ...energyOf(raw.energyType, [name, printed], energyTypes(raw.types)), ...common };
}

function modifiers(value: unknown, kind: 'weakness' | 'resistance'): Array<{ type: EnergyType; value: string }> {
  return list(value).flatMap((item) => {
    const type = energyType(item.type);
    return type ? [{ type, value: modifierValue(item.value, kind) }] : [];
  });
}

/** Базовая или особая энергия и что она даёт: у базовой — тип из имени, у особой — из текста, его не разбираем. */
function energyOf(kind: unknown, names: string[], types: EnergyType[]): Pick<BattleCard, 'energyKind' | 'provides'> {
  const fromName = names.map(basicEnergyType).find((type): type is EnergyType => type !== null) ?? null;
  const key = typeof kind === 'string' ? kind.toLowerCase() : '';
  const basic = key === 'normal' || key === 'basic' || (key !== 'special' && fromName !== null);
  if (!basic) return { energyKind: 'Special' };
  const provides = fromName ?? types[0] ?? null;
  return { energyKind: 'Basic', ...(provides ? { provides: [provides] } : {}) };
}

/**
 * JSON Limitless японской карты вне TCGdex: original — японский текст, english — перевод
 * (?translate); без перевода тексты японские. Стоимость — буквами, у слабости нет значения.
 */
export function fromLimitless(original: Raw, english: Raw | null, context: BuildContext): BattleCard {
  const printed = text(original.name);
  const englishName = context.englishName || text(english?.name) || null;
  const name = englishName || printed || context.docId;
  const printedName = context.printedName || (printed && printed !== name ? printed : '');
  const category = categoryOf(original.card_type);
  const base = {
    docId: context.docId,
    name,
    ...(printedName && printedName !== name ? { printedName } : {}),
    source: context.source,
    ...(english ? {} : { textLang: 'ja' }),
    ...(context.image ? { image: context.image } : {}),
  };
  if (!category) return emptyCard({ ...context, name, printedName, category: null });
  const deckInfo = infoFromLimitless(name, original);

  if (category === 'Pokemon') {
    const printedAttacks = limitlessAttacks(original);
    const englishAttacks = english ? limitlessAttacks(english) : [];
    const translated = englishAttacks.length === printedAttacks.length ? englishAttacks : null;
    const attacks = printedAttacks.map((attack, index) =>
      attackOf(attack, translated?.[index] ?? null, costFromLetters(attack.cost), attack.damage, name),
    );
    const printedAbilities = limitlessAbilities(original);
    const englishAbilities = english ? limitlessAbilities(english) : [];
    const abilities = printedAbilities.map((ability, index) => {
      const tr = englishAbilities.length === printedAbilities.length ? englishAbilities[index] : undefined;
      return abilityOf(ability.kind, tr?.name || ability.name, tr ? tr.effect : ability.effect, name);
    });
    const type = energyType(original.type);
    const stage = parseStage(original.stage);
    const rule = deckInfo.radiant ? { ruleBox: 'Radiant' as const, prizeValue: 1 as const } : ruleOf([name, printed], original.stage);
    const hp = numberOf(original.hp);
    const retreat = numberOf(original.retreat);
    const weakness = energyType(original.weakness);
    const resistance = energyType(original.resistance);
    return {
      ...base,
      category,
      ...(hp !== null ? { hp } : {}),
      ...(type ? { types: [type] } : {}),
      ...(stage ? { stage } : {}),
      prizeValue: rule.prizeValue,
      ruleBox: rule.ruleBox,
      attacks,
      abilities,
      weakness: weakness ? [{ type: weakness, value: modifierValue(null, 'weakness') }] : [],
      resistance: resistance ? [{ type: resistance, value: modifierValue(null, 'resistance') }] : [],
      ...(retreat !== null ? { retreat } : {}),
    };
  }

  const cardText = (english ? text(english.effect) : '') || text(original.effect);
  const key = effectKey(cardText, name);
  const common = { ...(cardText ? { text: cardText } : {}), ...(key ? { effectKey: key } : {}), aceSpec: deckInfo.aceSpec };
  if (category === 'Trainer') {
    const trainerType = parseTrainerType(original.type);
    return { ...base, category, ...(trainerType ? { trainerType } : {}), ...common };
  }
  return { ...base, category, ...energyOf(original.type, [name, printed], []), ...common };
}
