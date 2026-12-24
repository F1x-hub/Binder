import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AtlasCardInput } from '@/lib/atlas/format';
import { SCAN_TCGDEX, VARIANT_HOLO, VARIANT_REVERSE } from '@/lib/atlas/format';
import { artistName, cleanName } from '@/lib/atlas/input';
import { nameSimilarity } from '@/lib/matching';
import { secretsOf } from './collections';
import { addSlot, isBasicNumber, officialInput, type Draft } from './merge';
import { bare, mostCommon, plain, source } from './read';
import { japanesePrints, ranges } from './secrets';

/** Карта toplo.id: такой её сохраняет sources.mjs. У карты с разными узорами записей несколько. */
type ToploCard = {
  number: string;
  name: string;
  rarity: string | null;
  variant: string;
  category: 'Pokemon' | 'Trainer' | 'Energy';
  stage: string | null;
  trainer: string | null;
  hp: number | null;
  type: string | null;
  dex: number | null;
  illustrator: string | null;
  attacks: string[];
  date: string | null;
  image: string | null;
};

/** Номер для сверки: у V-UNION он первый из четырёх, у промо без номера пуст («S-P-1»). */
const keyOf = ({ number }: ToploCard): string => (/^(?:M|S|SV)-P/.test(number) ? '' : bare(/^[^\s/,]+/.exec(number)?.[0]));
/** Промо без номера, которых на официальном сайте нет: остальные такие оттуда уже взяты. */
const UNNUMBERED = /^(?:S-P-[1-9]|SV-P-(?:[1-6]|2[01]|2[5-8]))$/;
/** Узоры, которыми печатают реверс. */
const MIRRORED = /^(?:Reverse|Pokeball|Masterball|Energy|Glitter|Diamond|Ditto Holo)$/;

function toploInput(row: ToploCard, setId: string): AtlasCardInput {
  const type = row.category === 'Pokemon' ? 'Pokémon' : row.category === 'Energy' ? `${row.trainer === 'Basic Energy' || isBasicNumber(row.number) ? 'Basic' : 'Special'} Energy` : (row.trainer ?? '');
  const [number = '', total] = keyOf(row) ? row.number.split(/\s*[/,]\s*/) : ['', setId];
  const card = officialInput({
    path: '', number, name: cleanName(row.name), set_total: total, hp: row.hp ?? undefined, types: row.type ? [row.type] : [], stage: row.stage ?? undefined, card_type: type,
    pokedex_number: row.dex ?? undefined, author: row.illustrator ? [row.illustrator] : [], attacks: row.attacks.map((name) => ({ name })), rarity: row.rarity ?? undefined,
  }, setId, 'id');
  return { ...card, path: row.image };
}

/** Та же ли карта под этим номером. Тренеров и энергию источники пишут по-разному («Fairy Charm {L}» и «Fairy Charm [Listrik]»): им хватает того, что HP нет у обоих. */
const isSame = (card: AtlasCardInput, row: ToploCard): boolean =>
  (!card.hp && !row.hp) || ((!card.hp || !row.hp || card.hp === row.hp) && (plain(card.name) === plain(row.name) || (row.dex !== null && card.dexIds.includes(row.dex)) || nameSimilarity(card.name, row.name) >= 0.75));

/**
 * Индонезийские карты toplo.id: секретные и промо, которых официальный сайт не показывает, а остальным — знак редкости и узоры. Где
 * источники расходятся в самой карте, верен сайт: у toplo местами текст стоит у соседнего номера.
 */
