import { htmlLang, type CardLanguage, type TcgdexLanguage } from '@/lib/languages';
import { ASIA_CODES, CN_CODES, JA_CODES, JA_TCGDEX, KO_CODES, ORIGINAL_FIXES } from '@/lib/set-names-data';

/**
 * Имена сетов для показа: английское главным, оригинальное (японское, китайское, корейское…) вторым,
 * как у имён карт (src/lib/names.ts). Только показ: setName, ключи групп, ID и сверка в сканере
 * остаются с оригинальным именем. Английское имя — из таблицы по ID сета (src/lib/set-names-data.ts),
 * сразу и без сети; у нового сета, которого в таблице нет, — setEnglish (src/lib/set-names-live.ts).
 */

/** Что нужно знать о карте, чтобы назвать её сет. CardView и карты фильтров альбома подходят целиком. */
export type SetRef = {
  catalog: TcgdexLanguage | null;
  lang: CardLanguage;
  setId: string;
  /** Имя сета в каталоге, а у карты вне базы — напечатанный код */
  setName: string;
  printed?: { setCode: string | null } | null;
  /** Сет из списка всех карт, «ko:MEGA-MG»: код с карты бывает и у двух сетов («MG») */
  group?: string;
  /** Английское имя нового сета из сети */
  setEnglish?: string | null;
};

/** Имя сета для показа: второе есть, только если оно другое. lang и secondaryLang — для атрибута lang. */
export type SetNames = { primary: string; lang?: string; secondary: string | null; secondaryLang?: string };

const lowerKeys = (table: Readonly<Record<string, string>>) =>
  new Map(Object.entries(table).map(([code, name]) => [code.toLowerCase(), name]));

const JA_LOWER = lowerKeys(JA_CODES);
const KO_LOWER = lowerKeys(KO_CODES);
const ASIA_LOWER = lowerKeys(ASIA_CODES);
const CN_LOWER = lowerKeys(CN_CODES);

/**
 * Имя по коду: сначала точное написание, потом без регистра (на карте и в ответе модели он бывает
 * любым). hasOwn — потому что код с карты произвольный: «constructor» нашёл бы метод прототипа.
 */
function byCode(table: Readonly<Record<string, string>>, lower: ReadonlyMap<string, string>, code: string): string | null {
  return Object.hasOwn(table, code) ? table[code]! : (lower.get(code.toLowerCase()) ?? null);
}

/** Английское имя сета по коду издания. */
function nameByCode(lang: CardLanguage, raw: string): string | null {
  const code = raw.trim();
  if (!code) return null;
  switch (lang) {
    case 'ja':
      return byCode(JA_CODES, JA_LOWER, code) ?? (Object.hasOwn(JA_TCGDEX, code) ? JA_TCGDEX[code]! : null);
    case 'ko':
      // Коды корейских сетов — японские, регистр у выгрузок разный («SV2a», «sm8b»)
      return KO_LOWER.get(code.toLowerCase()) ?? byCode(JA_CODES, JA_LOWER, code);
    case 'zh-tw':
    case 'id':
    case 'th':
      return ASIA_LOWER.get(`${lang}:${code.toLowerCase()}`) ?? byCode(ASIA_CODES, ASIA_LOWER, code) ?? byCode(JA_CODES, JA_LOWER, code);
    case 'zh-cn':
      return byCode(CN_CODES, CN_LOWER, code);
    default:
      return null;
  }
}

/** Код, по которому искать: у карты каталога и карты из списка — ID сета, у остальных — напечатанный код. */
export function setCodeOfRef(ref: SetRef): { lang: CardLanguage; code: string } | null {
  if (ref.catalog) return ref.catalog === 'en' ? null : { lang: ref.catalog, code: ref.setId };
  const code = ref.group?.slice(ref.group.indexOf(':') + 1) ?? ref.printed?.setCode;
  return code ? { lang: ref.lang, code } : null;
}

/** Английское имя сета из таблицы; null — в таблице его нет (или сет и так английский). */
export function knownSetName(ref: SetRef): string | null {
  const key = setCodeOfRef(ref);
  if (!key) return null;
  if (ref.catalog === 'ja') {
    // У TCGdex один ID бывает у двух сетов (BW8a), а «XY8b» у него не тот сет, что напечатан на карте
    const exact = `${ref.setId} ${ref.setName.trim()}`;
    if (Object.hasOwn(JA_TCGDEX, exact)) return JA_TCGDEX[exact]!;
    if (Object.hasOwn(JA_TCGDEX, ref.setId)) return JA_TCGDEX[ref.setId]!;
  }
  return nameByCode(key.lang, key.code);
}

/** Имя для сравнения: «30th CELEBRATION» и «30th Celebration» — одно имя, второе не показываем. */
const plain = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');

export function setNames(ref: SetRef): SetNames {
  const original = (ref.catalog ? ORIGINAL_FIXES[`${ref.catalog}:${ref.setId}`] : undefined) ?? ref.setName;
  const english = knownSetName(ref) ?? ref.setEnglish ?? null;
  // Оригинал карты вне базы — код с карты («MBG»), а не имя: языка у него нет
  const originalLang = ref.catalog && ref.catalog !== 'en' && original !== ref.setId ? htmlLang(ref.catalog) : undefined;
  if (!english) return { primary: original, lang: originalLang, secondary: null };
  // У промо код уже в имени: «PCG-P Promotional Cards»
  const same = plain(english) === plain(original) || (!ref.catalog && english.startsWith(`${original} `));
  if (same) return { primary: english, secondary: null };
  return { primary: english, secondary: original, secondaryLang: originalLang };
}

/** Всё, чем называют сет, — для поиска: английское и оригинальное имя, имя в каталоге и код. */
export function setSearchNames(ref: SetRef): string[] {
  const { primary, secondary } = setNames(ref);
  return [...new Set([primary, secondary, ref.setName, ref.setId, ref.printed?.setCode])].filter((name): name is string => Boolean(name));
}

/**
 * Сет варианта сканера: карты Limitless и Pokémon Asia называют сет кодом, у TCGplayer имя уже английское.
 * Сеты карт из списка (list) — те же, что в каталоге: ID и имя у них оттуда.
 */
export function candidateSet(candidate: {
  source: 'tcgdex' | 'limitless' | 'asia' | 'tcgplayer' | 'list';
  lang: TcgdexLanguage;
  setId: string;
  setName: string;
  setEnglish?: string | null;
}): SetRef {
  const { source, lang, setId, setName, setEnglish = null } = candidate;
  if (source === 'tcgdex' || source === 'list') return { catalog: lang, lang, setId, setName, setEnglish };
  if (source === 'tcgplayer') return { catalog: 'en', lang, setId, setName };
  return { catalog: null, lang, setId, setName, setEnglish, printed: { setCode: setId || null } };
}

/** Сет карты, которую добавят как напечатана: известен только код с карты. */
export function printedSet(lang: CardLanguage, setCode: string): SetRef {
  return { catalog: null, lang, setId: setCode, setName: setCode, printed: { setCode } };
}
