import type { AtlasCardInput } from '@/lib/atlas/format';
import type { TcgdexLanguage } from '@/lib/languages';
import type { Draft } from './merge';
import { Translator } from './names';
import { plain } from './read';

type Pair = Array<[own: string, english: string]>;

/** Атаки двух карт по местам; атаку GX японские базы пропускают. null — их не поровну, карты разные. */
function sideBySide(own: readonly string[], english: readonly string[]): Pair | null {
  const names = own.length === english.length ? own : own.filter((name) => !name.endsWith('GX'));
  return names.length === english.length ? names.map((name, at) => [name, english[at]!]) : null;
}

/**
 * Английские названия атак картам, у которых их нет. Они те же, что у японской карты с тем же именем (или видом), HP и
 * художником, но таких карт бывает несколько: Пикачу с HP 60 и подписью Kagemaru Himeno — четыре разные. Поэтому по картам,
 * чьи атаки известны на обоих языках, и по картам с единственной парой собирается словарь «атака на карте — английская», он
 * выбирает пару у остальных, а где пары нет, переводит.
 */
export function nameAttacks(cards: readonly AtlasCardInput[], japan: readonly Draft[], lang: TcgdexLanguage): void {
  const keys = ({ english, dexIds, hp, illustrator }: AtlasCardInput) =>
    hp && illustrator ? [english && plain(english), dexIds.join('+')].flatMap((who) => (who ? [`${who}|${hp}|${plain(illustrator)}`] : [])) : [];
  const prints = new Map<string, string[][]>();
  for (const draft of japan) for (const { card } of draft.slots) {
    if (card.attacksEnglish.length === 0) continue;
    for (const key of keys(card)) {
      const known = prints.get(key) ?? [];
      if (!known.some((names) => String(names) === String(card.attacksEnglish))) prints.set(key, [...known, card.attacksEnglish]);
    }
  }
  const pairsOf = (card: AtlasCardInput): Pair[] =>
    (keys(card).map((key) => prints.get(key)).find(Boolean) ?? []).map((names) => sideBySide(card.attacks, names)).filter((pair) => pair !== null);
  const words = new Translator(lang, 'en');
  const unnamed = cards.filter((card) => card.attacks.length > 0 && card.attacksEnglish.length === 0);
  for (const { attacks, attacksEnglish } of cards) {
    if (attacksEnglish.length > 0) for (const [own, english] of sideBySide(attacks, attacksEnglish) ?? []) words.learn(own, english);
  }
  for (const card of unnamed) {
    const pairs = pairsOf(card);
    if (pairs.length === 1) for (const [own, english] of pairs[0]!) words.learn(own, english);
  }
  const agreed = (pair: Pair) => pair.filter(([own, english]) => words.exact(own) === english).length;
  for (const card of unnamed) {
    const [best] = pairsOf(card).sort((a, b) => agreed(b) - agreed(a));
    const known = card.attacks.map((name) => words.exact(name)).filter((name) => name !== null);
    card.attacksEnglish = best && agreed(best) > 0 ? best.map(([, english]) => english) : known;
  }
}

/** Атаки карты, о которых своя база молчит, — английские от пары; как их печатают здесь, видно по остальным картам. */
export function printAttacks(cards: readonly AtlasCardInput[], lang: TcgdexLanguage): void {
  const printed = new Translator('en', lang);
  for (const { attacks, attacksEnglish } of cards) if (attacks.length === attacksEnglish.length) attacksEnglish.forEach((name, at) => printed.learn(name, attacks[at]!));
  for (const card of cards) {
    const names = card.attacks.length === 0 ? card.attacksEnglish.map((name) => printed.exact(name)) : [];
    if (names.every((name) => name !== null)) card.attacks = [...card.attacks, ...names];
  }
}
