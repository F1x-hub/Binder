import type { TcgdexLanguage } from '@/lib/languages';

/**
 * Список всех карт одного языка, который лежит внутри расширения (public/atlas/{язык}.gz): номера, имена,
 * HP, типы, атаки, художники и адреса сканов. По нему сканер находит карту без сети, а каталог показывает
 * любой сет сразу. Собирает его scripts/atlas/build.ts из открытых баз; карты, вышедшие позже, дописывает
 * в браузере src/lib/atlas/refresh.ts.
 *
 * Данные лежат столбцами: одно поле всех карт подряд, повторяющиеся строки — в словарях. Так файл
 * в несколько раз меньше, а поиск ходит по числам и не создаёт объекты для всех карт.
 */
export const ATLAS_VERSION = 1;

/**
 * Откуда карта и как она ложится в альбом. catalog — есть в каталоге приложения (TCGdex, КНР, корейский), её ID
 * там же. Остальных в каталоге нет, их добавляют как напечатаны: limitless — японские от BW, tcgplayer — старые
 * японские колоды и промо и английские колоды чемпионатов, list — карты, которые есть только в официальных базах.
 */
export const ATLAS_SOURCES = ['catalog', 'limitless', 'tcgplayer', 'list'] as const;
export type AtlasSource = (typeof ATLAS_SOURCES)[number];

/** Где есть скан карты (биты): адрес собирается из ID, кода сета или товара. */
export const SCAN_TCGDEX = 1;
export const SCAN_LIMITLESS = 2;
export const SCAN_TCGPLAYER = 4;

/** Печати карты (биты). */
export const VARIANT_NORMAL = 1;
export const VARIANT_HOLO = 2;
export const VARIANT_REVERSE = 4;
export const VARIANT_FIRST = 8;

export type AtlasCategory = 'Pokemon' | 'Trainer' | 'Energy';

export type AtlasSet = {
  index: number;
  id: string;
  /** Имя в каталоге; у карт вне каталога — код или английское имя товара */
  name: string;
  /** Английское имя из источника, если его нет в таблице src/lib/set-names-data.ts */
  english: string | null;
  /** Что напечатано после дроби у большинства карт: «165», «SV-P» */
  total: string | null;
  /** Сокращение с карты, если это не ID: «OBF» */
  code: string | null;
  date: string | null;
  /** ID серии в каталоге: из него и ID сета складывается адрес скана TCGdex */
  serie: string | null;
  /** Код сета в Limitless, если там есть сканы */
  limitless: string | null;
  /** Группа TCGplayer: под ней лежат цены всего сета */
  group: number | null;
  /** Карты здесь не все: состава сета нет ни в одной выгрузке, его читают с официального сайта (src/lib/atlas/site.ts) */
  partial: boolean;
  /** Карты сета в списке: [from, to) */
  from: number;
  to: number;
};

export type AtlasCard = {
  index: number;
  /** ID в каталоге, а у карт вне его — «lt:MBG-3», «tp:612915», «al:DP1-DPBP#269» */
  id: string;
  source: AtlasSource;
  set: AtlasSet;
  number: string;
  total: string | null;
  name: string;
  english: string | null;
  hp: number | null;
  types: string[];
  dexIds: number[];
  category: AtlasCategory | null;
  /** «Basic», «Stage1», «VMAX» у покемона, «Supporter» у тренера, «Normal» и «Special» у энергии */
  kind: string | null;
  rarity: string | null;
  illustrator: string | null;
  /** Имена атак, как напечатаны, и английские */
  attacks: string[];
  attacksEnglish: string[];
  /** Товар TCGplayer */
  product: number | null;
  variants: number;
  scans: number;
  /** Скан по своему адресу (официальные базы) */
  path: string | null;
  /** Что напечатано на карте, если в каталоге номер другой: «4/102» у карты «CC002» из Celebrations */
  printed: string | null;
};

