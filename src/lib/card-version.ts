import type { Variant } from '@/lib/collection';
import type { CardLanguage, TcgdexLanguage } from '@/lib/languages';
import type { CardDetail, DetailedVariant } from '@/lib/tcgdex';

/**
 * Версия печати: чем эта копия отличается от других копий карты с тем же номером.
 * Главное — издание: у японских карт 2001–2016 годов в нижнем углу бывает метка «1 EDITION»
 * (первый тираж), у английских 1999–2002 — круглый штамп под картинкой. Карта без метки —
 * Unlimited: у японских карт она часто реже и дороже, у английских — дешевле. Ещё версии: узор
 * Poké Ball и Master Ball у реверсов, shadowless у Base Set, «без значка редкости» у первого
 * японского набора 1996 года, штампы (Prerelease, Staff, логотип сета).
 *
 * Версия — короткая строка: `first`, `unlimited`, `pokeball`, `masterball`, `pre-release.staff`.
 * Какие версии бывают у карты, говорит TCGdex (`variants_detailed`); у японских карт, о которых
 * TCGdex молчит, издание возможно по эпохе сета.
 */
export const FIRST = 'first';
export const UNLIMITED = 'unlimited';

/** Вид версии в правилах Firestore (validVersion). */
export const VERSION_PATTERN = /^[a-z0-9.-]{1,60}$/;

export function isVersion(value: unknown): value is string {
  return typeof value === 'string' && VERSION_PATTERN.test(value);
}

/** Одна версия карты: печать (обычная, голо, реверс) и чем она отличается; version null — обычная версия. */
export type CardVersion = { variant: Variant; version: string | null };

const slug = (value: string) =>
  value
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** TCGdex пишет метку первого издания по-разному: «1st-edition», «1st edition», «1st Edition». */
const isFirstStamp = (stamp: string) => /^1st-edition$/.test(slug(stamp));

/** Вариант TCGdex → версия; null — не версия карты для альбома (неизвестный тип печати). */
export function versionOf(variant: DetailedVariant): CardVersion | null {
  if (variant.type !== 'normal' && variant.type !== 'holo' && variant.type !== 'reverse') return null;
  const stamps = variant.stamp ?? [];
  const first = stamps.some(isFirstStamp);
  // У первого издания Base Set нет и тени (shadowless): отдельно это не версия
  const subtype = variant.subtype && !(first && variant.subtype === 'shadowless') ? slug(variant.subtype) : null;
  const parts = [
    first ? FIRST : null,
    subtype,
    ...stamps.filter((stamp) => !isFirstStamp(stamp)).map(slug),
    // Золотая карта бывает только золотой: это оформление, а не версия
    variant.foil && variant.foil !== 'gold' ? slug(variant.foil) : null,
    variant.size && variant.size !== 'standard' ? slug(variant.size) : null,
  ].filter((part): part is string => Boolean(part));
  const version = parts.join('.').slice(0, 60);
  return { variant: variant.type, version: version || null };
}

const LABELS: Record<string, string> = {
  [FIRST]: '1-е издание',
  [UNLIMITED]: 'Unlimited, без метки',
  shadowless: 'Shadowless',
  'no-rarity': 'без значка редкости',
  '1999-2000-copyright': '© 1999–2000',
  'no-e-reader': 'без полосы e-Reader',
  'missing-expansion-symbol': 'без значка сета',
  pokeball: 'узор Poké Ball',
  masterball: 'узор Master Ball',
  energy: 'узор энергии',
  cosmos: 'узор Cosmos',
  'cracked-ice': 'узор Cracked Ice',
  starlight: 'узор Starlight',
  tinsel: 'узор Tinsel',
  league: 'узор лиги',
  rainbow: 'узор Rainbow',
  loveball: 'узор Love Ball',
  quickball: 'узор Quick Ball',
  jumbo: 'большая карта',
  'pre-release': 'штамп Prerelease',
  prerelease: 'штамп Prerelease',
  staff: 'штамп Staff',
  'set-logo': 'штамп с логотипом сета',
  winner: 'штамп Winner',
  'player-rewards-program': 'штамп Player Rewards',
  'professor-program': 'штамп Professor Program',
};

const titled = (part: string) => part.replace(/(^|-)([a-z0-9])/g, (_, dash: string, letter: string) => `${dash ? ' ' : ''}${letter.toUpperCase()}`);

