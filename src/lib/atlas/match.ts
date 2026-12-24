import { ATLAS_SOURCES, type Atlas, type AtlasSource } from '@/lib/atlas/format';
import { NAME_FLOOR, keysMatch, nameKey, normalizeNumber, scriptOf, similarity, simplify, type DetectedCard, type NameKey } from '@/lib/matching';

/**
 * Поиск прочитанной карты по списку всех карт языка. Каждая надпись — свидетельство: сколько раз из ста модель
 * прочитала бы именно это, будь на фото эта карта. Свидетельства перемножаются, и оценка карты — её доля среди
 * всех карт списка и «такой карты в списке нет». Одно неверно прочитанное поле поэтому карту не прячет: номер
 * 030/044 вместо 028/30th-P перевешивают имя, HP и атаки.
 *
 * Вероятности — из записанных чтений (tests/fixtures/scan, 414 карт со страниц биндера): HP на вырезке верен
 * всегда (413 из 413), имя — в 95 % случаев, тип — в 91 %, хотя бы одна атака — в 91 %, а строка с номером
 * целиком — только в трети. На общем фото номер верен в 8 % случаев.
 */
export type AtlasHit = {
  index: number;
  /** Вероятность, что на фото эта карта, от 0 до 1 */
  score: number;
  /** Похожесть имени от 0 до 1, лучшая из напечатанного и английского */
  name: number;
  /** Номер прочитан хотя бы одним проходом и вместе с числом карт или кодом сета указывает на эту карту */
  confirmed: boolean;
  /** HP на карте другой: false; true — тот же, null — сравнить нечего */
  hp: boolean | null;
  type: boolean | null;
  attacks: boolean | null;
};

/**
 * Строка с номером, как её прочитал один проход. group — строки с общим номером или числом карт: второй проход
 * повторил чтение первого, и дважды за одно и то же карта не поощряется.
 */
type Line = { number: string; digits: string; total: string | null; code: string | null; trust: Trust; group: number };

/**
 * Насколько верить строке: full — прочитана верно, digit — верно всё, кроме одной цифры номера, number —
 * верен только номер, recalled — модель не прочитала, а вспомнила строку другой печати этого покемона
 * (Charmander из промо — «004/165», как в сете 151).
 */
type Trust = { full: number; digit: number; number: number; recalled: number };
const CLEAR: Trust = { full: 0.55, digit: 0.25, number: 0.1, recalled: 0.05 };
const FAIR: Trust = { full: 0.35, digit: 0.15, number: 0.2, recalled: 0.15 };
const POOR: Trust = { full: 0.12, digit: 0.05, number: 0.07, recalled: 0.4 };
const trustOf = (confidence: number): Trust => (confidence >= 0.8 ? CLEAR : confidence >= 0.6 ? FAIR : POOR);

/** Случайная строка: номер и число карт чужие. */
const LINE_NOISE = 3e-5;
/** Доля карт, которых в списке ещё нет: свежие сеты и редкие промо. */
const UNLISTED = 0.02;
/** Сколько разных строк бывает у карт, которых в списке нет. */
const UNLISTED_LINES = 3000;

/**
 * Насколько карта обычна до чтения. Японские карты из TCGplayer — отдельные печати (старые колоды и промо), а
 * у английских (колоды чемпионатов, Prize Pack, карты с печатью магазина) тот же номер и рисунок, что у обычной:
 * без причины они первыми не бывают.
 */
const PRIOR: Record<AtlasSource, number> = { catalog: 1, limitless: 1, tcgplayer: 1, list: 0.7 };
const REPRINT_PRIOR = 0.04;

