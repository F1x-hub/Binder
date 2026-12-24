import { atlasPictures } from '@/lib/atlas/pictures';
import type { AtlasCardInput } from '@/lib/atlas/format';
import type { TcgdexLanguage } from '@/lib/languages';
import { secretsOf } from './collections';
import { VARIANT_FIRST } from '@/lib/atlas/format';
import { addSlot, twinOf, type Draft } from './merge';
import { mostCommon, pad, plain, rarityOf } from './read';

/**
 * Карты, которых официальные сайты Азии не показывают: секретные старых сетов (номер больше числа карт), а у Таиланда — сеты Sun &
 * Moon целиком. Они собираются по печатям в других изданиях: рисунок, HP и атаки у печатей одной карты общие, а имя своё.
 */

/** Печать карты в другом издании. picture — её скан, name — имя на своём языке, если оно известно. */
export type Print = { card: AtlasCardInput; rarity: string | null; picture: string | null; name?: string };

export const setBy = (drafts: readonly Draft[], code: string): Draft | undefined => drafts.find(({ set }) => set.id.toLowerCase() === code.toLowerCase());

/** Скан карты; Limitless отвечает быстрее остальных. */
export function pictureOf(card: Parameters<typeof atlasPictures>[0], lang: TcgdexLanguage): string | null {
  const pictures = atlasPictures(card, lang);
  return pictures.find((url) => url.startsWith('https://limitlesstcg.')) ?? pictures[0] ?? null;
}

export const printOf = ({ set }: Draft, card: AtlasCardInput, lang: TcgdexLanguage): Print => ({ card, rarity: card.rarity, picture: pictureOf({ ...card, set }, lang) });

/** Карты сета по номерам — печати такого же сета в другом издании. */
export const printsIn = (draft: Draft, lang: TcgdexLanguage): Map<string, Print> => new Map([...draft.numbers].map(([number, [slot]]) => [number, printOf(draft, slot!.card, lang)]));

/** Японские печати под теми же номерами: у сборного сета — секретных карт, по таблице (collections.ts), у остальных — из сета с тем же кодом. */
export function japanesePrints(draft: Draft, japan: readonly Draft[]): Map<string, Print> {
  const { id } = draft.set;
  const secrets = secretsOf(id);
  const twin = secrets.length > 0 || /-P$/.test(id) ? undefined : setBy(japan, id);
  if (twin && twinOf(draft, [twin])) return printsIn(twin, 'ja');
  return new Map(
    secrets.map(({ number, rarity, set, print }) => {
      const from = setBy(japan, set);
      const slot = from?.numbers.get(print)?.[0];
      if (!from || !slot) throw new Error(`${id} ${number}: японской карты ${set} ${print} нет`);
      return [number, { ...printOf(from, slot.card, 'ja'), rarity: rarityOf(rarity) }];
    }),
  );
}

/** Редкость и художник секретных карт сборных сетов — по таблице: у SC1a в TCGdex вместо SR стоит CSR, у SC1b редкости нет, а художник местами от обычной печати. */
export function settleSecrets(drafts: readonly Draft[], japan: readonly Draft[]): void {
  for (const draft of drafts.filter(({ set }) => secretsOf(set.id).length > 0)) {
    for (const [number, { card, rarity }] of japanesePrints(draft, japan)) {
      for (const slot of draft.numbers.get(number) ?? []) {
        slot.mark = rarity;
        slot.card.illustrator = card.illustrator ?? slot.card.illustrator;
      }
    }
  }
}

/** Сколько карт в сете по номерам на них. */
export const totalIn = ({ slots }: Draft): string | null => mostCommon(slots.map(({ card }) => card.total));

/** Дополняет сет картами, номеров которых в нём нет; nameOf — имя на своём языке по английскому. Возвращает добавленные номера. */
export function complete(draft: Draft, prints: ReadonlyMap<string, Print>, nameOf: (english: string) => string | null): string[] {
  const keyOf = ({ english, hp }: AtlasCardInput) => `${plain(english)}|${hp}`;
  const own = Map.groupBy(draft.slots.map(({ card }) => card), keyOf);
  const total = totalIn(draft);
  const added: string[] = [];
  for (const [key, { card, rarity, picture, name }] of prints) {
    if (draft.numbers.has(key)) continue;
    const same = own.get(keyOf(card)) ?? [];
    const alike = same.find(({ attacksEnglish }) => String(attacksEnglish) === String(card.attacksEnglish));
    const number = pad(key);
    addSlot(draft, {
      card: {
        // У юбилейных Mew вместо номера буква, а после дроби — «RGB»
        ...card, id: `al:${draft.set.id}-${number}`, source: 'list', number, total: card.total === 'RGB' ? card.total : (total ?? card.total), name: name ?? (alike ?? same[0])?.name ?? nameOf(card.english ?? '') ?? card.english ?? card.name,
        rarity, attacks: alike?.attacks ?? [], product: null, variants: card.variants & ~VARIANT_FIRST, scans: 0, path: picture, printed: null,
      },
    });
    added.push(key);
  }
  return added;
}

/** Номера короче: «101, 102, 103, 115» → «101–103, 115». */
export function ranges(numbers: readonly string[]): string {
  const runs: Array<[string, string]> = [];
  for (const number of [...numbers].sort((a, b) => Number(a) - Number(b))) {
    const last = runs.at(-1);
    if (last && Number(number) === Number(last[1]) + 1) last[1] = number;
    else runs.push([number, number]);
  }
  return runs.map(([from, to]) => (from === to ? from : `${from}–${to}`)).join(', ');
}
