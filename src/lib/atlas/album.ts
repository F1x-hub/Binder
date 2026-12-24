import { printedCode } from '@/lib/atlas/candidates';
import type { Atlas, AtlasCard } from '@/lib/atlas/format';
import { matchCard } from '@/lib/atlas/match';
import { NO_NUMBER, PRINTED_LIMITS, customCard, fingerprint, numberSlug, type NewCard, type OwnedCard, type PrintedCard } from '@/lib/collection';
import { albumDocId, baseDocId, safeId, type CardLanguage } from '@/lib/languages';
import { namesMatch, normalizeNumber } from '@/lib/matching';

/**
 * Карта списка в альбоме: под каким ID она ложится и какая карта списка стоит за записью альбома.
 *
 * Карта каталога лежит под своим ID, остальные — как напечатаны, «x-{язык}-{код сета}-{номер}» (customCard).
 * У трёх тысяч карт вне каталога такой ID общий с другой картой: у старых колод нет ни кода сета, ни номера,
 * у промо разных лет номера совпадают. Им в конец ID дописывается номер товара TCGplayer или отпечаток ID из
 * списка, иначе две разные карты легли бы в одну запись.
 */

const clip = (value: string | null, max: number) => (value ? value.slice(0, max) : null);

/** Что напечатано на карте списка, в пределах длины из правил Firestore. */
function printedOf(atlas: Atlas, card: AtlasCard): PrintedCard {
  return {
    name: card.name.slice(0, PRINTED_LIMITS.name),
    englishName: clip(card.english, PRINTED_LIMITS.englishName),
    number: clip(card.number, PRINTED_LIMITS.number) ?? NO_NUMBER,
    total: clip(card.total, PRINTED_LIMITS.total),
    setCode: clip(printedCode(atlas.lang, card), PRINTED_LIMITS.setCode),
  };
}

/** Карты списка по номеру из ID записи. Одинаковые ID бывают только у карт с одним номером: весь список разбирать незачем. */
const numbered = new WeakMap<Atlas, Map<string, number[]>>();

function sameNumber(atlas: Atlas, number: string): readonly number[] {
  let known = numbered.get(atlas);
  if (!known) {
    known = new Map();
    const slugs = new Map<string, number[]>();
    for (let i = 0; i < atlas.size; i++) {
      const written = atlas.numbers[i]!;
      let list = slugs.get(written);
      if (!list) {
        const key = written ? numberSlug(written.slice(0, PRINTED_LIMITS.number)) : NO_NUMBER;
        list = known.get(key) ?? [];
        known.set(key, list);
        slugs.set(written, list);
      }
      list.push(i);
    }
    numbered.set(atlas, known);
  }
  return known.get(number === NO_NUMBER ? NO_NUMBER : numberSlug(number)) ?? [];
}

/** ID записи по карте списка и карты списка по ID записи — для карт вне каталога с этим номером. */
type Ids = { docs: Map<number, string>; cards: Map<string, number>; bases: Map<string, number[]> };
const known = new WeakMap<readonly number[], Map<CardLanguage, Ids>>();

function idsOf(atlas: Atlas, lang: CardLanguage, number: string): Ids {
  const same = sameNumber(atlas, number);
  const languages = known.get(same) ?? new Map<CardLanguage, Ids>();
  known.set(same, languages);
  const made = languages.get(lang);
  if (made) return made;
  const bases = new Map<string, number[]>();
  for (const i of same) {
    if (atlas.sourceOf(i) === 'catalog') continue;
    const { docId } = customCard(lang, printedOf(atlas, atlas.card(i)));
    bases.set(docId, [...(bases.get(docId) ?? []), i]);
  }
  const docs = new Map<number, string>();
  const cards = new Map<string, number>();
  for (const [base, indexes] of bases) {
    for (const i of indexes) {
      const tail = indexes.length === 1 ? '' : `.${atlas.productOf(i) ?? fingerprint(atlas.idOf(i))}`;
      const docId = base.slice(0, 60 - tail.length) + tail;
      docs.set(i, docId);
      cards.set(docId, i);
    }
  }
  const ids = { docs, cards, bases };
  languages.set(lang, ids);
  return ids;
}

