import type { Atlas, AtlasSet } from '@/lib/atlas/format';
import type { TcgdexLanguage } from '@/lib/languages';
import { normalizeNumber, similarity } from '@/lib/matching';
import { setSearchNames, type SetRef } from '@/lib/set-names';
import { heardIn, isCyrillic, type Heard } from '@/lib/sounds';

/**
 * Поиск по словам в списке всех карт (src/lib/atlas): имя, напечатанное или английское, номер и сет в любом
 * порядке — «Espeon ex 028/30th-P», «ピカチュウ SV2a», «Surging Sparks 57». Русские слова ищутся на слух:
 * «пикачу 149» — это Pikachu. Если по запросу не нашлось ничего, слова с опечаткой заменяются похожими, а номер
 * становится пожеланием. Без сети.
 */

/** Сет списка для показа имени (src/lib/set-names.ts). Колоды из каталога TCGplayer названы по-английски. */
export function atlasSetRef(lang: TcgdexLanguage, set: Pick<AtlasSet, 'id' | 'name' | 'english'>): SetRef {
  return { catalog: /^tp\d+$/.test(set.id) ? 'en' : lang, lang, setId: set.id, setName: set.name, setEnglish: set.english };
}

/**
 * Строка для поиска: без регистра, диакритики и знаков, хирагана — катаканой. Слова остаются словами:
 * «Ho-Oh» — «ho oh», «Farfetch’d» — «farfetchd».
 */
export function fold(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f'’.]/g, '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u3041-\u3096]/g, (char) => String.fromCharCode(char.charCodeAt(0) + 0x60))
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Слово запроса. Из одних цифр — номер карты или сет, который так и зовётся («151»), «028/30th-P» — номер и то, что после дроби. */
type Term = { text: string; number: string | null; total: string | null; digits: boolean };

export function queryTerms(query: string): Term[] {
  return query
    .trim()
    .split(/\s+/)
    .flatMap((word): Term[] => {
      const line = /^#?([A-Za-z]{0,5}\d{1,4}[A-Za-z]?)(?:\/([\w-]+))?$/.exec(word.normalize('NFKC'));
      if (line) {
        const digits = Boolean(line[2]) || /^\d+$/.test(line[1]!);
        return [{ text: fold(line[1]!), number: normalizeNumber(line[1]!), total: line[2] ? normalizeNumber(line[2]) : null, digits }];
      }
      return fold(word)
        .split(' ')
        .filter(Boolean)
        .map((text) => ({ text, number: null, total: null, digits: false }));
    });
}

type Index = {
  /** Имена словаря списка: напечатанное и английское через «|» */
  names: string[];
  sets: string[];
  codes: string[][];
  numbers: string[];
  /** Слова английских имён */
  words: Set<string>;
};
const indexes = new WeakMap<Atlas, Index>();

function indexOf(atlas: Atlas): Index {
  const known = indexes.get(atlas);
  if (known) return known;
  const { cards, dict } = atlas.data;
  // Одно напечатанное имя карты разных лет зовут по-разному: «Rocket's Moltres ex» и «Team Rocket's Moltres ex»
  const english = dict.names.map((_, at) => new Set(dict.namesEnglish[at] ? [dict.english[dict.namesEnglish[at]! - 1]!] : []));
  cards.english.forEach((own, i) => own > 0 && english[cards.name[i]! - 1]?.add(dict.english[own - 1]!));
  const index: Index = {
    names: dict.names.map((name, at) => [...new Set([name, ...english[at]!].map(fold))].join('|')),
    sets: atlas.sets.map((set) => setSearchNames(atlasSetRef(atlas.lang, set)).map(fold).join('|')),
    codes: atlas.sets.map((set) => [set.id, set.code, set.limitless].filter((code): code is string => Boolean(code)).map(fold)),
    numbers: atlas.numbers.map(normalizeNumber),
    words: new Set(dict.english.flatMap((name) => fold(name).split(' '))),
  };
  indexes.set(atlas, index);
  return index;
}