/** Файл: сеты и столбцы карт. Нули в столбцах — «нет» или «как обычно». */
export type AtlasData = {
  v: number;
  lang: TcgdexLanguage;
  built: string;
  sets: Array<{
    id: string;
    name: string;
    english?: string;
    total?: string;
    code?: string;
    date?: string;
    serie?: string;
    limitless?: string;
    group?: number;
    /** Пустой сет неполон и без этой отметки */
    partial?: true;
    cards: number;
  }>;
  dict: {
    names: string[];
    /** Английское имя по порядку names: номер в english плюс один */
    namesEnglish: number[];
    namesDex: Array<number | number[]>;
    english: string[];
    types: string[];
    kinds: string[];
    rarities: string[];
    illustrators: string[];
    attacks: string[];
    /** Начала адресов: в столбце path после номера начала идёт остаток */
    paths: string[];
  };
  cards: {
    /** Номер; 0 — следующий за предыдущим */
    number: Array<string | 0>;
    /** ID, если он не выводится из сета и номера */
    id: Array<string | 0>;
    source: number[];
    total: Array<string | 0>;
    name: number[];
    english: number[];
    hp: number[];
    type: number[];
    kind: number[];
    rarity: number[];
    illustrator: number[];
    attacks: number[];
    attacksEnglish: number[];
    /** Товар TCGplayer: разница с предыдущим товаром, 0 — товара нет */
    product: number[];
    variants: number[];
    scans: number[];
    path: Array<string | 0>;
    /** Напечатанный номер по месту карты: такие карты редки */
    printed: Record<string, string>;
  };
};

/** Карта до упаковки. */
export type AtlasCardInput = Omit<AtlasCard, 'index' | 'set'>;
export type AtlasSetInput = Omit<AtlasSet, 'index' | 'from' | 'to' | 'partial'> & { cards: AtlasCardInput[]; /** null — источник этого не знает */ partial: boolean | null };

/** Следующий номер той же ширины: «009» → «010»; не число — null. */
export function nextNumber(number: string): string | null {
  return /^\d{1,6}$/.test(number) ? String(Number(number) + 1).padStart(number.length, '0') : null;
}

/** ID карты, который выводится из сета, номера и товара: в файл он не пишется. */
function derivedId(source: AtlasSource, set: { id: string; limitless: string | null }, number: string, product: number | null): string {
  if (source === 'catalog') return `${set.id}-${number}`;
  if (source === 'limitless') return `lt:${set.limitless ?? set.id}-${number.replace(/^0+(?=\d)/, '')}`;
  if (source === 'tcgplayer') return `tp:${product ?? 0}`;
  return `al:${set.id}-${number}`;
}

/** Словарь: строка → номер, по порядку появления. Нулевой номер — «нет». */
class Dictionary {
  readonly values: string[];
  private readonly known: Map<string, number>;

  constructor(values: readonly string[] = []) {
    this.values = [...values];
    this.known = new Map(values.map((value, at) => [value, at + 1]));
  }

  /** Номер плюс один; пустая строка — ноль */
  add(value: string | null | undefined): number {
    if (!value) return 0;
    const found = this.known.get(value);
    if (found !== undefined) return found;
    this.values.push(value);
    this.known.set(value, this.values.length);
    return this.values.length;
  }
}

const LIST_SEPARATOR = '\n';
const PATH_SEPARATOR = '|';

/** Адрес скана делится на начало (в словарь) и остаток после последней косой черты. */
function splitPath(path: string): [string, string] {
  const at = path.lastIndexOf('/') + 1;
  return [path.slice(0, at), path.slice(at)];
}

/** Столбцы, которые у нетронутого сета переписываются как есть: их числа зависят только от словарей и самого сета. */
const COPIED = ['number', 'id', 'source', 'total', 'name', 'english', 'hp', 'type', 'kind', 'rarity', 'illustrator', 'attacks', 'attacksEnglish', 'variants', 'scans', 'path'] as const;

/**
 * Упаковать сеты в файл списка. base — готовый список, который пополняют: его сеты (AtlasSet) переписываются столбцами,
 * словари продолжаются, упаковываются только новые карты.
 */