/** Запись для новой копии карты списка: язык — самой карты (французская лежит под английским ID с «_fr»). */
export function albumCard(atlas: Atlas, index: number, lang: CardLanguage): Pick<NewCard, 'docId' | 'setId' | 'lang' | 'printed'> {
  const card = atlas.card(index);
  if (card.source === 'catalog') return { docId: albumDocId(card.id, lang), setId: safeId(card.set.id), lang };
  const printed = printedOf(atlas, card);
  // У колоды без кода группа в альбоме — сама колода, а не общее «без сета»
  const setId = printed.setCode ? customCard(lang, printed).setId : safeId(card.set.id).slice(0, 40);
  return { docId: idsOf(atlas, lang, printed.number).docs.get(index)!, setId, lang, printed };
}

type Recorded = Pick<OwnedCard, 'docId' | 'cardId' | 'lang' | 'printed'>;

const located = new WeakMap<Atlas, Map<string, number>>();

/**
 * Карта списка по записи альбома; -1 — в списке её нет. Карту, добавленную как напечатана до появления списка,
 * находят её надписи: имя должно совпасть, а номер — сойтись вместе с числом карт или кодом сета.
 */
export function locate(atlas: Atlas, record: Recorded): number {
  if (record.cardId !== null) return atlas.find(record.cardId);
  const { printed, lang } = record;
  if (!printed) return -1;
  const docId = baseDocId(record.docId);
  const ids = idsOf(atlas, lang, printed.number);
  const own = ids.cards.get(docId);
  if (own !== undefined) return own;
  const memory = located.get(atlas) ?? new Map<string, number>();
  located.set(atlas, memory);
  const key = [docId, printed.name, printed.number, printed.total, printed.setCode].join('|');
  let index = memory.get(key);
  if (index === undefined) {
    index = byPrinted(atlas, printed, lang, ids.bases.get(docId));
    memory.set(key, index);
  }
  return index;
}

function byPrinted(atlas: Atlas, printed: PrintedCard, lang: CardLanguage, bases: readonly number[] = []): number {
  const { name, englishName, setCode } = printed;
  const number = printed.number === NO_NUMBER ? null : printed.number;
  const total = printed.total && normalizeNumber(printed.total);
  const code = setCode?.toLowerCase();
  const alike = sameNumber(atlas, printed.number).filter((index) => {
    const own = atlas.totalOf(index);
    const { id, code: short, limitless } = atlas.sets[atlas.setIndex[index]!]!;
    const confirmed = number && ((total && own && normalizeNumber(own) === total) || (code && [id, short, limitless].some((item) => item?.toLowerCase() === code)));
    if (!confirmed && !bases.includes(index)) return false;
    const english = atlas.englishOf(index);
    return namesMatch(name, atlas.nameOf(index)) >= 0.9 || Boolean(englishName && english && namesMatch(englishName, english) >= 0.9);
  });
  const own = alike.filter((index) => bases.includes(index));
  const same = own.length > 0 ? own : alike;
  if (same.length < 2) return same[0] ?? -1;
  // Подходят несколько: решают остальные надписи. Две карты подходят одинаково — какая в альбоме, не узнать
  const detected = { name, englishName, number, total: printed.total, setCode, language: lang, holo: null, box: null, confidence: 1 };
  const [first, second] = matchCard(atlas, detected, 12).filter((hit) => same.includes(hit.index));
  return first && (!second || first.score >= second.score * 5) ? first.index : -1;
}

/** Записи альбома по картам списка: у карты их бывает несколько (1-е издание и Unlimited, разные языки). */
export function recordsByCard<T extends Recorded>(atlas: Atlas, records: Iterable<T>): Map<number, T[]> {
  const result = new Map<number, T[]>();
  for (const record of records) {
    const index = locate(atlas, record);
    if (index >= 0) result.set(index, [...(result.get(index) ?? []), record]);
  }
  return result;
}

/** Копия ложится к той же карте, даже если та записана под прежним ID. */
export function underKnownId(atlas: Atlas, index: number, card: NewCard, owned: Iterable<OwnedCard>): NewCard {
  for (const record of owned) {
    if (record.lang === card.lang && record.printed && locate(atlas, record) === index) return { ...card, docId: baseDocId(record.docId) };
  }
  return card;
}
