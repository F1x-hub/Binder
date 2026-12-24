/**
 * Сопоставление того, что прочитала модель, с картами из базы. Модели не доверяем
 * «придумывать» карту: номер и сет всегда сверяются с TCGdex, а при сомнениях
 * человеку показываются 2–3 варианта.
 */

import type { CardLanguage, TcgdexLanguage } from '@/lib/languages';
import type { CardDetail } from '@/lib/tcgdex';

/** Рамка карты на фото в долях от размеров снимка: [слева, сверху, ширина, высота]. */
export type Box = [number, number, number, number];

/** То, что модель прочитала с одной карты на фото. */
export type DetectedCard = {
  name: string;
  englishName: string | null;
  /** Номер до дроби; null — модель его не разглядела (мелкий номер старых карт): карта ищется по имени */
  number: string | null;
  total: string | null;
  setCode: string | null;
  holo: boolean | null;
  language: CardLanguage;
  box: Box | null;
  confidence: number;
  /**
   * Крупные надписи, которые модель читает надёжнее мелкого номера: HP, тип энергии (как в TCGdex:
   * «Darkness»), номер покемона в покедексе (по прочитанному имени) и художник («Illus. …»).
   * Нет у тренеров и энергии и у ответов до 22 ноября 2026.
   */
  hp?: number | null;
  type?: EnergyType | null;
  dexId?: number | null;
  illustrator?: string | null;
  /**
   * Другое чтение той же карты: первый проход (общее фото) и второй (вырезка) назвали её по-разному.
   * Ошибается то один, то другой (ゾロア верно на общем фото и «ソルロック» на вырезке; かがやくリザードン —
   * наоборот), поэтому ищутся оба чтения, а решают HP и сходство с фото.
   */
  alt?: Omit<DetectedCard, 'box' | 'alt'> | null;
  /**
   * Строка с номером из первого прохода, если второй прочитал её иначе: 太阳伊布ex 028/30th-P на общем фото —
   * «028/30», на вырезке — «030/044». Какая верна, решают HP, атаки и список всех карт (src/lib/atlas/match.ts).
   */
  otherLine?: Pick<DetectedCard, 'number' | 'total' | 'setCode'> | null;
  /** Атаки, как напечатаны, с официальным английским именем: крупный текст, модель его читает надёжно */
  attacks?: CardAttack[];
};

/** Атака с карты: напечатанное имя и английское, если модель его знает. */
export type CardAttack = { name: string; englishName: string | null };

/** Типы энергии, как их пишет TCGdex. */
export const ENERGY_TYPES = [
  'Grass',
  'Fire',
  'Water',
  'Lightning',
  'Psychic',
  'Fighting',
  'Darkness',
  'Metal',
  'Fairy',
  'Dragon',
  'Colorless',
] as const;
export type EnergyType = (typeof ENERGY_TYPES)[number];

const TYPE_ALIASES: Record<string, EnergyType> = {
  dark: 'Darkness',
  electric: 'Lightning',
  steel: 'Metal',
  normal: 'Colorless',
  fight: 'Fighting',
  psychic: 'Psychic',
};

/** Тип энергии из ответа модели: «darkness», «Dark», «Steel» → как в TCGdex; незнакомое — null. */
export function normalizeEnergyType(value: unknown): EnergyType | null {
  if (typeof value !== 'string') return null;
  const key = value.trim().toLowerCase();
  return ENERGY_TYPES.find((type) => type.toLowerCase() === key) ?? TYPE_ALIASES[key] ?? null;
}

