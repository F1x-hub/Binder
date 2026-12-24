import type { AtlasCardInput } from '@/lib/atlas/format';
import type { TcgdexLanguage } from '@/lib/languages';
import { isPokemon, type Draft } from './merge';
import { speciesNameIn } from './names';
import { mostCommon, plain } from './read';

/**
 * Сведения, которые у карты одни на всех языках: HP, тип и стадия. Ошибаются в них все базы, в том числе сами сайты Pokémon
 * Asia: у тайваньского 巨鉗螳螂GX там HP 90 вместо 210. Правит их японская карта с теми же именем, художником и атаками: из сорока
 * спорных карт, проверенных по картинкам, верной была её запись у всех.
 */

/** Единственное значение; null — его нет или их несколько. */
export function only<T>(values: readonly (T | null)[]): T | null {
  const [first = null, ...others] = new Set(values);
  return others.length === 0 ? first : null;
}

/** Атаку GX японские базы пропускают. */
const attackKeys = (names: readonly string[]): string[] => names.map(plain).filter((name) => !name.endsWith('gx'));
export const typeKey = (card: Pick<AtlasCardInput, 'types'>): string => [...card.types].sort().join('+');
const yearOf = ({ set }: Draft): number => Number(set.date?.slice(0, 4)) || 0;
const report = (card: AtlasCardInput, was: unknown, now: unknown): string => `${card.id} ${card.name} (${card.english}): ${was} → ${now}`;

type Print = { card: AtlasCardInput; attacks: string[]; count: number; year: number };

/** HP, тип и стадия — по японской карте. Возвращает, что исправлено. */
export function settleFacts(drafts: readonly Draft[], japan: readonly Draft[], lang: TcgdexLanguage): string[] {
  const keyOf = (card: AtlasCardInput) => (isPokemon(card) && card.hp && card.english && card.illustrator ? `${plain(card.english)}|${plain(card.illustrator)}` : '');
  const printOf = (card: AtlasCardInput, draft: Draft, english: readonly string[]): Print => {
    const attacks = attackKeys(english);
    return { card, attacks, count: Math.max(attacks.length, attackKeys(card.attacks).length), year: yearOf(draft) };
  };
  const prints = Map.groupBy(japan.flatMap((draft) => draft.slots.filter(({ card }) => keyOf(card)).map(({ card }) => printOf(card, draft, card.attacksEnglish))), ({ card }) => keyOf(card));
  const changed: string[] = [];
  for (const draft of drafts) {
    for (const { card } of draft.slots) {
      const { attacks: own, count, year } = printOf(card, draft, lang === 'en' ? card.attacks : card.attacksEnglish);
      // Старые карты Япония перепечатывает через годы с другим HP (Magmar: 50 и 80), а у английских старых печатей он бывает и свой.
      // Промо одной серии выходят года три, а дата у них одна
      const near = (prints.get(keyOf(card)) ?? []).filter((print) => !year || !print.year || (print.year <= year + 4 && (lang !== 'en' || print.year >= year - 3)));
      if (near.length === 0) continue;
      const same = own.length > 0 ? near.filter(({ attacks }) => String(attacks) === String(own)) : [];
      // Английские названия атак известны не все: хватает того, что атак поровну
      const alike = same.length > 0 ? same : near.filter((print) => print.count === count && (own.length < count || print.attacks.length < print.count));
      // Такой HP у японской карты есть, и одна из атак у неё та же или сверить их нечем, а вышла она к этой ближе остальных
      const gap = (print: Print) => (year && print.year ? Math.abs(print.year - year) : 0);
      const nearest = Math.min(...alike.map(gap));
      const isKnown = near.some((print) => print.card.hp === card.hp && (own.length < count || print.attacks.some((name) => own.includes(name)) || (print.attacks.length === 0 && gap(print) <= nearest)));
      const hp = isKnown ? null : only(alike.map((print) => print.card.hp));
      if (hp && hp !== card.hp) {
        changed.push(report(card, card.hp, hp));
        card.hp = hp;
      }
      const twins = alike.filter((print) => print.card.hp === card.hp).map((print) => print.card);
      const types = only(twins.map(typeKey));
      if (types && types !== typeKey(card)) {
        changed.push(report(card, typeKey(card), types));
        card.types = twins[0]!.types;
      }
      const kind = only(twins.map((twin) => twin.kind));
      if (kind && kind !== card.kind) {
        changed.push(report(card, card.kind, kind));
        card.kind = kind;
      }
    }
  }
  return changed;
}