/** Версия по-русски: «1-е издание», «узор Master Ball», «штамп Prerelease, штамп Staff». */
export function versionLabel(version: string | null | undefined): string | null {
  if (!version) return null;
  return version
    .split('.')
    .map((part) => LABELS[part] ?? `штамп ${titled(part)}`)
    .join(', ');
}

const FINISH: Record<Variant, string> = { normal: 'Обычная', holo: 'Голо', reverse: 'Реверс' };

/** «Голо, 1-е издание», «Реверс, узор Master Ball», «Обычная». */
export function finishLabel(variant: Variant | undefined, version: string | null | undefined): string {
  const label = versionLabel(version);
  const finish = FINISH[variant ?? 'normal'];
  return label ? `${finish}, ${label}` : finish;
}

/** Откуда карта: по этому видно, могло ли у неё быть первое издание. */
export type PrintContext = {
  lang: CardLanguage;
  /** Каталог, из которого карта; null — карты в базе нет, известно только напечатанное */
  catalog: TcgdexLanguage | null;
  /** ID сета в каталоге или напечатанный код; пусто — на карте кода сета нет */
  setId: string | null;
  /** «ADV-P», «SV-P» и другие промо: у них первого издания не бывает */
  promo?: boolean;
  /** «Energy»: японские карты энергии меткой не отмечали */
  category?: string | null;
  /** Печати товара TCGplayer («1st Edition Holofoil», «Unlimited»), если карта оттуда */
  printings?: readonly string[] | null;
};

/** Английские сеты Wizards of the Coast с первым изданием (у Base Set 2 и Legendary Collection его не было). */
const WOTC_FIRST = /^(?:base1|base2|base3|base5|gym1|gym2|neo[1-4])$/;
const WOTC_LANGUAGES: ReadonlySet<CardLanguage> = new Set(['en', 'fr', 'de', 'it', 'es', 'pt']);

/** Японские сеты с меткой: от VS (июль 2001) до CP6 (сентябрь 2016). Промо (BW-P, XY-P) сюда не входят. */
const JA_FIRST = /^(?:VS1|web1|E[1-5]|ADV\d|PCG\d+|DP\d|DPt?\d|Pt\d|L\d[ab]?|LL|BW\d[ab]?|DS|SC|EBB|XY\d+[ab]?|CP\d)$/i;

/**
 * Могло ли у карты быть первое издание (и тогда есть смысл искать метку на фото). Метка — только
 * у части эпох: если спросить модель о современной карте, она иногда принимает за «1» знак регуляции.
 */
export function mayHaveEdition({ lang, catalog, setId, promo, category, printings }: PrintContext): boolean {
  if (printings && printings.length > 0) return printings.some((name) => /1st edition/i.test(name));
  if (promo || (setId && /-?P$/.test(setId) && setId.length > 2)) return false;
  if (lang === 'ja' || lang === 'ko') {
    if (category === 'Energy') return false;
    // Кода сета нет на картах до BW: карта вне базы может быть оттуда
    return setId ? JA_FIRST.test(setId) : catalog === null;
  }
  if (WOTC_LANGUAGES.has(lang)) return Boolean(setId && WOTC_FIRST.test(setId) && catalog === 'en');
  return false;
}

const keyOf = ({ variant, version }: CardVersion) => `${variant}:${version ?? ''}`;

export function versionKey(variant: Variant | undefined, version: string | null | undefined): string {
  return keyOf({ variant: variant ?? 'normal', version: version ?? null });
}

export function parseVersionKey(key: string): CardVersion {
  const at = key.indexOf(':');
  const variant = key.slice(0, at);
  return {
    variant: variant === 'holo' || variant === 'reverse' ? variant : 'normal',
    version: key.slice(at + 1) || null,
  };
}

/** Версии, о которых знает TCGdex. Обычная копия рядом с первым изданием — это Unlimited. */
export function knownVersions(detail: Pick<CardDetail, 'variants_detailed'> | null | undefined): CardVersion[] {
  const all = (detail?.variants_detailed ?? []).map(versionOf).filter((item): item is CardVersion => item !== null);
  const hasFirst = all.some((item) => item.version === FIRST);
  const versions = all.map((item) =>
    hasFirst && item.version === null && !all.some((other) => other.variant === item.variant && other.version === UNLIMITED)
      ? { ...item, version: UNLIMITED }
      : item,
  );
  return [...new Map(versions.map((item) => [keyOf(item), item])).values()];
}