export function packAtlas(lang: TcgdexLanguage, sets: ReadonlyArray<AtlasSetInput | AtlasSet>, built: string, base: Atlas | null = null): AtlasData {
  const before = base?.data.dict;
  const names = new Dictionary(before?.names);
  const [english, types, kinds, rarities, illustrators, attacks, paths] = (['english', 'types', 'kinds', 'rarities', 'illustrators', 'attacks', 'paths'] as const).map((key) => new Dictionary(before?.[key])) as [
    Dictionary, Dictionary, Dictionary, Dictionary, Dictionary, Dictionary, Dictionary,
  ];
  const namesEnglish: number[] = [...(before?.namesEnglish ?? [])];
  const namesDex: Array<number | number[]> = [...(before?.namesDex ?? [])];
  const cards: AtlasData['cards'] = {
    number: [], id: [], source: [], total: [], name: [], english: [], hp: [], type: [], kind: [], rarity: [], illustrator: [],
    attacks: [], attacksEnglish: [], product: [], variants: [], scans: [], path: [], printed: {},
  };
  let lastProduct = 0;
  const addProduct = (product: number | null) => {
    cards.product.push(product ? product - lastProduct || 1e9 : 0);
    if (product) lastProduct = product;
  };
  const copy = (atlas: Atlas, { from, to }: AtlasSet) => {
    const start = cards.number.length - from;
    for (const key of COPIED) {
      const column: Array<string | number> = cards[key];
      for (let i = from; i < to; i++) column.push(atlas.data.cards[key][i]!);
    }
    for (let i = from; i < to; i++) {
      addProduct(atlas.productOf(i));
      const printed = atlas.data.cards.printed[i];
      if (printed) cards.printed[start + i] = printed;
    }
  };
  for (const set of sets) {
    if (!('cards' in set)) {
      copy(base!, set);
      continue;
    }
    let previous: string | null = null;
    for (const card of set.cards) {
      const before = names.values.length;
      const name = names.add(card.name);
      const translated = english.add(card.english);
      if (names.values.length > before) {
        namesEnglish.push(translated);
        namesDex.push(card.dexIds.length === 1 ? card.dexIds[0]! : card.dexIds.length === 0 ? 0 : card.dexIds);
      }
      // Вид покемона хранится при имени: где его не знает одна база, знает другая
      else if (card.dexIds.length > 0 && namesDex[name - 1] === 0) namesDex[name - 1] = card.dexIds.length === 1 ? card.dexIds[0]! : card.dexIds;
      const usual = namesEnglish[name - 1] ?? 0;
      cards.number.push(previous !== null && nextNumber(previous) === card.number ? 0 : card.number);
      previous = card.number;
      cards.id.push(derivedId(card.source, set, card.number, card.product) === card.id ? 0 : card.id);
      cards.source.push(ATLAS_SOURCES.indexOf(card.source));
      cards.total.push(card.total === set.total ? 0 : (card.total ?? '-'));
      cards.name.push(name);
      // 0 — обычный перевод этого имени, -1 — перевода у этой карты нет
      cards.english.push(translated === usual ? 0 : translated || -1);
      cards.hp.push(card.hp ?? 0);
      cards.type.push(types.add(card.types.join(',')));
      cards.kind.push(kinds.add(card.category ? `${card.category}${PATH_SEPARATOR}${card.kind ?? ''}` : null));
      cards.rarity.push(rarities.add(card.rarity));
      cards.illustrator.push(illustrators.add(card.illustrator));
      cards.attacks.push(attacks.add(card.attacks.join(LIST_SEPARATOR)));
      cards.attacksEnglish.push(attacks.add(card.attacksEnglish.join(LIST_SEPARATOR)));
      addProduct(card.product);
      cards.variants.push(card.variants);
      cards.scans.push(card.scans);
      if (card.path) {
        const [start, rest] = splitPath(card.path);
        cards.path.push(`${paths.add(start)}${PATH_SEPARATOR}${rest}`);
      } else cards.path.push(0);
      if (card.printed) cards.printed[cards.number.length - 1] = card.printed;
    }
  }
  return {
    v: ATLAS_VERSION,
    lang,
    built,
    sets: sets.map((set) => ({
      id: set.id,
      name: set.name,
      ...(set.english ? { english: set.english } : {}),
      ...(set.total ? { total: set.total } : {}),
      ...(set.code ? { code: set.code } : {}),
      ...(set.date ? { date: set.date } : {}),
      ...(set.serie ? { serie: set.serie } : {}),
      ...(set.limitless ? { limitless: set.limitless } : {}),
      ...(set.group ? { group: set.group } : {}),
      ...(set.partial ? { partial: true } : {}),
      cards: 'cards' in set ? set.cards.length : set.to - set.from,
    })),
    dict: {
      names: names.values, namesEnglish, namesDex, english: english.values, types: types.values, kinds: kinds.values,
      rarities: rarities.values, illustrators: illustrators.values, attacks: attacks.values, paths: paths.values,
    },
    cards,
  };
}

/** Список карт языка в памяти. Объект карты создаётся по запросу, поиск ходит по столбцам. */
export class Atlas {
  readonly lang: TcgdexLanguage;
  readonly built: string;
  readonly sets: readonly AtlasSet[];
  readonly size: number;
  readonly data: AtlasData;
  /** Номер карты строкой: в файле подряд идущие номера сжаты */
  readonly numbers: readonly string[];
  /** Номер сета каждой карты */
  readonly setIndex: Uint16Array;
  private readonly products: Uint32Array;
  private ids: Map<string, number> | null = null;
  private setIds: Map<string, AtlasSet> | null = null;