/** Карта из базы, похожая на прочитанную. */
export type Candidate = {
  cardId: string;
  setId: string;
  name: string;
  localId: string;
  image?: string;
  /** Другие адреса скана той же карты, лучшие первыми */
  pictures?: string[];
  setName: string;
  /** Английское имя сета из списка карт, если его нет в таблице (src/lib/set-names.ts) */
  setEnglish?: string | null;
  printedTotal: number | null;
  /** Что напечатано после дроби, как есть: «080», «SV-P» */
  total?: string | null;
  setCode: string | null;
  releaseDate: string | null;
  /** Каталог TCGdex, из которого карта (у карт из Limitless — язык карты) */
  lang: TcgdexLanguage;
  /** Не та же карта, а похожая: язык карты не определён, и это подсказка из английской базы */
  approximate: boolean;
  /**
   * Откуда карта: каталог (TCGdex или китайский для КНР), Limitless TCG (японские карты, которых
   * нет в TCGdex), официальный сайт Pokémon Asia (тайваньские карты, которых нет в TCGdex),
   * японский каталог TCGplayer (старые японские карты, стартовые колоды и промо, которых нет в
   * TCGdex: src/lib/catalog.ts, tcgplayerCandidates) или list — карта есть только в списке всех карт,
   * собранном из официальных баз
   */
  source: 'tcgdex' | 'limitless' | 'asia' | 'tcgplayer' | 'list';
  /**
   * score — вероятность, что на фото именно эта карта (поиск по списку всех карт, src/lib/atlas), а не
   * похожесть прочитанного: насколько верить самому чтению, в ней уже учтено
   */
  chance?: boolean;
  /** Из списка: редкость, вид карты, печати и товар TCGplayer — карточку каталога ради них читать не нужно */
  rarity?: string | null;
  category?: string | null;
  variants?: CardDetail['variants'];
  product?: number | null;
  /** Английское имя японской карты из Limitless */
  englishName?: string | null;
  /**
   * Номер не подтверждён поиском: карта нашлась только по числу карт после дроби (searchByTotal)
   * или это другая печать карты с тем же именем (otherPrints). Такую карту выбирает человек.
   */
  weak?: boolean;
  /** HP и типы энергии из карточки каталога, если их сверяли с прочитанными */
  hp?: number | null;
  types?: string[];
  /** HP на карте не тот, что у этой печати: это другая карта, она идёт в конец списка */
  statMismatch?: boolean;
  /**
   * Атаки печати известны, и ни одна не совпала с прочитанными (ビブラーバ δ: у PCG9-036 «Quick Attack»,
   * на карте かみつく / ソニックノイズ). Только минус к оценке, а не «другая карта»: имена атак модель
   * иногда придумывает (стенд 22 ноября 2026: かがやくリザードン — «バーニングダーク» вместо かえんばく,
   * ゾロア — «つじぎり» вместо ふむ), и верная печать уходила из вариантов
   */
  attackMismatch?: boolean;
  /** Атаки печати для сверки: японские имена (TCGdex) или английские (TCGplayer) */
  attacks?: { names: string[]; lang: 'ja' | 'en' };
  /**
   * HP тот же (или неизвестен), а тип другой: минус к оценке, но не другая карта — тип модель выводит
   * из покемона и ошибается на δ-картах. Для «имя прочитано неверно» считается расхождением.
   */
  typeMismatch?: boolean;
  /**
   * Найдена не по имени, а по HP, типу и художнику (findByStats): имя, похоже, прочитано неверно.
   * Остаётся в вариантах, только если похожа на фото.
   */
  byStats?: boolean;
  score: number;
};

/**
 * Сходятся ли HP и тип карты на фото с печатью из базы: false — точно другая карта,
 * true — сошлось хотя бы одно и ничего не разошлось, null — сравнить нечего.
 */
export function statsAgree(detected: Pick<DetectedCard, 'hp' | 'type'>, card: Pick<Candidate, 'hp' | 'types'>): boolean | null {
  let known = false;
  if (detected.hp && card.hp) {
    if (detected.hp !== card.hp) return false;
    known = true;
  }
  if (detected.type && card.types && card.types.length > 0) {
    if (!card.types.includes(detected.type)) return false;
    known = true;
  }
  return known ? true : null;
}

export type Decision =
  | { status: 'ready'; pick: Candidate }
  | { status: 'choose'; options: Candidate[] }
  | { status: 'not-found' };

/** Номер без ведущих нулей и в верхнем регистре: «057» → «57», «tg05» → «TG05». */
export function normalizeNumber(value: string): string {
  return value.trim().toUpperCase().replace(/^0+(?=\d)/, '');
}