/** Имена и номера списка, приготовленные к сравнению; считаются один раз на язык. */
type Index = {
  names: NameKey[];
  english: Array<NameKey | null>;
  /** Разные номера и числа карт списка; у карты — место её номера и числа среди них */
  numbers: string[];
  numberAt: Uint32Array;
  totals: string[];
  totalAt: Uint32Array;
  /** Чем называют сет: ID, сокращение, код Limitless */
  codes: Array<ReadonlySet<string>>;
  /** Карты, на которых напечатан другой номер, чем в каталоге: «4/102» у «CC002» из Celebrations */
  printed: Map<number, [number: string, total: string]>;
  pokemon: boolean[];
  priors: number[];
  attacks: Map<number, string[]>;
  artists: Map<number, string>;
};
const indexes = new WeakMap<Atlas, Index>();

const bareTotal = (total: string | null) => (total === null ? '' : normalizeNumber(total));

/** Разные строки по порядку появления и место каждой карты среди них. */
function places(size: number, valueOf: (index: number) => string): { values: string[]; at: Uint32Array } {
  const values: string[] = [];
  const known = new Map<string, number>();
  const at = new Uint32Array(size);
  for (let i = 0; i < size; i++) {
    const value = valueOf(i);
    let place = known.get(value);
    if (place === undefined) {
      place = values.push(value) - 1;
      known.set(value, place);
    }
    at[i] = place;
  }
  return { values, at };
}

function indexOf(atlas: Atlas): Index {
  const known = indexes.get(atlas);
  if (known) return known;
  const { dict, cards } = atlas.data;
  const numbers = places(atlas.size, (i) => normalizeNumber(atlas.numbers[i]!));
  const totals = places(atlas.size, (i) => bareTotal(atlas.totalOf(i)));
  const index: Index = {
    names: dict.names.map(nameKey),
    english: dict.namesEnglish.map((at) => (at ? nameKey(dict.english[at - 1]!) : null)),
    numbers: numbers.values,
    numberAt: numbers.at,
    totals: totals.values,
    totalAt: totals.at,
    codes: atlas.sets.map((set) => new Set([set.id, set.code, set.limitless, set.total].map(plainCode).filter(Boolean))),
    printed: new Map(
      Object.entries(cards.printed).map(([i, line]) => {
        const [number, total] = line.split('/');
        return [Number(i), [normalizeNumber(number!), bareTotal(total ?? null)]];
      }),
    ),
    pokemon: dict.kinds.map((kind) => kind.startsWith('Pokemon')),
    priors: ATLAS_SOURCES.map((source) => (source === 'tcgplayer' && atlas.lang === 'en' ? REPRINT_PRIOR : PRIOR[source])),
    attacks: new Map(),
    artists: new Map(),
  };
  indexes.set(atlas, index);
  return index;
}

/** Приготовить список к поиску заранее, пока модель читает фото: первый поиск тогда такой же быстрый, как остальные. */
export function warmUp(atlas: Atlas): void {
  indexOf(atlas);
}

function nameWeight(similarity: number): number {
  if (similarity >= 0.995) return 1;
  if (similarity >= 0.9) return 0.3;
  if (similarity >= 0.8) return 0.06;
  if (similarity >= 0.65) return 0.01;
  if (similarity >= NAME_FLOOR) return 0.001;
  return 3e-5;
}

/** Одно чтение карты: имя, его перевод и номер вида в покедексе. Второе (alt) — если проходы назвали карту по-разному. */
type Reading = { name: NameKey | null; english: NameKey | null; dex: number | null; weight: number };

function readingOf(card: Omit<DetectedCard, 'box' | 'alt'>, lang: string, weight: number): Reading {
  const own = card.language === lang || card.language === 'other';
  const latin = scriptOf(card.name) === 'latin' ? card.name : null;
  const english = card.englishName ?? latin;
  // Французское имя с английским списком не сравнивается: для него есть перевод
  return { name: own ? nameKey(card.name) : null, english: english ? nameKey(english) : null, dex: card.dexId ?? null, weight };
}

/** Число карт с карты: «086/086» — разбор дроби моделью, «30» — начало «30th-P». */
function cleanTotal(total: string | null): string | null {
  const last = total?.split('/').pop()?.trim();
  return last ? normalizeNumber(last) : null;
}

