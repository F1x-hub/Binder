import { nameSimilarity } from '@/lib/matching';
import type { Atlas, AtlasCardInput, AtlasSetInput } from '@/lib/atlas/format';
import { VARIANT_HOLO, VARIANT_NORMAL } from '@/lib/atlas/format';
import { artistName, fillFromTwin, kindByName, tidy } from '@/lib/atlas/input';
import { fillFromProduct as fillCard, isGroupOf, isProductOf, isVariantProduct, productEnglish, productInput, usualPrints } from '@/lib/atlas/product';
import { closestOf } from '@/lib/atlas/sources';
import { bare, byNumber, emptyCard, mostCommon, numberOf, officialKind, pad, plain, rarityOf, typesOf, type Group, type OfficialCard, type Product } from './read';
import { dexOf, withSpeciesOf } from './names';

/** Карта списка вместе с тем, из чего она собрана: по этому сверяются остальные базы. mark — знак редкости с карты, если официальная база его не пишет. */
export type Slot = { card: AtlasCardInput; official?: OfficialCard; product?: Product; mark?: string | null; japaneseNamed?: boolean };
export type Draft = { set: AtlasSetInput; slots: Slot[]; numbers: Map<string, Slot[]>; origin: string };

export function draftOf(set: AtlasSetInput, origin: string): Draft {
  return { set, slots: [], numbers: new Map(), origin };
}

export function addSlot(draft: Draft, slot: Slot): Slot {
  draft.slots.push(slot);
  const key = bare(slot.card.number);
  const list = draft.numbers.get(key) ?? [];
  list.push(slot);
  draft.numbers.set(key, list);
  return slot;
}

/**
 * Готовый сет: карты по порядку номеров, общее число — самое частое. Где базы его не пишут, оно то же, что у
 * остальных карт сета, если те между собой согласны (в сборных наборах числа разные).
 */
export function finish(draft: Draft): AtlasSetInput {
  const cards = draft.slots.map((slot) => slot.card).sort((a, b) => byNumber(a.number, b.number));
  const isSecret = ({ number, total }: AtlasCardInput) => Number(number) > Number(total ?? Infinity);
  // Там, где редкость не напечатана (стартовые колоды), базы пишут всем картам «Common»
  const marks = cards.filter((card) => !isSecret(card)).flatMap(({ rarity }) => rarity ?? []);
  if (marks.length >= 5 && marks.every((mark) => mark === 'Common')) for (const card of cards) if (card.rarity === 'Common') card.rarity = null;
  for (const card of cards) {
    card.name = tidy(card.name);
    if (card.hp) card.kind = kindByName(card.name) ?? kindByName(card.english) ?? card.kind;
    spellLikePrinted(card);
    [card.attacks, card.attacksEnglish] = [attackNames(card.attacks), attackNames(card.attacksEnglish)];
    card.total = BASIC_NUMBER.test(card.number) && /^\d/.test(card.total ?? '') ? null : totalOf(card.total);
    // Редкость у промо не печатают: базы пишут вместо неё «Promo», «Common» или ничего. На печать карты (fillVariants) это не влияет
    if (/-P$/.test(draft.set.id) || (isPromo(draft.set.id, card) && /^(?:Common|Uncommon|Rare|Double Rare)?$/.test(card.rarity ?? ''))) card.rarity = 'Promo';
    if (/^MC$/i.test(draft.set.id)) card.rarity = MC_MARKS.find(([to]) => isSecret(card) && Number(card.number) <= to)?.[1] ?? card.rarity;
  }
  // Атаки радужных и золотых карт базы часто не пишут, а у другой печати той же карты в этом же сете они есть
  for (const card of cards.filter(({ hp, attacksEnglish }) => hp && attacksEnglish.length === 0)) {
    const same = cards.filter((other) => other.english === card.english && other.hp === card.hp && other.attacksEnglish.length > 0 && (card.attacks.length === 0 || String(other.attacks) === String(card.attacks)));
    if (new Set(same.map(({ attacksEnglish }) => String(attacksEnglish))).size === 1) [card.attacks, card.attacksEnglish] = [same[0]!.attacks, same[0]!.attacksEnglish];
  }
  const known = cards.map((card) => card.total).filter(Boolean);
  const total = totalOf(draft.set.total) ?? mostCommon(known);
  if (total && (known.length === 0 || known.filter((value) => value === total).length >= known.length * 0.8)) for (const card of cards) if (!BASIC_NUMBER.test(card.number)) card.total ??= total;
  return { ...draft.set, name: tidy(draft.set.name), total, cards };
}