/** Варианты записи номера для поиска: в одних сетах «057», в других «57». */
export function localIdVariants(number: string): string[] {
  const trimmed = number.trim().toUpperCase();
  if (!/^\d+$/.test(trimmed)) return [trimmed];
  const bare = normalizeNumber(trimmed);
  return [...new Set([trimmed, bare, bare.padStart(3, '0')])];
}

/**
 * Механики на конце имени. В латинских именах перед ними пробел или дефис («Charizard ex»,
 * «M Gengar-EX»), в японских пробела нет («リザードンex»); у «Pokédex» ничего не отрезается.
 * Уровень карт эпохи DP («Trapinch LV.9») — тоже: в TCGdex имя без него.
 */
const MECHANICS =
  /(?:[\s-]+|(?<=[^\s\x00-\x7F]))(?:ex|gx|v|vmax|vstar|v-union|break|lv\.?\s?(?:x|\d+)|prime|legend|star|δ|◇|☆)$/i;

/** Имя для поиска без механик вроде «ex» и «VMAX» на конце. Полноширинные буквы приводятся к обычным. */
/** Пометки δ-печати в имени: «δ», «δ-デルタ種» (так пишет модель), «（デルタ種）» (TCGdex), «(Delta Species)» (TCGplayer). */
const DELTA_MARKS = /\s*(?:δ\s*-?\s*デルタ種|[（(]\s*デルタ種\s*[）)]|デルタ種|[（(]\s*delta species\s*[）)]|delta species|δ)\s*/giu;

/** Имя без пометок δ и признак δ отдельно: «ビブラーバ δ-デルタ種» → «ビブラーバ», δ. */
export function deltaParts(name: string): { name: string; delta: boolean } {
  const normalized = name.normalize('NFKC');
  DELTA_MARKS.lastIndex = 0;
  const delta = DELTA_MARKS.test(normalized);
  DELTA_MARKS.lastIndex = 0;
  return { name: normalized.replace(DELTA_MARKS, ' ').replace(/\s+/g, ' ').trim(), delta };
}

export function searchName(name: string): string {
  let result = deltaParts(name).name;
  for (let i = 0; i < 2; i++) result = result.replace(MECHANICS, '').trim();
  return result;
}

/** Кана, которые модель путает: со знаками озвончения и без, маленькие и обычные. */
const KANA_GROUPS = [
  'カガ', 'キギ', 'クグ', 'ケゲ', 'コゴ', 'サザ', 'シジ', 'スズ', 'セゼ', 'ソゾ', 'タダ', 'チヂ', 'ツヅッ', 'テデ', 'トド',
  'ハバパ', 'ヒビピ', 'フブプ', 'ヘベペ', 'ホボポ', 'ウヴゥ', 'アァ', 'イィ', 'エェ', 'オォ', 'ヤャ', 'ユュ', 'ヨョ',
  'かが', 'きぎ', 'くぐ', 'けげ', 'こご', 'さざ', 'しじ', 'すず', 'せぜ', 'そぞ', 'ただ', 'ちぢ', 'つづっ', 'てで', 'とど',
  'はばぱ', 'ひびぴ', 'ふぶぷ', 'へべぺ', 'ほぼぽ', 'やゃ', 'ゆゅ', 'よょ',
];
const KANA_ALTERNATIVES = new Map<string, string[]>(
  KANA_GROUPS.flatMap((group) => [...group].map((kana) => [kana, [...group].filter((other) => other !== kana)] as const)),
);

/**
 * Варианты японского имени, отличающиеся одной каной: знак озвончения потерян или лишний,
 * маленькая кана вместо обычной. Модель так ошибается на мелком шрифте: «ソロア» вместо «ゾロア».
 * Не больше `limit` вариантов, по порядку знаков.
 */
export function kanaVariants(name: string, limit = 24): string[] {
  const chars = [...name];
  const variants: string[] = [];
  chars.forEach((char, index) => {
    for (const other of KANA_ALTERNATIVES.get(char) ?? []) {
      if (variants.length < limit) variants.push([...chars.slice(0, index), other, ...chars.slice(index + 1)].join(''));
    }
  });
  return variants;
}

/** Последнее слово имени: запасной поиск, если полное имя прочитано с ошибкой. */
export function lastWord(name: string): string {
  const words = name.split(/\s+/).filter((word) => word.length >= 3);
  return words[words.length - 1] ?? name;
}