/**
 * Карты, которые знает только TCGplayer: у старых японских там один тип из двух, а у карт из колод чемпионатов местами нет ни типа,
 * ни HP. Недостающее — у английской карты с теми же именем и атаками. Спорное не правится: у перепечаток HP честно другой.
 */
export function completeProducts(drafts: readonly Draft[], judges: readonly AtlasCardInput[]): string[] {
  const keyOf = (card: AtlasCardInput) => {
    const attacks = attackKeys(card.attacksEnglish.length > 0 ? card.attacksEnglish : card.attacks);
    return card.english && attacks.length > 0 ? `${plain(card.english)}|${attacks}` : '';
  };
  const same = Map.groupBy(judges.filter((card) => !card.id.startsWith('tp:')), keyOf);
  const changed: string[] = [];
  for (const { card } of drafts.flatMap((draft) => draft.slots)) {
    const twins = card.id.startsWith('tp:') && keyOf(card) ? (same.get(keyOf(card)) ?? []) : [];
    card.hp ??= only(twins.map((twin) => twin.hp));
    const full = twins.reduce((best, twin) => (twin.types.length > best.types.length ? twin : best), card);
    if (full === card || ![card, ...twins].every(({ types }) => types.every((type) => full.types.includes(type)))) continue;
    changed.push(report(card, typeKey(card) || 'нет', typeKey(full)));
    card.types = full.types;
  }
  return changed;
}

const STAGE = /^(?:Basic|Stage1|Stage2)$/;
/** Ископаемые, Шединджа и Урсалуна: у одного вида стадии на картах разные. */
const VARIED = new Set([138, 139, 140, 141, 142, 292, 345, 346, 347, 348, 408, 409, 410, 411, 564, 565, 566, 567, 696, 697, 698, 699, 901]);
/** Имя — только вид, его форма и механика. У карт с именем хозяина, EX, V, ☆ и SP стадия своя. */
const isUsual = ({ english, dexIds }: AtlasCardInput): boolean =>
  plain((english ?? '').replace(/^(?:Mega|Alolan|Galarian|Hisuian|Paldean|Dark|Light) /, '').replace(/(?: (?:ex|GX|δ|X|Y))+$/, '')) === plain(speciesNameIn(dexIds[0]!, 'en'));

/**
 * Стадия, которая у вида почти всегда одна (от 90 % карт): TCGdex пишет «Basic» половине покемонов 30th Celebration, а старому
 * Zapdos — «Stage1». Карты официальной базы (slot.official) не трогаются. Возвращает, что исправлено.
 */
export function settleStages(drafts: readonly Draft[], judges: readonly Draft[] = drafts): string[] {
  const staged = (list: readonly Draft[]) =>
    list.flatMap((draft) => draft.slots).filter(({ card }) => card.dexIds.length === 1 && !VARIED.has(card.dexIds[0]!) && STAGE.test(card.kind ?? ''));
  const usual = new Map<number, string>();
  for (const [dex, slots] of Map.groupBy(staged(judges).filter(({ card }) => isUsual(card)), ({ card }) => card.dexIds[0]!)) {
    const kinds = slots.map(({ card }) => card.kind!);
    const kind = mostCommon(kinds)!;
    if (kinds.filter((other) => other === kind).length >= kinds.length * 0.9) usual.set(dex, kind);
  }
  const changed: string[] = [];
  for (const { card, official } of staged(drafts)) {
    const kind = usual.get(card.dexIds[0]!);
    if (!kind || kind === card.kind || official || (kind !== 'Basic' && !isUsual(card))) continue;
    changed.push(report(card, card.kind, kind));
    card.kind = kind;
  }
  return changed;
}