/** Именные штампы колод чемпионатов и подобное — в конец: у большинства карт альбома не они. */
const rank = ({ version }: CardVersion) => (version === null ? 0 : version === FIRST ? 1 : version === UNLIMITED ? 2 : LABELS[version] ? 3 : 4);

/**
 * Из чего выбирать версию карты: что знает TCGdex, а где он молчит — обычная, голо и реверс, с
 * изданиями, если они возможны. Одна версия — выбирать нечего.
 */
export function versionOptions(
  detail: Pick<CardDetail, 'variants' | 'variants_detailed'> | null | undefined,
  context: PrintContext,
): CardVersion[] {
  const known = knownVersions(detail);
  if (known.length > 0) {
    const editions = known.some((item) => item.version === FIRST || item.version === UNLIMITED);
    if (editions || !mayHaveEdition(context)) return known.sort((a, b) => rank(a) - rank(b));
  }
  if (known.length === 0 && context.printings && context.printings.length > 0) {
    const printed = context.printings.map((name): CardVersion => ({
      variant: /reverse/i.test(name) ? 'reverse' : /holo|foil/i.test(name) ? 'holo' : 'normal',
      version: /1st edition/i.test(name) ? FIRST : /unlimited/i.test(name) ? UNLIMITED : null,
    }));
    return [...new Map(printed.map((item) => [keyOf(item), item])).values()].sort((a, b) => rank(a) - rank(b));
  }
  const finishes: Variant[] = known.length > 0 ? [...new Set(known.map((item) => item.variant))] : ['normal', 'holo', 'reverse'];
  if (!mayHaveEdition(context)) return finishes.map((variant) => ({ variant, version: null }));
  // У карт эпохи изданий обычного реверса не было: параллельные печати в Японии появились позже
  return finishes
    .filter((variant) => known.length > 0 || variant !== 'reverse')
    .flatMap((variant): CardVersion[] => [
      { variant, version: FIRST },
      { variant, version: UNLIMITED },
    ]);
}

/** Выбор версии для списка; текущая версия всегда есть в нём, даже если база о ней не знает. */
export function versionChoices(options: readonly CardVersion[], current: CardVersion): Array<{ value: string; label: string }> {
  const list = options.some((item) => keyOf(item) === keyOf(current)) ? options : [current, ...options];
  const editions = options.some((item) => item.version === FIRST);
  return list.map((item) => ({
    value: keyOf(item),
    label: item.version === null && editions ? `${finishLabel(item.variant, null)}, издание не указано` : finishLabel(item.variant, item.version),
  }));
}

/** Цена версии в ответе TCGdex: своя запись варианта, а в ней — своя печать TCGplayer. */
export function detailedVariant(detail: Pick<CardDetail, 'variants_detailed'>, wanted: CardVersion): DetailedVariant | null {
  const list = detail.variants_detailed ?? [];
  const exact = list.find((item) => {
    const version = versionOf(item);
    return version !== null && keyOf(version) === keyOf(wanted);
  });
  if (exact || wanted.version !== UNLIMITED) return exact ?? null;
  // Unlimited TCGdex пишет и без подтипа
  return list.find((item) => {
    const version = versionOf(item);
    return version !== null && version.variant === wanted.variant && version.version === null;
  }) ?? null;
}

/**
 * Печать среди названий JustTCG и TCGplayer («1st Edition Holofoil», «Unlimited», «Reverse Holofoil»).
 * Издание не указано — Unlimited, если оно есть: цену первого издания обычной копии показывать нельзя.
 */
export function pickPrintingName(names: readonly string[], variant: Variant, version: string | null | undefined): string | null {
  const unique = [...new Set(names)];
  const isFirst = (name: string) => /1st edition/i.test(name);
  const editions = unique.some(isFirst);
  const finish = (name: string) => {
    const reverse = /reverse/i.test(name);
    const holo = /holo|foil/i.test(name) && !reverse;
    return variant === 'reverse' ? reverse : variant === 'holo' ? holo : !reverse && !holo;
  };
  const pool = !editions ? unique : unique.filter((name) => isFirst(name) === (version === FIRST));
  if (!editions && version === FIRST) return null;
  return pool.find(finish) ?? (pool.length === 1 ? pool[0]! : null);
}