/** Строка для сравнения: без регистра, диакритики, пробелов и знаков. */
export function simplify(value: string): string {
  // NFKD отделяет диакритику от букв, и она уходит вместе со знаками: «Pokémon» → «pokemon». Буквы любых
  // алфавитов остаются: японские имена тоже сравниваются
  return value.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');
}

let row = new Uint16Array(128);

/** Расстояние Левенштейна; если оно заведомо больше limit — любое число больше limit. */
function levenshtein(a: string, b: string, limit: number): number {
  if (b.length >= row.length) row = new Uint16Array(b.length * 2);
  for (let j = 0; j <= b.length; j++) row[j] = j;
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0]!;
    let least = i;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j]!;
      const value = Math.min(above + 1, row[j - 1]! + 1, diagonal + (a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1));
      row[j] = value;
      if (value < least) least = value;
      diagonal = above;
    }
    if (least > limit) return least;
  }
  return row[b.length]!;
}

/** Похожесть имён от 0 до 1 без учёта регистра, пробелов и знаков. */
export function nameSimilarity(a: string, b: string): number {
  return similarity(simplify(a), simplify(b));
}

type Script = 'latin' | 'cjk' | 'hangul' | 'thai' | 'cyrillic' | 'none';

/** Письменность имени: японские имена с «ex» на конце — всё равно японские. */
export function scriptOf(name: string): Script {
  if (/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(name)) return 'cjk';
  if (/\p{Script=Hangul}/u.test(name)) return 'hangul';
  if (/\p{Script=Thai}/u.test(name)) return 'thai';
  if (/\p{Script=Cyrillic}/u.test(name)) return 'cyrillic';
  if (/\p{Script=Latin}/u.test(name)) return 'latin';
  return 'none';
}

/** Сам покемон или предмет: без «Mega»/«M»/«メガ» в начале и без механик в конце. */
export function coreName(name: string): string {
  return searchName(name)
    .replace(/^(?:mega|m)\s+/i, '')
    .replace(/^メガ/, '')
    .trim();
}

/**
 * Имя, приготовленное к сравнению: целиком, без «Mega» и механик и с признаком δ отдельно. letters — какие буквы
 * в нём есть (биты): по ним видно, что имена разные, без подсчёта расстояния.
 */
export type NameKey = { whole: string; core: string; delta: boolean; letters: number };

const letterBit = (code: number) => 1 << ((code ^ (code >> 5)) & 31);

function lettersOf(text: string): number {
  let bits = 0;
  for (let i = 0; i < text.length; i++) bits |= letterBit(text.charCodeAt(i));
  return bits;
}

/**
 * В имени есть что отделить: механика после пробела, дефиса или японской буквы («リザードンex»), «メガ» в начале,
 * пометка δ, полноширинные буквы. У остальных имён («Vibrava», «ビブラーバ») целое и суть совпадают.
 */
const COMPOUND = /[\s\-δΔ◇☆()（）\uFF01-\uFF5E]|[^\x00-\x7F][A-Za-z]|^メガ|デルタ種/u;

export function nameKey(name: string): NameKey {
  if (!COMPOUND.test(name)) {
    const whole = simplify(name);
    return { whole, core: whole, delta: false, letters: lettersOf(whole) };
  }
  // Уровень («Trapinch LV.9») напечатан рядом с именем, но в базе имя без него
  const parts = deltaParts(name);
  const bare = parts.name.replace(/[\s-]*lv\.?\s?\d+$/i, '');
  const whole = simplify(bare);
  return { whole, core: simplify(coreName(bare)), delta: parts.delta, letters: lettersOf(whole) };
}

/** Похожесть строк, приготовленных simplify, от 0 до 1; ниже floor — 0. */
export function similarity(a: string, b: string, floor = 0): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const length = Math.max(a.length, b.length);
  if (Math.min(a.length, b.length) < floor * length) return 0;
  const value = 1 - levenshtein(a, b, (1 - floor) * length) / length;
  return value < floor ? 0 : value;
}