/** Промо: в Японии вместо числа карт — код серии, в английских списках — свой сет у каждой эпохи. */
const isPromo = (set: string, { total }: AtlasCardInput): boolean => /(?:^|-)P$|^(?:J|T|PLAY|PPP)$/.test(total ?? '') || /^(?:base|n|dp|hgss|bw|xy|sm|swsh|sv|me)p$/.test(set);
/** «Starter Decks 100 Battle Collection»: редкость секретных карт базы не знают, а в индонезийском MA4 те же рисунки с нею. */
const MC_MARKS: ReadonlyArray<[to: number, rarity: string]> = [[756, 'Art Rare'], [760, 'Super Rare'], [765, 'Special Art Rare'], [766, 'Mega Ultra Rare']];

/** Вместо номера у базовой энергии буквы, числа карт рядом с ними не печатают. */
const BASIC_NUMBER = /^(?:GRA|FIR|WAT|LIG|PSY|FIG|DAR|MET|FAI)$/;
export const isBasicNumber = (number: string): boolean => BASIC_NUMBER.test(number);
/** Число карт без приписок баз: «184 (Top Right)», «013[좌측상단]», «102 & 100». */
const totalOf = (total: string | null): string | null => /^[^\s,[(]+/.exec(total ?? '')?.[0] ?? null;

/** Имена атак без приписок баз: «Razor Leaf [50]», «ふみつけ[Stomp]», «だいかいか 180-», «Tag Bolt {GX}»; «[고대능력] …», «[特殊能力] …» и «Ability — …» — не атаки. */
const attackNames = (names: readonly string[]): string[] =>
  names.map((name) => tidy(name).replace(/^\]\s*|\s*\(\d+\]$/g, '').replace('Spi[LL]', 'Spill')).filter((name) => !/^(?:\[|Ability\b|Attack \d$)/.test(name)).map((name) => name.replace(/\s*\{GX\}$/, ' GX').replace(/\s*\[[^\]]*\]$|\s\d{2,3}[-+×]?$/, '')).filter(Boolean);

/** «Raikou-GX» и «Raikou GX» — одно имя: базы пишут его по-разному, в списке оно через пробел, как у TCGplayer. */
export const spaced = (english: string): string => english.replace(/-(?=(?:GX|EX|V|VMAX|VSTAR)$)/, ' ');

/** «EX» и «ex» — разные механики, «M» — Мега-эволюция: в английском имени они такие же, как на самой карте. */
function spellLikePrinted(card: AtlasCardInput): void {
  card.english &&= spaced(card.english);
  if (card.hp) [card.name, card.english] = [mechanic(card.name), card.english && mechanic(card.english)];
  card.name = withLevel(card.name, card.kind);
  card.english &&= withLevel(card.english, card.kind);
  const mark = card.hp ? /(?:EX|ex)$/.exec(card.name)?.[0] : null;
  if (!mark || !card.english) return;
  card.english = card.english.replace(/(?<=[\s-])(?:EX|ex)$/, mark);
  if (mark === 'EX' && card.kind === 'MEGA' && !/^(?:M|Primal) /.test(card.english)) card.english = `M ${card.english}`;
}

/** «Ho-Oh Legend» и «Mewtwo V-Union» — тоже разная запись одного. */
const mechanic = (name: string): string => name.replace(/ Legends?(?: LEGEND)?$/i, ' LEGEND').replace(/V-Union$/, 'V-UNION');

/**
 * Карта из двух или четырёх частей: Азия местами показывает одну первую, а у остальных свои номера следом за ней. Картинка
 * у частей общая — первой. Возвращает, сколько частей добавлено.
 */
export function addParts(drafts: readonly Draft[]): number {
  let added = 0;
  for (const draft of drafts) {
    for (const { card, official } of [...draft.slots]) {
      const english = card.english ?? '';
      const parts = /V-UNION$/i.test(english) ? 4 : (card.hp && / LEGEND$/i.test(english)) || /^Legendary (?:Trench|Summit|Pyroduct)$/.test(english) ? 2 : 1;
      const first = Number(card.number);
      const at = (number: number) => draft.numbers.get(String(number)) ?? [];
      if (parts === 1 || !first || at(first - 1).some((slot) => slot.card.name === card.name)) continue;
      for (let part = first + 1; part < first + parts; part++) {
        if (at(part).length > 0) continue;
        const number = pad(String(part));
        addSlot(draft, { card: { ...card, id: `al:${draft.set.id}-${number}`, source: 'list', number, product: null, scans: 0, path: card.path ?? official?.img ?? null } });
        added++;
      }
    }
  }
  return added;
}

/** Карты с механикой печатают только голо; у остальных, где базы о печати молчат, решает редкость. */
const ALWAYS_HOLO = /(?:[\s-]|(?<=[^\x00-\x7F]))(?:ex|GX|V|VMAX|VSTAR|V-UNION|BREAK|LV\.X|LEGEND|Prime|☆|◇)(?: δ)?$/i;
export function fillVariants(drafts: readonly Draft[]): void {
  for (const draft of drafts) {
    for (const { card, product } of draft.slots) {
      const isPlain = !/Holo/.test(product?.rarity ?? '') && /^(?:Common|Uncommon|Rare)?$/.test(card.rarity ?? '');
      if (card.category === 'Pokemon' && ALWAYS_HOLO.test(card.name)) card.variants = (card.variants & ~VARIANT_NORMAL) | VARIANT_HOLO;
      else if (!(card.variants & (VARIANT_NORMAL | VARIANT_HOLO))) card.variants |= isPlain ? VARIANT_NORMAL : VARIANT_HOLO;
    }
  }
}

/**
 * Знак редкости, который напечатан на карте. Его знают официальная база и TCGplayer, а TCGdex спрашивается последним: SR и UR у него
 * под одним «Ultra Rare». Карту с ◇ в имени печатают только со знаком «PR», даже если базы о нём молчат.
 */
export function settleRarities(drafts: readonly Draft[]): void {
  for (const { card, mark, official, product } of drafts.flatMap(({ slots }) => slots)) {
    card.rarity = [mark, official?.rarity, product?.rarity, card.rarity, card.name.endsWith('◇') ? 'pr' : null].map(rarityOf).find(Boolean) ?? card.rarity;
  }
}

/** Одна ли это карта: номер уже совпал, решают HP и имя. null — сравнить нечего. */
export function sameCard(slot: Slot, other: { name: string | null; english?: string | null; hp: number | null }): boolean | null {
  const { card } = slot;
  if (card.hp && other.hp && card.hp !== other.hp) return false;
  if (other.name === card.name || (other.english && other.english === card.english)) return true;
  const named = other.name ? Math.max(nameSimilarity(card.name, other.name), card.english ? nameSimilarity(card.english, other.name) : 0) : 0;
  const english = other.english && card.english ? nameSimilarity(card.english, other.english) : 0;
  if (Math.max(named, english) >= 0.75) return true;
  if (card.hp && other.hp) return true;
  // Тренер и энергия без HP: имя другое — карта другая
  if ((card.hp ?? 0) !== (other.hp ?? 0)) return false;
  return other.name || (other.english && card.english) ? false : null;
}

type Comparable = { number: string | null; name: string | null; english?: string | null; hp: number | null };

/** Сколько карт источника легло бы на каждый сет: [сет, совпало], лучшие первыми. */
export function overlaps(drafts: readonly Draft[], cards: readonly Comparable[], matches: (slot: Slot, card: Comparable) => boolean | null = sameCard): Array<{ draft: Draft; same: number }> {
  const counts = new Map<Draft, number>();
  for (const draft of drafts) {
    let same = 0;
    for (const card of cards) {
      if (!card.number) continue;
      if ((draft.numbers.get(bare(card.number)) ?? []).some((slot) => matches(slot, card))) same++;
    }
    if (same > 0) counts.set(draft, same);
  }
  return [...counts].map(([draft, same]) => ({ draft, same })).sort((a, b) => b.same - a.same || a.draft.slots.length - b.draft.slots.length);
}

/**
 * Пара сета на другом языке: у корейских, тайваньских, индонезийских и тайских изданий номера и HP те же, что у
 * японских. Засчитывается, если у покемонов с общим номером HP совпал почти у всех.
 */
export function twinOf(draft: Draft, candidates: readonly Draft[]): Draft | null {
  const cards = draft.slots.map((slot) => slot.card).filter((card) => card.hp && card.number);
  let best: { draft: Draft; same: number; share: number } | null = null;
  for (const candidate of candidates) {
    let same = 0;
    let other = 0;
    for (const card of cards) {
      const slots = candidate.numbers.get(bare(card.number));
      if (!slots) continue;
      if (slots.some((slot) => slot.card.hp === card.hp && (card.types.length === 0 || slot.card.types.length === 0 || slot.card.types[0] === card.types[0]))) same++;
      else other++;
    }
    const named = plain(candidate.set.id) === plain(draft.set.id) ? 0.5 : 0;
    if (same < 3 || same / (same + other) < 0.85 || same / cards.length < 0.5) continue;
    if (!best || same + named > best.same) best = { draft: candidate, same: same + named, share: same / cards.length };
  }
  return best?.draft ?? null;
}

/**
 * Дата сета без пары — у сета с тем же кодом в другой стране, а в Японии — у сета, где больше всего таких же карт: код там
 * бывает у другого товара («bd» у Кореи — не «Bd»). Для порядка в списке и выбора японской печати этого хватает.
 */
export function borrowDates(drafts: readonly Draft[], others: readonly Draft[], ja: Atlas): void {
  const dates = new Map(others.filter((draft) => draft.set.date).map((draft) => [plain(draft.set.id), draft.set.date!]));
  for (const { set, slots } of drafts) {
    set.date ??= dates.get(plain(set.id)) ?? null;
    set.date ??= (/-P$/.test(set.id) ? ja.sets.find(({ id }) => plain(id) === plain(set.id)) : closestOf(ja, slots.map(({ card }) => card)))?.date ?? null;
  }
}

export const isPokemon = (card: AtlasCardInput): boolean => card.category === 'Pokemon' || (!card.category && Boolean(card.hp));

/** Вид покемона, если известен у обеих карт, один. */
export const sameKind = (a: AtlasCardInput, b: AtlasCardInput) => a.dexIds.length === 0 || b.dexIds.length === 0 || a.dexIds.some((dex) => b.dexIds.includes(dex));

/** HP бывает записан только в одной из баз: у тренера («Древнее ископаемое») и изредка у покемона — тогда вид должен быть тот же. */
const sameHp = (a: AtlasCardInput, b: AtlasCardInput) =>
  (a.hp ?? 0) === (b.hp ?? 0) || (!(a.hp && b.hp) && a.category === b.category && (a.category === 'Trainer' || a.dexIds.some((dex) => b.dexIds.includes(dex))));

/** Та же карта в паре сета: номер, HP, вид карты и покемона. */
export function twinCard(slot: Slot, twin: Draft): Slot | null {
  const { card } = slot;
  if (!card.number) return null;
  return (twin.numbers.get(bare(card.number)) ?? []).find((other) => sameHp(card, other.card) && (!card.category || !other.card.category || card.category === other.card.category) && sameKind(card, other.card)) ?? null;
}

export const officialHp = (card: OfficialCard): number | null => numberOf(card.hp);

/** «LV.X» — часть имени на карте, а базы местами пишут его только в стадии. */
const withLevel = (name: string, kind: string | null): string => (kind === 'LEVEL-UP' && !/LV\.?\s?X/i.test(name) ? `${name} LV.X` : name);

/** Карта официальной базы в карту списка. */
export function officialInput(card: OfficialCard, setId: string, lang: string): AtlasCardInput {
  const number = pad(card.number ?? '');
  const { category, kind } = officialKind(card);
  const total = String(card.set_total ?? '').trim();
  const name = withLevel(tidy(card.name ?? ''), kind);
  return emptyCard({
    id: `al:${setId}-${number}`, source: 'list', number, name, total: total && total !== '-1' ? total : null,
    hp: category === 'Pokemon' ? officialHp(card) : null, types: category === 'Pokemon' ? typesOf(card.types_en ?? card.types) : [],
    dexIds: category === 'Pokemon' ? (numberOf(card.pokedex_number) ? [numberOf(card.pokedex_number)!] : dexOf(name, lang)) : [],
    category, kind, rarity: rarityOf(card.rarity), illustrator: artistName((card.author ?? []).join(', ')),
    attacks: (card.attacks ?? []).map((attack) => tidy(attack.name ?? '')).filter(Boolean),
  });
}

/** Остаются имя и номер: остальное — от другой карты. */
export const forget = (card: AtlasCardInput) => Object.assign(card, { hp: null, types: [], dexIds: [], category: null, kind: null, rarity: null, illustrator: null, attacks: [] });

/** Дополнить карту тем, чего в ней нет, из официальной базы. */
export function fillFromOfficial(slot: Slot, official: OfficialCard, lang: string): void {
  const more = officialInput(official, '', lang);
  const { card } = slot;
  slot.official = official;
  // TCGdex местами кладёт под имя сведения чужой карты: «寶可夢交替» (Switch) с HP 30 и художником Пикси
  if (card.category && more.category && card.category !== more.category && (card.category === 'Pokemon' || more.category === 'Pokemon')) forget(card);
  card.total ??= more.total;
  card.hp ??= more.hp;
  if (card.types.length === 0) card.types = more.types;
  if (card.dexIds.length === 0) card.dexIds = more.dexIds;
  card.category ??= more.category;
  // Официальная база Японии знает точнее: «活力の森» у TCGdex и «カメックスソウルリンク» у Limitless — предметы, у двухцветных карт там один тип
  if (lang === 'ja' && card.category === more.category && card.category !== 'Energy') {
    if (more.types.length > 0) card.types = more.types;
    card.kind = more.kind ?? card.kind;
  }
  card.kind ??= more.kind;
  card.rarity ??= more.rarity;
  card.illustrator ??= more.illustrator;
  if (more.attacks.length > 0) card.attacks = more.attacks;
}

export { isVariantProduct, productEnglish, productInput };

export function fillFromProduct(slot: Slot, product: Product): void {
  slot.product = product;
  fillCard(slot.card, product);
}

/** Товары, которые не узнались по имени: под номером в сете одна карта, и HP у них не спорит. Возвращает, сколько их. */
export function attachRest(pairs: Iterable<readonly [Draft, readonly Product[]]>): number {
  let count = 0;
  for (const [draft, products] of pairs) {
    const prints = usualPrints(products);
    const slotsAt = (product: Product) => draft.numbers.get(bare(product.number)) ?? [];
    if (!isGroupOf(prints, draft.slots.length, (product) => slotsAt(product).map(({ card }) => card))) continue;
    const used = new Set(draft.slots.map(({ card }) => card.product));
    for (const product of prints) {
      const slot = used.has(product.id) ? undefined : slotsAt(product).find(({ card }) => !card.product && isProductOf(card, product));
      if (!slot) continue;
      fillFromProduct(slot, product);
      count++;
    }
  }
  return count;
}

/** TCGdex местами пишет покемону «Trainer», а тренеру «Energy»: у одного имени вид один, решает большинство. */
function settleKinds(drafts: readonly Draft[]): void {
  const cards = drafts.flatMap((draft) => draft.slots.map(({ card }) => card)).filter((card) => card.category);
  // Имя как напечатано: plain роняет дакутен, и «パラ» (Парас старых сетов) становится «ハラ» (Хала)
  for (const [name, same] of Map.groupBy(cards, (card) => card.name)) {
    const category = /エネルギー$/.test(name) ? 'Energy' : mostCommon(same.map((card) => card.category!))!;
    const sample = same.find((card) => card.category === category && card.kind);
    for (const card of same) {
      if (card.category === category) continue;
      if (category !== 'Pokemon' && card.types.length > 0) forget(card);
      [card.category, card.kind] = [category, sample?.kind ?? (category === 'Energy' && card.kind === 'Special' ? 'Special' : null)];
    }
  }
}

/**
 * Последняя сверка английских имён. У тренера и энергии одно напечатанное имя — одно английское: неверная пара по номеру
 * (в колодах тренеры стоят в разном порядке) остаётся в меньшинстве. У покемона вид в обоих именах один. native — имя
 * карты своё, а не выведенное из английского. Возвращает, сколько имён исправлено.
 */
export function settleNames(drafts: readonly Draft[], lang: string, native: (slot: Slot) => boolean = () => true): number {
  settleKinds(drafts);
  const slots = drafts.flatMap((draft) => draft.slots);
  const votes = new Map<string, string[]>();
  for (const slot of slots) {
    const key = plain(slot.card.name);
    if (!isPokemon(slot.card) && slot.card.english && native(slot)) votes.set(key, [...(votes.get(key) ?? []), slot.card.english]);
  }
  let settled = 0;
  for (const slot of slots) {
    const { card } = slot;
    const english = isPokemon(card) ? (card.english && native(slot) ? withSpeciesOf(card.name, lang, card.english) : null) : mostCommon(votes.get(plain(card.name)) ?? []);
    if (english && english !== card.english) {
      card.english = english;
      settled++;
    }
    // «Boost Energy», «Holon Energy GL»: TCGdex пишет старым особым энергиям «Trainer»
    if (card.category === 'Trainer' && /\bEnergy(?: [A-Z]{2,4})?$/.test(card.english ?? '')) [card.category, card.kind] = ['Energy', 'Special'];
    const dex = !isPokemon(card) ? [] : card.english ? dexOf(card.english, 'en') : dexOf(card.name, lang);
    if (dex.length > 0 || !isPokemon(card)) card.dexIds = dex;
  }
  return settled;
}

/** Карты, о которых большинство баз ошибается: проверены по картинкам. */
const TRUE_KINDS: Record<string, string> = { cursepowder: 'Trainer|Tool', billsteleporter: 'Trainer|Item' };

/** Базовую энергию выдаёт имя. «Darkness Energy» и «Metal Energy» без «Basic» печатали и особыми. */
const energyKind = ({ english, kind }: AtlasCardInput): string =>
  /^Basic \w+ Energy\b|^(?:Grass|Fire|Water|Lightning|Psychic|Fighting|Fairy) Energy$/.test(english ?? '') || (kind === 'Normal' && /^(?:Darkness|Metal) Energy$/.test(english ?? '')) ? 'Normal' : 'Special';

/**
 * Вид тренера и энергии — по английскому имени: у одной карты он один на всех языках, а базы местами ошибаются («Komunikator
 * Pokémon» — энергия, старые корейские инструменты — предметы). У тренера решает большинство карт judges, у записей TCGplayer
 * голоса нет. Возвращает, что исправлено.
 */
export function settleByEnglish(drafts: readonly Draft[], judges: readonly Draft[] = drafts): string[] {
  const named = (list: readonly Draft[]) => list.flatMap((draft) => draft.slots.map(({ card }) => card)).filter((card) => card.english && !card.hp);
  const kinds = new Map<string, string>();
  for (const [name, cards] of Map.groupBy(named(judges).filter((card) => card.category && card.kind && !card.id.startsWith('tp:')), (card) => plain(card.english))) {
    kinds.set(name, mostCommon(cards.map((card) => `${card.category}|${card.kind}`))!);
  }
  const changed: string[] = [];
  for (const card of named(drafts)) {
    const name = plain(card.english);
    const [category, common] = (TRUE_KINDS[name] ?? kinds.get(name) ?? `${card.category}|${card.kind ?? ''}`).split('|') as [AtlasCardInput['category'], string];
    const kind = category === 'Energy' ? energyKind(card) : common;
    if (!kind || (category === card.category && kind === card.kind)) continue;
    if (card.kind) changed.push(`${card.id} ${card.name} (${card.english}): ${card.kind} → ${kind}`);
    [card.category, card.kind] = [category, kind];
  }
  return changed;
}

/** Вторая печать того же номера («11a», «1r») берёт сведения у основной карты, если они нигде больше не записаны. */
export function fillFromSibling(draft: Draft): void {
  for (const { card } of draft.slots) {
    const base = /^(\d+)[a-z]$/i.exec(card.number)?.[1];
    if (!base || card.hp) continue;
    const same = draft.numbers.get(bare(base))?.find((slot) => plain(slot.card.name) === plain(card.name))?.card;
    if (!same) continue;
    for (const key of ['total', 'english', 'hp', 'category', 'kind', 'rarity', 'illustrator'] as const) (card[key] as unknown) ??= same[key];
    for (const key of ['types', 'dexIds', 'attacks', 'attacksEnglish'] as const) if (card[key].length === 0) (card[key] as unknown) = same[key];
  }
}

/** Базовая энергия и вообще энергия по имени на каждом языке. */
const ENERGY_NAME = /エネルギー|能量|에너지|\benergy\b|พลังงาน|\benergi\b/i;
const BASIC_ENERGY = /^基本|^기본|^basic\b|^(?:草|炎|水|雷|超|闘|悪|鋼|フェアリー|火|鬥|惡|鋼|풀|불꽃|물|번개|초|격투|악|강철)エネルギー$|^พลังงานพื้นฐาน/i;

/** Вид карты там, где базы молчат: как у карты с тем же именем, иначе по HP и имени. */
export function fillKinds(drafts: readonly Draft[], lang: string): void {
  const known = new Map<string, AtlasCardInput>();
  for (const draft of drafts) for (const { card } of draft.slots) if (card.category && card.kind && !known.has(plain(card.name))) known.set(plain(card.name), card);
  for (const draft of drafts) {
    for (const { card } of draft.slots) {
      if (card.category) continue;
      const same = known.get(plain(card.name));
      if (same) [card.category, card.kind] = [same.category, same.kind];
      else if (ENERGY_NAME.test(card.name) && !card.hp) [card.category, card.kind] = ['Energy', BASIC_ENERGY.test(card.name) ? 'Normal' : 'Special'];
      else card.category = card.hp || card.dexIds.length > 0 || dexOf(card.name, lang).length > 0 ? 'Pokemon' : 'Trainer';
    }
  }
}

export type { Group, OfficialCard, Product };
export { fillFromTwin, plain };
