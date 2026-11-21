/**
 * Ключ сценария эффекта: нормализованный текст, по которому одна реализация эффекта закрывает
 * все перепечатки карты. У разных печатей один текст отличается мелочами: регистром, пробелами,
 * «{R}», «[R]» или «Fire» для энергии, «Pokémon» и «Pokemon», кавычками, а в старых сетах —
 * именем самой карты («Flip a coin. If heads, Pikachu does 10 more damage»). Ключ всё это
 * сводит: нижний регистр без диакритики, энергии словом, имя карты — меткой «{self}».
 * Импортов нет: ключ считает и скрипт сборки в Node.
 */

const LETTERS: Record<string, string> = {
  g: 'grass',
  r: 'fire',
  w: 'water',
  l: 'lightning',
  p: 'psychic',
  f: 'fighting',
  d: 'darkness',
  m: 'metal',
  n: 'dragon',
  y: 'fairy',
  c: 'colorless',
};

/** Метка имени самой карты в ключе. */
export const SELF = '{self}';

const plain = (value: string) =>
  value
    .normalize('NFKC')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Имена, которые заменяются меткой: имя целиком и имя без механики («Charizard ex» → «Charizard»,
 * «Pikachu V» → «Pikachu», «Lucario-GX» → «Lucario»). Длинные первыми, чтобы не разрезать имя.
 */
function selfNames(cardName: string | null | undefined): string[] {
  const full = plain(cardName ?? '')
    .replace(/[’‘`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  if (full.length < 2) return [];
  const base = full
    .replace(/^(?:radiant|mega|m|dark|light|shining|team [a-z]+'s|[a-z]+'s)\s+/, '')
    .replace(/[\s-]+(?:ex|gx|v|vmax|vstar|v-union|lv\.\s*x|break|prime|legend|δ|star|◇|☆)$/, '')
    .trim();
  return [...new Set([full, base])].filter((name) => name.length >= 2).sort((a, b) => b.length - a.length);
}

/**
 * Ключ текста эффекта; пустая строка — эффекта нет. cardName — имя самой карты (английское):
 * его упоминания в тексте становятся «{self}», как и «this Pokémon» осталось бы «this pokemon».
 */
export function effectKey(text: string | null | undefined, cardName?: string | null): string {
  if (!text) return '';
  let key = plain(text)
    // «{R}», «[R]», «(R)» — буква энергии; «{ex}» и прочее не трогаем
    .replace(/[{[(]([grwlpfdmnyc])[}\])]/g, (_, letter: string) => LETTERS[letter]!)
    .replace(/[’‘`´]/g, "'")
    .replace(/[“”«»„]/g, '"')
    .replace(/[‐‑‒–—―−]/g, '-')
    .replace(/×/g, 'x')
    .replace(/\s+/g, ' ')
    .trim();
  for (const name of selfNames(cardName)) {
    key = key.replace(new RegExp(`(^|[^a-z0-9])${escape(name)}(?![a-z0-9])`, 'g'), `$1${SELF}`);
  }
  // Точка и пробелы в конце текста бывают не у всех печатей
  return key.replace(/\s*\.$/, '').trim();
}
