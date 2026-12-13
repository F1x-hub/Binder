import { cached } from '@/lib/kv-cache';
import type { CardLanguage } from '@/lib/languages';

/**
 * Английские имена видов покемонов по именам на других языках — открытая таблица PokéAPI (один CSV, 415 КБ,
 * CORS *, раз в месяц). Нужна ценам: корейские, тайваньские и китайские карты ищутся на TCGplayer по
 * английскому имени, а в их каталогах его нет.
 */

const CSV = 'https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/pokemon_species_names.csv';
const DAY = 24 * 60 * 60 * 1000;

/** ID языка в таблице: японская кана, корейский, традиционные и упрощённые иероглифы. */
const LANGUAGE_IDS: Partial<Record<CardLanguage, readonly string[]>> = { ja: ['1', '11'], ko: ['3'], 'zh-tw': ['4'], 'zh-cn': ['12'] };

/** Таблица CSV: язык → [имя вида, английское имя], длинные имена первыми («Mewtwo» раньше «Mew»). */
export function parseSpecies(csv: string): Record<string, Array<[name: string, english: string]>> {
  const english = new Map<string, string>();
  const rows = csv.split(/\r?\n/).slice(1).map((line) => line.split(','));
  for (const [species, language, name] of rows) if (language === '9' && species && name) english.set(species, name);
  const table: Record<string, Array<[string, string]>> = {};
  for (const [species, language, name] of rows) {
    const translated = species ? english.get(species) : undefined;
    if (language && name && translated) (table[language] ??= []).push([name.normalize('NFKC'), translated]);
  }
  for (const list of Object.values(table)) list.sort((a, b) => b[0].length - a[0].length);
  return table;
}

const table = () =>
  cached('pokeapi:species:v1', 30 * DAY, async () => {
    const response = await fetch(CSV);
    if (!response.ok) throw new Error(`PokéAPI ответил ${response.status}`);
    return parseSpecies(await response.text());
  });

/** Пометка механики в конце имени: «ex», «V», «VMAX», «GX»… Она часть имени и у TCGplayer. */
export function mechanicOf(name: string): string | null {
  return /(V-UNION|VSTAR|VMAX|V|GX|EX|ex|BREAK|LV\.X)\s*$/.exec(name.normalize('NFKC').trim())?.[1] ?? null;
}

/** Английское имя вида в имени карты: «伽勒爾 蔥遊兵» → «Sirfetch'd»; null — это тренер, энергия или вид не узнан. */
export async function speciesIn(name: string, lang: CardLanguage): Promise<string | null> {
  const languages = LANGUAGE_IDS[lang];
  if (!languages) return null;
  const wanted = name.normalize('NFKC');
  const all = await table();
  for (const language of languages) {
    const found = all[language]?.find(([species]) => wanted.includes(species));
    if (found) return found[1];
  }
  return null;
}