export function addToplo(drafts: readonly Draft[], draftFor: (code: string) => Draft, japan: readonly Draft[]): string[] {
  // Имя пишется так же, как на сайте: «Penelitian Profesor (Profesor Oak)», а не «[Profesor Oak]»
  const names = new Map([...Map.groupBy(drafts.flatMap(({ slots }) => slots.map(({ card }) => card.name)), plain)].map(([key, same]) => [key, mostCommon(same)!]));
  const log: string[] = [];
  const folder = join(source.root, 'toplo');
  for (const file of readdirSync(folder)) {
    const code = file.slice(0, -'.json'.length);
    const rows = JSON.parse(readFileSync(join(folder, file), 'utf8')) as ToploCard[];
    if (rows.length === 0) continue;
    const draft = draftFor(code);
    const { set } = draft;
    if (!/-P$/.test(code)) set.date = rows[0]!.date ?? set.date;
    if (!draft.slots.some(({ card }) => card.total)) set.total ??= mostCommon(rows.flatMap(({ number }) => /^\d+\/(\d+)$/.exec(number)?.[1] ?? [])) ?? null;
    // Под теми же номерами в Японии — те же карты: в сведениях toplo бывают ошибки
    const prints = japanesePrints(draft, japan);
    const added: string[] = [];
    const odd: string[] = [];
    const add = (row: ToploCard, more: Partial<AtlasCardInput> = {}, rarity: string | null = null) => {
      const card = toploInput(row, set.id);
      addSlot(draft, { card: { ...card, name: names.get(plain(card.name)) ?? card.name, ...more }, mark: rarity ?? row.rarity });
      added.push(keyOf(row) || row.number);
    };
    for (const [key, same] of Map.groupBy(rows, keyOf)) {
      if (!key) continue;
      const row = same.find(({ variant }) => variant === 'normal') ?? same[0]!;
      const variants = same.reduce((bits, { variant }) => bits | (variant === 'Holo' ? VARIANT_HOLO : MIRRORED.test(variant) ? VARIANT_REVERSE : 0), 0);
      const known = draft.numbers.get(key) ?? [];
      const slot = known.find(({ card }) => isSame(card, row));
      // Имя и номер те же, а HP — соседней карты: знак редкости и узор всё равно её
      const named = slot ?? known.find(({ card }) => plain(card.name) === plain(row.name));
      if (named) {
        named.mark = row.rarity;
        named.card.variants |= variants;
      }
      if (slot) {
        const { card } = slot;
        card.illustrator ??= artistName(row.illustrator);
        if (!(card.scans & SCAN_TCGDEX)) card.path ??= row.image;
      } else if (known.length > 0) odd.push(`${key} ${known[0]!.card.name} ≠ ${row.name}`);
      else {
        const print = prints.get(key)?.card;
        // У части секретных карт toplo не пишет ни HP, ни вида
        const isPrint = print && (print.hp === row.hp || (row.dex !== null && print.dexIds.includes(row.dex)) || plain(print.english) === plain(row.name));
        if (print && !isPrint) odd.push(`${key} ${row.name} ≠ ${print.english}`);
        const { english, hp, types, dexIds, category, kind, illustrator, attacksEnglish } = print ?? toploInput(row, set.id);
        add(row, { variants, ...(isPrint ? { english, hp, types, dexIds, category, kind, illustrator, attacksEnglish } : {}) }, isPrint ? prints.get(key)!.rarity : null);
      }
    }
    for (const row of rows.filter(({ number }) => UNNUMBERED.test(number))) add(row, { id: `al:${set.id}-.t${/\d+$/.exec(row.number)![0]}` });
    if (added.length > 0) log.push(`toplo ${code}: добавлено ${added.length}: ${ranges(added)}`);
    if (odd.length > 0) log.push(`toplo ${code}: другая карта у ${odd.length}: ${odd.join('; ')}`);
  }
  return log;
}

/**
 * Художник секретных карт: toplo местами пишет им художника обычной печати той же карты. Верный — у японской карты с тем же именем, HP
 * и редкостью из тех сетов, откуда остальные секретные карты. У сборных сетов художник уже взят по таблице (settleSecrets). Возвращает,
 * у кого он исправлен.
 */
export function settleArtists(drafts: readonly Draft[], japan: readonly Draft[]): string[] {
  const isSecret = ({ number, total }: AtlasCardInput) => Number(number) > Number(total ?? Infinity);
  const keyOf = ({ english, hp, rarity }: AtlasCardInput) => `${plain(english)}|${hp}|${rarity}`;
  const prints = Map.groupBy(japan.flatMap(({ set, slots }) => slots.filter(({ card }) => isSecret(card) && card.illustrator && card.rarity).map(({ card }) => ({ set, card }))), ({ card }) => keyOf(card));
  return drafts.filter(({ set }) => secretsOf(set.id).length === 0).flatMap(({ set, slots }) => {
    const rows = slots.filter(({ card, mark }) => mark && isSecret(card) && card.english).map(({ card }) => {
      const same = prints.get(keyOf(card)) ?? [];
      return { card, same, known: same.find((print) => plain(print.card.illustrator) === plain(card.illustrator)) };
    });
    const votes = Map.groupBy(rows.flatMap(({ known }) => known?.set ?? []), ({ id }) => id);
    return rows.flatMap(({ card, same, known }) => {
      const near = same.filter((print) => (votes.get(print.set.id)?.length ?? 0) >= 3);
      if (known || new Set(near.map((print) => print.card.illustrator)).size !== 1) return [];
      const log = `${set.id} ${card.number} ${card.english}: ${card.illustrator} → ${near[0]!.card.illustrator}`;
      card.illustrator = near[0]!.card.illustrator;
      return [log];
    });
  });
}
