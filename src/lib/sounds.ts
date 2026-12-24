/**
 * Имя покемона, записанное по-русски: «пикачу», «бульбазавр», «гардевуар». Русских имён нет ни в одной базе карт, но
 * они почти всегда — английское имя на слух, поэтому слова сравниваются по звучанию: согласные должны совпасть, а
 * гласные пишут кто как.
 */

/** Слова, которые на картах переводят, а не пишут на слух. */
const TRANSLATED: Record<string, string> = {
  ех: 'ex', гх: 'gx', мистер: 'mr', тренер: 'trainer', профессор: 'professor', команда: 'team', ракета: 'rocket', энергия: 'energy', базовая: 'basic',
  огонь: 'fire', огненная: 'fire', вода: 'water', водная: 'water', трава: 'grass', травяная: 'grass', молния: 'lightning', психика: 'psychic',
  психическая: 'psychic', боевая: 'fighting', тьма: 'darkness', темная: 'darkness', металл: 'metal', металлическая: 'metal', фея: 'fairy', дракон: 'dragon',
};

const CYRILLIC: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'io', ж: 'J', з: 'z', и: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p',
  р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'C', ш: 'S', щ: 'S', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'iu', я: 'ia',
};

/** Как английские буквы читаются: по порядку, длинные сочетания раньше коротких. */
const LATIN: readonly (readonly [RegExp, string])[] = [
  [/^arceus/, 'arkeus'], [/saur$/, 'zavr'], [/two$/, 'tu'], [/s(?=ion)/, 'J'], [/tch|ch/g, 'C'], [/sch|sh/g, 'S'], [/ph/g, 'f'], [/th/g, 't'], [/ght/g, 't'], [/gh/g, 'g'], [/ck/g, 'k'], [/qu/g, 'kv'], [/q/g, 'k'], [/x/g, 'ks'],
  [/dg/g, 'J'], [/j/g, 'J'], [/c(?=[eiy])/g, 's'], [/c/g, 'k'], [/ee|ea/g, 'i'], [/oo/g, 'u'], [/ew(?![aeiou])/g, 'iu'], [/([ao])w(?![aeiou])/g, '$1u'], [/w/g, 'v'],
  [/(?<=[aeiouy].*[^aeiouy])e$/, ''], [/y/g, 'i'],
];

/** Согласные, которые путают на слух или при записи: Geodude — «Джеодуд», Archeops — «Аркеопс». */
const CLOSE = ['gJh', 'kCh', 'sz', 'td', 'vfb', 'SsC', 'Jz'];

export const isCyrillic = (text: string) => /[а-яё]/i.test(text);

/** Слово звуками: согласные по одной, гласные подряд — одним куском. */
function soundsOf(word: string): string[] {
  const text = isCyrillic(word)
    ? word.toLowerCase().replaceAll('дж', 'ж').replace(/./gu, (char) => CYRILLIC[char] ?? char)
    : LATIN.reduce((value, [from, to]) => value.replace(from, to), word.toLowerCase());
  return text.replace(/([^aeiou])\1+/g, '$1').match(/[aeiou]+|./g) ?? [];
}

const isVowel = (sound: string) => /^[aeiou]/.test(sound);
const weight = (sound: string) => (isVowel(sound) || sound === 'h' ? 0.4 : 1);

function change(a: string, b: string): number {
  if (a === b) return 0;
  if (isVowel(a) !== isVowel(b)) return 2;
  if (isVowel(a)) return [...a].some((letter) => b.includes(letter)) ? 0.1 : 0.25;
  return CLOSE.some((group) => group.includes(a) && group.includes(b)) ? 0.5 : 1.4;
}

type Sounds = { list: readonly string[]; size: number };
const known = new Map<string, Sounds>();

function hear(word: string): Sounds {
  let sounds = known.get(word);
  if (!sounds) {
    const list = soundsOf(word);
    known.set(word, (sounds = { list, size: list.reduce((sum, sound) => sum + weight(sound), 0) }));
  }
  return sounds;
}

/** Насколько слово похоже на другое целиком и на его начало: 1 — звучат одинаково. */
export function compareSounds(word: string, other: string): { whole: number; start: number } {
  const [a, b] = [hear(word), hear(other)];
  let row = [0];
  for (const sound of b.list) row.push(row.at(-1)! + weight(sound));
  for (const sound of a.list) {
    const next = [row[0]! + weight(sound)];
    for (let at = 0; at < b.list.length; at++) {
      const there = b.list[at]!;
      next.push(Math.min(row[at]! + change(sound, there), row[at + 1]! + weight(sound), next[at]! + weight(there)));
    }
    row = next;
  }
  return { whole: 1 - row.at(-1)! / Math.max(a.size, b.size, 1), start: 1 - Math.min(...row) / Math.max(a.size, 1) };
}

/** Английское слово, которое услышалось в русском: целиком или только его начало, если слово ещё печатают. */
export type Heard = { word: string; whole: boolean };

/** Меньше — уже другое слово: у «Керуледж» и Ceruledge 0.73, у «золотая» и ближайшего к нему solid 0.61. */
const ALIKE = 0.7;

/** Как слово подходит: 0 — никак. По началу — только от трёх звуков: с «пи» начинается полсписка. */
function fit(word: string, other: string): { score: number; whole: boolean } {
  const { whole, start } = compareSounds(word, other);
  const begun = start >= 0.9 && hear(word).list.length >= 3 ? start * 0.95 : 0;
  const score = Math.max(whole, begun);
  return { score: score >= ALIKE ? score : 0, whole: whole >= begun };
}

/** Какие из английских слов сказаны русским: лучшее и звучащие почти так же. */
export function heardIn(word: string, words: Iterable<string>): Heard[] {
  const translated = TRANSLATED[word];
  if (translated) return [{ word: translated, whole: true }];
  const found = Array.from(words, (other) => ({ word: other, ...fit(word, other) })).filter(({ score }) => score > 0);
  const best = Math.max(...found.map(({ score }) => score));
  return found
    .filter(({ score }) => score >= best - 0.05)
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map(({ word: other, whole }) => ({ word: other, whole }));
}

/** Сказано ли по-русски слово этого имени; у «хо-ох» — оба. */
export function isHeardIn(spoken: string, name: string): boolean {
  const others = name.split(/[^a-z\d]+/).filter(Boolean);
  return spoken
    .split(/[^а-яё]+/)
    .filter(Boolean)
    .every((word) => others.some((other) => (TRANSLATED[word] ? other === TRANSLATED[word] : fit(word, other).score > 0)));
}