function sameTotal(read: string, card: string): boolean {
  return read === card || (read.length >= 2 && card.startsWith(read) && !/^\d/.test(card.slice(read.length)));
}

/** Номера одной длины, где отличается одна цифра: «068» и «088». */
function oneDigitOff(a: string, b: string): boolean {
  if (a.length !== b.length || a === b) return false;
  let off = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && ++off > 1) return false;
  return true;
}

const digitsOf = (value: string) => value.replace(/^\D+0*/, '');
const plainCode = (code: string | null | undefined) => (code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

function linesOf(card: DetectedCard): Line[] {
  const lines: Line[] = [];
  const add = (read: { number: string | null; total: string | null; setCode: string | null } | null | undefined, trust: Trust) => {
    if (!read?.number) return;
    const number = normalizeNumber(read.number);
    const total = cleanTotal(read.total);
    const code = plainCode(read.setCode);
    if (lines.some((line) => line.number === number && line.total === total)) return;
    const alike = lines.find((line) => line.number === number || (total !== null && line.total === total));
    const group = alike?.group ?? Math.max(-1, ...lines.map((line) => line.group)) + 1;
    lines.push({ number, digits: digitsOf(number), total, code: code && code !== 'PROMO' ? code : null, trust, group });
  };
  add(card, trustOf(card.confidence));
  add(card.alt, POOR);
  add(card.otherLine, POOR);
  return lines;
}

/** Как прочитанный номер (или число карт) относится к номеру карты. */
const OTHER = 0;
const NEAR = 1; // отличается одна цифра
const SAME = 2;
const UNKNOWN = 3; // число карт не прочитано или его нет в списке

/** «020» на карте с номером «SWSH020»: буквы напечатаны отдельно. */
function numberFit(line: Line, number: string): number {
  if (number === line.number) return SAME;
  if (line.digits !== '' && /^\D/.test(number) !== /^\D/.test(line.number) && digitsOf(number) === line.digits) return SAME;
  return oneDigitOff(number, line.number) ? NEAR : OTHER;
}

function totalFit(line: Line, total: string): number {
  if (line.total === null || total === '') return UNKNOWN;
  if (sameTotal(line.total, total)) return SAME;
  return oneDigitOff(line.total, total) ? NEAR : OTHER;
}

/** Вероятность прочитать такую строку с этой карты; code — сходится ли код сета (1), не прочитан (0.6) или чужой (0.25). */
function lineLike(trust: Trust, number: number, total: number, code: number): number {
  if (number === SAME) {
    if (total === SAME) return trust.full * code;
    if (total === UNKNOWN) return trust.full * 0.4 * code;
    if (code === 1) return trust.number * 0.3;
    return total === NEAR ? trust.number * 0.1 : trust.number / 60;
  }
  if (total === SAME) return number === NEAR ? (trust.digit / 27) * code : 5e-4 * code;
  if (total === UNKNOWN && code === 1 && number === NEAR) return trust.digit / 60;
  return LINE_NOISE;
}

/** Указывает ли строка на эту карту: номер тот же и вместе с ним сошлось число карт или код сета. */
const isExact = (line: Line, number: number, total: number, code: number): boolean =>
  number === SAME && (total === SAME || code === 1 || (total === UNKNOWN && line.code === null));

/** Сколько карт дочитывать подробно (атаки, художник): остальные уже отстали на порядки. */
const REFINED = 400;

export function matchCard(atlas: Atlas, card: DetectedCard, limit = 60): AtlasHit[] {
  const { data, size, sets, setIndex } = atlas;
  const { cards, dict } = data;
  const index = indexOf(atlas);

  // Имена: их в словаре в пять раз меньше, чем карт
  const readings = [readingOf(card, atlas.lang, 1), ...(card.alt ? [readingOf(card.alt, atlas.lang, 0.5)] : [])];
  const nameLike = new Float64Array(dict.names.length + 1);
  const nameSame = new Float64Array(dict.names.length + 1);
  for (let at = 0; at < dict.names.length; at++) {
    const known = index.names[at]!;
    const translation = index.english[at]!;
    let like = 3e-5;
    let same = 0;
    for (const reading of readings) {
      const printed = reading.name ? keysMatch(reading.name, known, NAME_FLOOR) : 0;
      const translated = reading.english && translation ? keysMatch(reading.english, translation, NAME_FLOOR) : 0;
      // δ на карте модель часто не видит, а выдумывает редко
      const hidden = known.delta && !(reading.name ?? reading.english)?.delta;
      const own = hidden && printed >= 0.75 ? 1 : printed;
      const other = hidden && translated >= 0.75 ? 1 : translated;
      const dex = reading.dex !== null && dexMatches(dict.namesDex[at]!, reading.dex);
      const value = Math.max(reading.name ? nameWeight(own) : 0, nameWeight(other) * (reading.name ? 0.2 : 1), dex ? (reading.name ? 0.02 : 0.1) : 0) * (hidden ? 0.7 : 1);
      like = Math.max(like, value * reading.weight);
      same = Math.max(same, own, other, dex ? 0.8 : 0);
    }
    nameLike[at + 1] = like;
    nameSame[at + 1] = same;
  }

  const read = { hp: card.hp ?? null, type: card.type ?? null };
  const typeLike = Float64Array.from([0.5, ...dict.types.map((types) => (read.type === null ? 0.5 : types.split(',').includes(read.type) ? 1 : 0.1))]);
  if (read.type === null) typeLike.fill(1);

  // Строки с номером: с каждым разным номером и числом карт они сверяются один раз, а не у каждой карты
  const lines = linesOf(card);
  const fits = lines.map((line) => ({
    line,
    numbers: Uint8Array.from(index.numbers, (number) => numberFit(line, number)),
    totals: Uint8Array.from(index.totals, (total) => totalFit(line, total)),
    codes: Float64Array.from(sets, (set) => (line.code === null ? 0.6 : index.codes[set.index]!.has(line.code) ? 1 : 0.25)),
    recalled: 0,
  }));
  // Строка целиком чужая: модель вспомнила другую печать того же покемона — вместе с её кодом сета
  let prints = 0;
  for (let i = 0; i < size; i++) {
    if (nameLike[cards.name[i]!]! < 0.05) continue;
    prints++;
    for (const fit of fits) {
      const { line } = fit;
      if (index.numbers[index.numberAt[i]!] !== line.number || (line.total !== null && fit.totals[index.totalAt[i]!] !== SAME)) continue;
      fit.recalled = Math.max(fit.recalled, line.trust.recalled * fit.codes[setIndex[i]!]!);
    }
  }
  for (const fit of fits) fit.recalled /= Math.max(prints, 3);

  const scores = new Float64Array(size);
  const confirmed = new Uint8Array(size);
  const groups = new Float64Array(Math.max(0, ...lines.map((line) => line.group + 1)));
  for (let i = 0; i < size; i++) {
    const name = nameLike[cards.name[i]!]!;
    const kind = cards.kind[i]!;
    const pokemon = kind !== 0 && index.pokemon[kind - 1]!;
    const hp = cards.hp[i]!;
    let like = name * typeLike[cards.type[i]!]!;
    if (read.hp !== null) like *= hp === read.hp ? 1 : hp !== 0 ? 0.001 : pokemon ? 0.05 : 0.002;
    else if (pokemon) like *= 0.05;
    like *= index.priors[cards.source[i]!]!;
    groups.fill(0);
    for (const { line, numbers, totals, codes, recalled } of fits) {
      const number = numbers[index.numberAt[i]!]!;
      const total = totals[index.totalAt[i]!]!;
      const code = codes[setIndex[i]!]!;
      let value = lineLike(line.trust, number, total, code);
      if (isExact(line, number, total, code)) confirmed[i] = 1;
      const other = index.printed.size > 0 ? index.printed.get(i) : undefined;
      if (other) {
        const [otherNumber, otherTotal] = [numberFit(line, other[0]), totalFit(line, other[1])];
        value = Math.max(value, lineLike(line.trust, otherNumber, otherTotal, code));
        if (isExact(line, otherNumber, otherTotal, code)) confirmed[i] = 1;
      }
      groups[line.group] = Math.max(groups[line.group]!, value, name >= 0.05 ? recalled : 0);
    }
    for (let group = 0; group < groups.length; group++) like *= groups[group]!;
    scores[i] = like;
  }

  const top = topIndexes(scores, REFINED);
  const attacks = attackMatcher(card, dict.attacks, index.attacks);
  const artist = card.illustrator ? simplify(card.illustrator) : null;
  const artistLike = (at: number): number => {
    if (artist === null) return 1;
    if (at === 0) return 0.5;
    let name = index.artists.get(at);
    if (name === undefined) index.artists.set(at, (name = simplify(dict.illustrators[at - 1]!)));
    return similarity(artist, name, 0.75) > 0 ? 1 : 0.05;
  };
  // Первая строка группы — из самого надёжного прохода
  const unlisted = lines.reduce(
    (like, line, l) => (lines.findIndex((other) => other.group === line.group) === l ? like * (line.trust.full / UNLISTED_LINES) : like),
    UNLISTED,
  );
  let sum = unlisted;
  const hits = top.map((i) => {
    const agree = attacks(cards.attacks[i]!, cards.attacksEnglish[i]!);
    const like = scores[i]! * (agree === null ? 0.6 : 0.08 + 0.92 * agree) * artistLike(cards.illustrator[i]!);
    sum += like;
    const hp = cards.hp[i]!;
    const types = cards.type[i] ? dict.types[cards.type[i]! - 1]!.split(',') : null;
    return {
      index: i,
      score: like,
      name: nameSame[cards.name[i]!]!,
      confirmed: confirmed[i] === 1,
      hp: read.hp !== null && hp !== 0 ? hp === read.hp : null,
      type: read.type !== null && types ? types.includes(read.type) : null,
      attacks: agree === null ? null : agree > 0,
    };
  });
  for (const hit of hits) hit.score /= sum;
  return hits.sort((a, b) => b.score - a.score || b.index - a.index).slice(0, limit);
}

const dexMatches = (known: number | number[], read: number) => (Array.isArray(known) ? known.includes(read) : known === read);

/** Места наибольших оценок: сортировать все 28 тысяч ради четырёхсот незачем. */
function topIndexes(scores: Float64Array, count: number): number[] {
  const floor = Float64Array.from(scores).sort()[Math.max(0, scores.length - count)]!;
  const above: number[] = [];
  const equal: number[] = [];
  for (let i = 0; i < scores.length; i++) {
    if (scores[i]! > floor) above.push(i);
    else if (scores[i] === floor && equal.length < count) equal.push(i);
  }
  return [...above, ...equal.slice(0, count - above.length)];
}

/** Доля совпавших атак: 1 — все прочитанные есть у печати, 0 — ни одной, null — сравнить нечего. */
function attackMatcher(card: DetectedCard, lists: readonly string[], known: Map<number, string[]>): (own: number, english: number) => number | null {
  const read = (card.attacks ?? []).map((attack) => [attack.name, attack.englishName].filter((name): name is string => Boolean(name)).map(simplify));
  const memo = new Map<number, number>();
  const share = (at: number): number => {
    let value = memo.get(at);
    if (value === undefined) {
      let names = known.get(at);
      if (!names) known.set(at, (names = lists[at - 1]!.split('\n').map(simplify)));
      const found = read.filter((ours) => ours.some((name) => names.some((other) => similarity(name, other, 0.75) > 0))).length;
      value = found / Math.max(read.length, Math.min(names.length, 2));
      memo.set(at, value);
    }
    return value;
  };
  return (own, english) => (read.length === 0 || (own === 0 && english === 0) ? null : Math.max(own ? share(own) : 0, english ? share(english) : 0));
}