/** Могут ли имена быть похожи хотя бы на floor: каждая буква, которой нет в другом имени, — это правка. */
function mayMatch(a: NameKey, b: NameKey, floor: number): boolean {
  const length = Math.max(a.whole.length, b.whole.length);
  const allowed = (1 - floor) * length;
  if (length - Math.min(a.whole.length, b.whole.length) > allowed) return false;
  let missing = 0;
  for (let i = 0; i < a.whole.length; i++) if (!(letterBit(a.whole.charCodeAt(i)) & b.letters) && ++missing > allowed) return false;
  return true;
}

/**
 * Совпадение имён: меньшее из похожести целиком и похожести без «Mega» и «ex».
 * Иначе «Mega Gengar ex» и «Mega Venusaur ex» похожи на 0.71 только за счёт общих частей.
 * Пометки δ сравниваются отдельно: «ビブラーバ δ-デルタ種» и «ビブラバ（デルタ種）» — одно имя, а δ и не-δ — нет.
 * floor — с какой похожести она нужна: ниже ответ 0, и так сравнить имя со всем списком в разы быстрее.
 */
export function keysMatch(a: NameKey, b: NameKey, floor = 0): number {
  if (floor > 0 && !mayMatch(a, b, floor)) return 0;
  const whole = similarity(a.whole, b.whole, floor);
  const score = whole === 0 ? 0 : Math.min(whole, similarity(a.core, b.core, floor));
  return a.delta === b.delta ? score : Math.min(score, 0.75);
}

export function namesMatch(a: string, b: string): number {
  return keysMatch(nameKey(a), nameKey(b));
}

/** Карта из базы для сверки имени: имя, язык каталога и английское имя, если база его знает. */
export type NamedCard = { name: string; lang: string; englishName?: string | null };

/**
 * Насколько имя карты из базы совпадает с прочитанным; null — сравнить нечего.
 * Напечатанное имя надёжнее английского: если карта и база на одном языке, решает оно,
 * и японская «メガゲンガーex» не спутается с «メガフシギバナex», как бы ни были похожи английские имена.
 * Иначе (французская карта и английская база, японское имя прочитано латиницей) сравниваются английские имена.
 */
export function nameVerdict(detected: Pick<DetectedCard, 'name' | 'englishName' | 'language'>, card: NamedCard): number | null {
  if (detected.language === card.lang && scriptOf(detected.name) === scriptOf(card.name)) {
    return namesMatch(detected.name, card.name);
  }
  const ours = detected.englishName ?? (scriptOf(detected.name) === 'latin' ? detected.name : null);
  const theirs = card.englishName ?? (scriptOf(card.name) === 'latin' ? card.name : null);
  return ours && theirs ? namesMatch(ours, theirs) : null;
}

/** Похожесть имени для оценки: если сравнить нечего, имя ничего не добавляет. */
export function nameScore(detected: Pick<DetectedCard, 'name' | 'englishName' | 'language'>, card: NamedCard): number {
  return nameVerdict(detected, card) ?? 0;
}

/** Ниже этого имя явно другое: карта с тем же номером, но чужая. */
export const NAME_FLOOR = 0.5;

/** Совпадает ли номер карты с прочитанным, без учёта ведущих нулей. */
export function sameNumber(a: string, b: string): boolean {
  return normalizeNumber(a) === normalizeNumber(b);
}

/**
 * Оценка кандидата: имя важнее всего, совпадение общего числа карт и кода сета добавляют уверенности.
 * На японских картах напечатан сам ID сета («M2a»), на английских — сокращение («OBF»).
 */
export function scoreCandidate(detected: DetectedCard, candidate: Omit<Candidate, 'score'>): number {
  let score = 0.6 * nameScore(detected, candidate);
  if (detected.total && candidate.printedTotal !== null && normalizeNumber(detected.total) === String(candidate.printedTotal)) {
    score += 0.3;
  }
  const code = detected.setCode?.trim().toUpperCase();
  if (code && (candidate.setCode?.toUpperCase() === code || candidate.setId.toUpperCase() === code)) {
    score += 0.1;
  }
  return Math.round(score * 1000) / 1000;
}

/** Порог, с которого карта считается узнанной без вопросов. */
export const READY_SCORE = 0.82;