  constructor(data: AtlasData) {
    this.data = data;
    this.lang = data.lang;
    this.built = data.built;
    let from = 0;
    this.sets = data.sets.map((set, index) => {
      const to = from + set.cards;
      const result: AtlasSet = {
        index, id: set.id, name: set.name, english: set.english ?? null, total: set.total ?? null, code: set.code ?? null,
        date: set.date ?? null, serie: set.serie ?? null, limitless: set.limitless ?? null, group: set.group ?? null, partial: set.partial ?? set.cards === 0, from, to,
      };
      from = to;
      return result;
    });
    this.size = data.cards.number.length;
    const numbers = new Array<string>(this.size);
    this.setIndex = new Uint16Array(this.size);
    this.products = new Uint32Array(this.size);
    let product = 0;
    for (const set of this.sets) {
      for (let i = set.from; i < set.to; i++) {
        this.setIndex[i] = set.index;
        const written = data.cards.number[i]!;
        numbers[i] = written === 0 ? nextNumber(numbers[i - 1]!)! : written;
        const step = data.cards.product[i]!;
        if (step !== 0) {
          product += step === 1e9 ? 0 : step;
          this.products[i] = product;
        }
      }
    }
    this.numbers = numbers;
  }

  /** ID карты без создания объекта */
  idOf(index: number): string {
    const written = this.data.cards.id[index]!;
    if (written !== 0) return written;
    const set = this.sets[this.setIndex[index]!]!;
    return derivedId(this.sourceOf(index), set, this.numbers[index]!, this.products[index]! || null);
  }

  sourceOf(index: number): AtlasSource {
    return ATLAS_SOURCES[this.data.cards.source[index]!]!;
  }

  totalOf(index: number): string | null {
    const written = this.data.cards.total[index]!;
    if (written === 0) return this.sets[this.setIndex[index]!]!.total;
    return written === '-' ? null : written;
  }

  englishOf(index: number): string | null {
    const own = this.data.cards.english[index]!;
    if (own === -1) return null;
    const at = own || this.data.dict.namesEnglish[this.data.cards.name[index]! - 1]!;
    return at ? this.data.dict.english[at - 1]! : null;
  }

  nameOf(index: number): string {
    return this.data.dict.names[this.data.cards.name[index]! - 1] ?? '';
  }

  productOf(index: number): number | null {
    return this.products[index]! || null;
  }

  dexOf(index: number): number[] {
    const value = this.data.dict.namesDex[this.data.cards.name[index]! - 1];
    return !value ? [] : Array.isArray(value) ? value : [value];
  }

  card(index: number): AtlasCard {
    const { cards, dict } = this.data;
    const list = (at: number) => (at ? dict.attacks[at - 1]!.split(LIST_SEPARATOR) : []);
    const [category, kind] = cards.kind[index] ? dict.kinds[cards.kind[index]! - 1]!.split(PATH_SEPARATOR) : [];
    const path = cards.path[index]!;
    const cut = path === 0 ? -1 : path.indexOf(PATH_SEPARATOR);
    return {
      index,
      id: this.idOf(index),
      source: this.sourceOf(index),
      set: this.sets[this.setIndex[index]!]!,
      number: this.numbers[index]!,
      total: this.totalOf(index),
      name: this.nameOf(index),
      english: this.englishOf(index),
      hp: cards.hp[index]! || null,
      types: cards.type[index] ? dict.types[cards.type[index]! - 1]!.split(',') : [],
      dexIds: this.dexOf(index),
      category: (category as AtlasCategory | undefined) ?? null,
      kind: kind || null,
      rarity: cards.rarity[index] ? dict.rarities[cards.rarity[index]! - 1]! : null,
      illustrator: cards.illustrator[index] ? dict.illustrators[cards.illustrator[index]! - 1]! : null,
      attacks: list(cards.attacks[index]!),
      attacksEnglish: list(cards.attacksEnglish[index]!),
      product: this.productOf(index),
      variants: cards.variants[index]!,
      scans: cards.scans[index]!,
      path: path === 0 ? null : (dict.paths[Number(path.slice(0, cut)) - 1] ?? '') + path.slice(cut + 1),
      printed: cards.printed[index] ?? null,
    };
  }

  cardsOf(set: AtlasSet): AtlasCard[] {
    return Array.from({ length: set.to - set.from }, (_, step) => this.card(set.from + step));
  }

  /** Место карты по ID; -1 — такой карты нет */
  find(id: string): number {
    if (!this.ids) {
      this.ids = new Map();
      for (let i = 0; i < this.size; i++) this.ids.set(this.idOf(i), i);
    }
    return this.ids.get(id) ?? -1;
  }

  set(id: string): AtlasSet | null {
    this.setIds ??= new Map(this.sets.map((set) => [set.id, set]));
    return this.setIds.get(id) ?? null;
  }
}