/** Как слово встретилось в тексте: 0 — никак, 1 — внутри слова, 2 — с начала слова, 3 — словом целиком. */
function place(text: string, word: string): number {
  let best = 0;
  for (let at = text.indexOf(word); at >= 0 && best < 3; at = text.indexOf(word, at + 1)) {
    const start = at === 0 || text[at - 1] === ' ' || text[at - 1] === '|';
    const after = text[at + word.length];
    best = Math.max(best, !start ? 1 : after === undefined || after === ' ' || after === '|' ? 3 : 2);
  }
  return best;
}

/**
 * Как поняты слова запроса, которых нет в списках: русские — на слух, а с misspelled ещё и опечатки — по ближайшим
 * словам. Сравнивать надо со всеми списками сразу: имени, которого нет в одном, там найдётся лишь похожее.
 */
export type HeardWords = ReadonlyMap<string, readonly Heard[]>;

export function heardWords(lists: readonly Atlas[], query: string, misspelled = false): HeardWords {
  const words = queryTerms(query).flatMap(({ text, number }) => (number === null ? [text] : []));
  const spoken = words.filter(isCyrillic);
  const english = new Set(spoken.length > 0 ? lists.flatMap((atlas) => [...indexOf(atlas).words]) : []);
  const heard = new Map(spoken.map((word) => [word, heardIn(word, english)]));
  if (misspelled && words.length > spoken.length) {
    const known = [...new Set(lists.flatMap(wordsOf))];
    for (const word of words) if (!heard.has(word) && !known.some((other) => other.includes(word))) heard.set(word, closest(word, known));
  }
  return heard;
}

/** Все слова имён и сетов списка. У «メガゲンガーex» — и имя без «ex»: с ним сравнивается имя, написанное отдельно. */
const wordsOf = (atlas: Atlas): string[] => {
  const { names, sets } = indexOf(atlas);
  return [...names, ...sets].flatMap((text) => text.split(/[ |]/)).flatMap((word) => [word, word.replace(/(?<=[^\x00-\x7f])[a-z]+$/, '')]);
};

/** Меньше — уже другое слово: две ошибки на пять букв. */
const ALIKE = 0.6;

/** Слова, похожие на слово с опечаткой: лучшее и такие же. Переставленные буквы — одна ошибка: «pikahcu» — pikachu. */
function closest(typed: string, words: readonly string[]): Heard[] {
  const swapped = Array.from(typed.slice(1), (letter, at) => typed.slice(0, at) + letter + typed[at] + typed.slice(at + 2));
  const alike = words.flatMap((word) => {
    const plain = similarity(typed, word, ALIKE);
    if (plain === 0) return [];
    const once = 1 / Math.max(typed.length, word.length);
    return [{ word, score: Math.max(plain, ...swapped.map((other) => similarity(other, word, ALIKE) - once)) }];
  });
  const best = Math.max(...alike.map(({ score }) => score));
  return alike.filter(({ score }) => score === best).map(({ word }) => ({ word, whole: true }));
}

/** Тот же запрос по-английски: вместо русских слов — услышанные в них. Слово, в котором ничего не услышалось, остаётся. */
export function inEnglish(lists: readonly Atlas[], query: string): string {
  if (!isCyrillic(query)) return query;
  const heard = heardWords(lists, query);
  return query
    .split(/\s+/)
    .map((word) => (isCyrillic(word) ? fold(word).split(' ').map((part) => heard.get(part)?.[0]?.word ?? part).join(' ') : word))
    .join(' ');
}

export type CardHit = { atlas: Atlas; index: number; score: number };

/** Насколько важнее совпавший номер и имя, чем имя сета: по «Sparks 57» нужна карта 57, а не весь сет. */
const NAME = [0, 2, 4, 5];
const SET = [0, 0, 2, 3];
const NUMBER = [0, 6, 7];

/**
 * Карты списка, у которых нашлось каждое слово запроса: лучшие первыми, при равенстве — из новых сетов.
 * loose — номер не обязателен, он только поднимает карту выше: в нём могла быть ошибка.
 */
