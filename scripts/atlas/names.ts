import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mostCommon, plain, readSpecies, source } from './read';

/** Имена на других языках: виды покемонов по таблице PokéAPI, остальное — по парам «напечатано — по-английски». */

/** wanted — имя, каким его ищут внутри имени карты: без регистра, а у латиницы и без диакритики. */
type SpeciesName = { dex: number; name: string; plain: string; wanted: string };
const speciesName = (dex: number, name: string, lang: string): SpeciesName => {
  const wide = name.normalize('NFKC').normalize('NFKD');
  return { dex, name, plain: plain(name), wanted: (lang === 'en' ? wide.replace(/\p{M}/gu, '') : wide).normalize('NFC').toLowerCase() };
};
let loaded: ReturnType<typeof readSpecies> | null = null;
/** Читается при первом обращении: папку источников задаёт build.ts из аргументов */
const species = () => (loaded ??= readSpecies());
const tables = new Map<string, SpeciesName[]>();
const LANGUAGES: Record<string, readonly number[]> = { ja: [11, 1], ko: [3], 'zh-tw': [4], 'zh-cn': [12], en: [9] };

function tableOf(lang: string): SpeciesName[] {
  let table = tables.get(lang);
  if (!table) {
    const seen = new Set<string>();
    table = species()
      .byLanguage(LANGUAGES[lang] ?? [9])
      .map(({ dex, name }) => speciesName(dex, name, lang))
      .filter((item) => item.plain && !seen.has(`${item.dex}|${item.plain}`) && seen.add(`${item.dex}|${item.plain}`));
    tables.set(lang, table);
  }
  return table;
}

/** Таблица видов языка, которого у PokéAPI нет (тайский): собирается из карт с известным видом. */
export function registerSpecies(lang: string, names: ReadonlyMap<number, string>): void {
  tables.set(lang, [...names].map(([dex, name]) => speciesName(dex, name, lang)).sort((a, b) => b.name.length - a.name.length || a.dex - b.dex));
  for (const key of [...found.keys()]) if (key.startsWith(`${lang}|`)) found.delete(key);
}

/** Самое длинное имя вида по первому знаку — чтобы не перебирать тысячу видов на каждую карту. */
const found = new Map<string, Array<{ dex: number; at: number; length: number }>>();

/** Виды в имени карты, слева направо: «ピカチュウ&ゼクロムGX» → 25, 644. Имя латиницей ищется целым словом. */
export function speciesIn(name: string, lang: string): Array<{ dex: number; at: number; length: number }> {
  const key = `${lang}|${name}`;
  const known = found.get(key);
  if (known) return known;
  let rest = name.normalize('NFKC');
  if (lang === 'en' || lang === 'id') rest = rest.normalize('NFKD').replace(/\p{M}/gu, '').normalize('NFC');
  // В корейских названиях команд и в «мега» прячутся чужие виды: 마그마 (Magmar) в «마그마단», 가디안 (Gardevoir) в «메가디안시»
  if (lang === 'ko') rest = rest.replace(/마그마단|아쿠아단|^메가(?!니움|자리)/g, (word) => ' '.repeat(word.length));
  // Тайское «Radiant» — это имя Ledian и ещё две буквы
  if (lang === 'th') rest = rest.replace(/^เรเดียนต์/, (word) => ' '.repeat(word.length));
  const lower = rest.toLowerCase();
  const hits: Array<{ dex: number; at: number; length: number }> = [];
  const busy: Array<{ at: number; length: number }> = [];
  const taken = (at: number, length: number) => busy.some((hit) => at < hit.at + hit.length && hit.at < at + length);
  for (const { dex, wanted } of tableOf(lang === 'id' ? 'en' : lang)) {
    // Имя вида внутри другого слова («ミュウ» в «ミュウツー») уже занято длинным именем: таблица идёт от длинных к коротким
    const free = (at: number) =>
      !taken(at, wanted.length) && !((lang === 'en' || lang === 'id') && (/[\p{L}\p{N}]/u.test(lower[at - 1] ?? '') || /[\p{L}\p{N}]/u.test(lower[at + wanted.length] ?? '')));
    let at = lower.indexOf(wanted);
    while (at >= 0 && !free(at)) at = lower.indexOf(wanted, at + 1);
    if (at < 0) continue;
    hits.push({ dex, at, length: wanted.length });
    if (hits.length === 3) break;
    // Второе вхождение тоже занято: «臭臭泥&阿羅拉 臭臭泥GX» — Muk и Muk, а не Muk и Grimer (臭泥)
    for (let more = at; more >= 0; more = lower.indexOf(wanted, more + 1)) busy.push({ at: more, length: wanted.length });
  }
  hits.sort((a, b) => a.at - b.at);
  found.set(key, hits);
  return hits;
}

export const dexOf = (name: string, lang: string): number[] => speciesIn(name, lang).map((hit) => hit.dex);
export const englishSpecies = (dex: number): string | null => species().english.get(dex) ?? null;
export function speciesNameIn(dex: number, lang: string): string | null {
  return tableOf(lang).find((item) => item.dex === dex)?.name ?? null;
}