/**
 * Ниже этой уверенности модели карта не узнаётся сама, как бы хорошо ни сошлась с базой:
 * мелкий номер модель может «вспомнить» по картинке, а не прочитать (Pikachu ex 30th 149/128
 * прочитан как 276/217 и сошёлся с Ascended Heroes на 0.9).
 */
export const MODEL_TRUST = 0.7;

/**
 * Сколько вариантов дать на выбор: обычно три, а если среди них есть другие печати карты
 * с тем же именем (номер не подтверждён), — до 20, чтобы нужная печать попала в список.
 * Сканер упорядочивает их по сходству обложки с фото (src/lib/card-look.ts) и показывает
 * сначала три-четыре, остальные — по «Показать ещё».
 */
export const MAX_OPTIONS = 20;

/** Печать — заведомо другая карта: другой HP. Не выбирается сама и стоит в конце. Атаки сюда не входят (см. attackMismatch). */
export function otherCard(candidate: Pick<Candidate, 'statMismatch'>): boolean {
  return Boolean(candidate.statMismatch);
}

/**
 * Совпадают ли атаки на карте с атаками печати: true — хотя бы одна, false — атаки обеих известны и
 * ни одна не совпала, null — сравнить нечего. Английские имена печати (TCGplayer) сравниваются с
 * английскими именами, которые назвала модель, японские (TCGdex новых сетов) — с напечатанными.
 */
export function attacksAgree(detected: Pick<DetectedCard, 'attacks'>, candidate: Pick<Candidate, 'attacks'>): boolean | null {
  const theirs = candidate.attacks?.names.filter(Boolean) ?? [];
  const ours = (detected.attacks ?? [])
    .map((attack) => (candidate.attacks?.lang === 'en' ? attack.englishName : attack.name))
    .filter((name): name is string => Boolean(name));
  if (theirs.length === 0 || ours.length === 0) return null;
  // Сверяются и напечатанные, и английские имена: модель бывает права в одном и ошибается в другом
  // (かがやくリザードン: «バーニングダーク» неверно, «Combustion Blast» верно)
  const all = [...ours, ...(detected.attacks ?? []).flatMap((attack) => [attack.name, attack.englishName ?? ''])].filter(Boolean);
  return all.some((name) => theirs.some((other) => nameSimilarity(name, other) >= 0.75));
}

/**
 * Лучшие первыми, при равной оценке — из более свежего сета. Печать с другим HP или другими атаками —
 * всегда после остальных, как бы ни совпало имя: это другая карта.
 */
export function byScore(a: Candidate, b: Candidate): number {
  return (
    Number(otherCard(a)) - Number(otherCard(b)) ||
    b.score - a.score ||
    (b.releaseDate ?? '').localeCompare(a.releaseDate ?? '')
  );
}

/** Все варианты списка вместе вероятны меньше этого: карты в списке нет, а имя лишь слегка похоже. */
const LISTED = 0.05;

/** Есть ли из чего выбирать. */
export const worthChoosing = (candidates: readonly Candidate[]): boolean =>
  candidates.length > 0 && (!candidates[0]!.chance || candidates.reduce((sum, { score }) => sum + score, 0) >= LISTED);

/**
 * Узнана, если модель уверена в прочитанном, лучший кандидат набрал порог, заметно опережает
 * второго, его номер подтвердил поиск и это именно та карта, а не похожая. Иначе — варианты на выбор.
 * confidence — уверенность модели; без неё (тесты сверки) модели доверяем. В вероятности (chance) она уже учтена.
 */
export function decide(candidates: Candidate[], confidence = 1): Decision {
  const sorted = [...candidates].sort(byScore);
  const [best, second] = sorted;
  if (!best || !worthChoosing(sorted)) return { status: 'not-found' };
  if (
    (best.chance || confidence >= MODEL_TRUST) &&
    !best.approximate &&
    !best.weak &&
    !otherCard(best) &&
    best.score >= READY_SCORE &&
    (!second || best.score - second.score >= 0.12)
  ) {
    return { status: 'ready', pick: best };
  }
  return { status: 'choose', options: sorted.slice(0, sorted.some((candidate) => candidate.weak) ? MAX_OPTIONS : 3) };
}