export function findCards(atlas: Atlas, query: string, heard = heardWords([atlas], query), loose = false): CardHit[] {
  const terms = queryTerms(query);
  if (terms.length === 0) return [];
  const index = indexOf(atlas);
  const { cards } = atlas.data;
  const whole = terms.filter((term) => !term.digits).map(({ text }) => heard.get(text)?.[0]?.word ?? text).join(' ');
  const named = (name: string, { text }: Term) =>
    (heard.get(text) ?? []).reduce((best, { word, whole: said }) => Math.max(best, Math.min(place(name, word), said ? 3 : 2)), place(name, text));
  const asked = terms.map((term) => ({
    term,
    names: Uint8Array.from(index.names, (name) => (term.digits ? 0 : NAME[named(name, term)]!)),
    sets: Uint8Array.from(index.sets, (name, at) => {
      if (term.digits) return term.total === null && place(name, term.text) === 3 ? 1 : 0;
      return index.codes[at]!.includes(term.text) ? 4 : SET[loose ? named(name, term) : place(name, term.text)]!;
    }),
  }));
  const exact = whole ? index.names.map((name) => name.split('|').includes(whole)) : null;
  const hits: CardHit[] = [];
  for (let i = 0; i < atlas.size; i++) {
    const name = cards.name[i]! - 1;
    const set = atlas.setIndex[i]!;
    let score = 0;
    for (const { term, names, sets } of asked) {
      const own = term.number !== null && term.number === index.numbers[i] ? NUMBER[sameTotal(term.total, atlas.totalOf(i))]! || (loose ? 3 : 0) : 0;
      const value = Math.max(name >= 0 ? names[name]! : 0, sets[set]!, own);
      if (value === 0 && !(loose && term.number !== null)) {
        score = 0;
        break;
      }
      score += value;
    }
    if (score > 0) hits.push({ atlas, index: i, score: score + (exact?.[name] ? 4 : 0) });
  }
  return hits.sort(byScore);
}

const byScore = (a: CardHit, b: CardHit) => {
  if (b.score !== a.score) return b.score - a.score;
  const [first, second] = [a.atlas.sets[a.atlas.setIndex[a.index]!]!, b.atlas.sets[b.atlas.setIndex[b.index]!]!];
  return newerFirst(first.date, second.date) || a.index - b.index;
};

const newerFirst = (a: string | null, b: string | null) => ((a ?? '') < (b ?? '') ? 1 : (a ?? '') > (b ?? '') ? -1 : 0);

/** Число после дроби: 0 — другое, 1 — его нет в запросе или у карты, 2 — то же. «028/30» сходится с «30th-P»: код промо не дописывают. */
function sameTotal(asked: string | null, total: string | null): 0 | 1 | 2 {
  if (asked === null || total === null) return 1;
  const own = normalizeNumber(total);
  return own === asked || (!/^\d+$/.test(own) && own.startsWith(asked)) ? 2 : 0;
}

export type SetHit = { atlas: Atlas; set: AtlasSet; /** Запрос — ровно код сета: «SV2a» */ exact: boolean };

/** Сеты, в имени или коде которых есть каждое слово запроса, новые первыми. */
export function findSets(atlas: Atlas, query: string, heard: HeardWords = new Map()): SetHit[] {
  const words = fold(query).split(' ').filter(Boolean);
  if (words.length === 0) return [];
  const { sets, codes } = indexOf(atlas);
  const code = words.join(' ');
  return atlas.sets
    .filter(({ index }) => {
      const text = [sets[index], ...codes[index]!].join('|');
      return words.every((word) => place(text, word) >= (word.length > 1 ? 2 : 3) || heard.get(word)?.some((other) => place(text, other.word) === 3));
    })
    .map((set) => ({ atlas, set, exact: codes[set.index]!.includes(code) }))
    .sort(bySet);
}

const bySet = (a: SetHit, b: SetHit) => Number(b.exact) - Number(a.exact) || newerFirst(a.set.date, b.set.date);

/** similar — целиком не подошла ни одна карта, и это похожие: в запросе, наверное, опечатка. */
export type Found = { cards: CardHit[]; sets: SetHit[]; similar: boolean };

/** Поиск сразу по нескольким спискам. */
export function searchLists(lists: readonly Atlas[], query: string, similar = false): Found {
  const heard = heardWords(lists, query, similar);
  const cards = lists.flatMap((atlas) => findCards(atlas, query, heard, similar)).sort(byScore);
  const sets = lists.flatMap((atlas) => findSets(atlas, query, heard)).sort(bySet);
  return cards.length > 0 || sets.length > 0 || similar ? { cards, sets, similar } : searchLists(lists, query, true);
}