/** Английское имя с тем видом, который назван в напечатанном: ガラガラ у Limitless местами «Cubone». null — вид и так тот. */
export function withSpeciesOf(name: string, lang: string, english: string): string | null {
  const [own, other] = [frame(name, lang), frame(english, 'en')];
  const kind = own && other && own.dex !== other.dex ? englishSpecies(own.dex) : null;
  return kind && other ? other.frame.replace('|', kind).trim() : null;
}

/** Имя карты без вида: «わるいリザードンex» → «わるい|ex». Общее для карт с одной приставкой и механикой. */
function frame(name: string, lang: string): { frame: string; dex: number } | null {
  const hits = speciesIn(name, lang);
  if (hits.length !== 1) return null;
  const [{ dex, at, length }] = hits as [{ dex: number; at: number; length: number }];
  const value = name.normalize('NFKC');
  return { frame: `${value.slice(0, at)}|${value.slice(at + length)}`.replace(/\s+/g, ' '), dex };
}

/**
 * Перевод имён по известным парам: целое имя, а у покемона — приставка и механика отдельно от вида
 * («わるい|» → «Dark |», «メガ|ex» → «Mega |ex»). Пары собираются из карт, у которых известны оба имени.
 */
export class Translator {
  private readonly whole = new Map<string, Map<string, number>>();
  private readonly frames = new Map<string, Map<string, number>>();

  constructor(
    private readonly from: string,
    private readonly to: string,
  ) {}

  learn(name: string, translation: string): void {
    const put = (map: Map<string, Map<string, number>>, key: string, value: string) => {
      const counts = map.get(key) ?? new Map<string, number>();
      counts.set(value, (counts.get(value) ?? 0) + 1);
      map.set(key, counts);
    };
    if (!name || !translation) return;
    put(this.whole, plain(name), translation);
    const [left, right] = [frame(name, this.from), frame(translation, this.to)];
    if (left && right && left.dex === right.dex) put(this.frames, left.frame, right.frame);
  }

  private static best(counts: Map<string, number> | undefined): string | null {
    if (!counts) return null;
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0]![0];
  }

  /** Перевод целого имени; null — такого имени в парах не было */
  exact(name: string): string | null {
    return Translator.best(this.whole.get(plain(name)));
  }

  translate(name: string): string | null {
    const known = this.exact(name);
    if (known) return known;
    const own = frame(name, this.from);
    if (!own) return this.pair(name);
    const shape = Translator.best(this.frames.get(own.frame));
    const kind = speciesNameIn(own.dex, this.to);
    if (!kind) return null;
    if (shape) return shape.replace('|', kind).replace(/\s+/g, ' ').trim();
    // Приставка незнакома, но механика та же на всех языках: «ex», «V», «GX»
    const [before, after] = own.frame.split('|') as [string, string];
    if (!before.trim() && /^(?:\s|ex\b|EX|GX|V-UNION|VMAX|VSTAR|V|BREAK|LV\.X|☆|δ|◇)*$/.test(after)) return `${kind}${this.to === 'en' && after.trim() ? ` ${after.trim()}` : after}`.trim();
    return null;
  }

  /** «喷火龙&长尾火狐GX» → «Charizard & Braixen-GX»: виды по таблице, между ними «&» */
  private pair(name: string): string | null {
    const hits = speciesIn(name, this.from);
    if (hits.length < 2) return null;
    const value = name.normalize('NFKC');
    const between = hits.slice(1).every((hit, index) => /^\s*&\s*$/.test(value.slice(hits[index]!.at + hits[index]!.length, hit.at)));
    const last = hits.at(-1)!;
    const after = value.slice(last.at + last.length).trim();
    if (!between || value.slice(0, hits[0]!.at).trim() || !/^(?:GX)?$/.test(after)) return null;
    const names = hits.map((hit) => speciesNameIn(hit.dex, this.to));
    if (names.some((item) => !item)) return null;
    if (this.to === 'en') return `${names.join(' & ')}${after ? `-${after}` : ''}`;
    return `${names.join('&')}${this.to === 'th' && after ? ' ' : ''}${after}`;
  }

  /** Имя, которого в парах нет или оно там неверное */
  say(name: string, translation: string): void {
    this.whole.set(plain(name), new Map([[translation, 1e6]]));
  }

  /** Приставка или пометка, которую по парам не узнать: «Falkner's |» → «ハヤトの|». */
  know(frame: string, translation: string): void {
    this.frames.set(frame, new Map([[translation, 1e6]]));
  }

  get size(): string {
    return `${this.whole.size} имён, ${this.frames.size} приставок`;
  }
}

/** Традиционные иероглифы в упрощённые (таблица OpenCC): имена Тайваня и КНР чаще всего отличаются только письмом. */
export function simplifier(): (text: string) => string {
  const map = new Map<string, string>();
  for (const line of readFileSync(join(source.root, 'species/TSCharacters.txt'), 'utf8').split('\n')) {
    const [from, to] = line.split('\t');
    if (from && to && !from.startsWith('#')) map.set(from, to.trim().split(' ')[0]!);
  }
  return (text) => [...text].map((sign) => map.get(sign) ?? sign).join('');
}

export { mostCommon };
