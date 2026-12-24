import { asiaRegionOf, asiaSets } from '@/lib/asia-tw';
import { additionsFor, savedAdditions } from '@/lib/atlas/additions';
import { NAMED_BY_JAPANESE, nameByJapanese, placesOf, translator } from '@/lib/atlas/english';
import { SCAN_LIMITLESS, type Atlas, type AtlasCardInput, type AtlasSet, type AtlasSetInput } from '@/lib/atlas/format';
import { growAtlas } from '@/lib/atlas/grow';
import { catalogInput, emptyCard, emptySet, pad, type CatalogFacts } from '@/lib/atlas/input';
import { atlasNow, openAtlas, subscribeAtlas } from '@/lib/atlas/load';
import { fillFromProduct, isGroupOf, isProductOf, productInput, usualPrints, type Product } from '@/lib/atlas/product';
import { cnCatalog } from '@/lib/cn-catalog';
import { koCatalog } from '@/lib/ko-catalog';
import { CATALOG_LANGUAGES, type TcgdexLanguage } from '@/lib/languages';
import { tcgdexJaLimitless } from '@/lib/limitless';
import { limitlessInput, limitlessKind, limitlessSet, limitlessSets, printedName } from '@/lib/limitless-set';
import { normalizeNumber } from '@/lib/matching';
import { groupProducts, productGroups, TCGPLAYER_JAPAN, type ProductGroup } from '@/lib/tcgcsv';
import { isPocketId, tcgdexApi, type SetBrief } from '@/lib/tcgdex';

/**
 * Списки карт (src/lib/atlas/format.ts) лежат внутри расширения и стареют: выходят новые сеты, у промо — новые
 * номера. Раз в сутки браузер сверяет открытый список с источниками (обычно один-два запроса на язык) и дочитывает то,
 * чего в нём нет: дальше эти карты находит сканер, а их сет открывается в каталоге, как любой другой. Дочитанное
 * хранится в IndexedDB и приклеивается к списку при открытии (src/lib/atlas/load.ts).
 */
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** Новый сет заполняется у источников не сразу: сначала сам сет, потом карты, их HP и сканы. Столько ждём до следующего чтения. */
const PAUSE = 3 * DAY;

type Job = {
  atlas: Atlas;
  /** Что уже прочитано: сколько карт обещал источник или когда он менялся; у прочитанного не до конца — когда читали */
  seen: Record<string, number>;
  /** Добавленные раньше карты по сетам, если их пора перечитать */
  again: ReadonlyMap<string, ReadonlySet<string>>;
  add: (set: AtlasSetInput) => void;
};

const resting = (mark: number | undefined): boolean => Date.now() - (mark ?? 0) < PAUSE;

const SOURCES: Record<TcgdexLanguage, ReadonlyArray<(job: Job) => Promise<void>>> = {
  // Каждый следующий источник дополняет то, что дал прежний
  en: [fromTcgdex, fromProducts],
  ja: [fromTcgdex, fromLimitless, fromProducts],
  'zh-cn': [fromChina],
  'zh-tw': [fromTcgdex, fromAsia],
  ko: [fromKorea],
  id: [fromTcgdex, fromAsia],
  th: [fromTcgdex, fromAsia],
};

const last = new Map<TcgdexLanguage, Promise<boolean>>();

/**
 * Дочитать в список то, чего в нём нет, если его не сверяли maxAge. true — появились новые карты. Сверки одного языка идут
 * по очереди: вторая увидит, что список уже свежий, и ничего не спросит.
 */
export function refreshAtlas(lang: TcgdexLanguage, maxAge = DAY): Promise<boolean> {
  const task = (last.get(lang) ?? Promise.resolve(false)).then(() => refresh(lang, maxAge)).catch(() => false);
  last.set(lang, task);
  return task;
}

async function refresh(lang: TcgdexLanguage, maxAge: number): Promise<boolean> {
  const opened = await openAtlas(lang);
  if (!opened) return false;
  const now = Date.now();
  const before = additionsFor(opened, await savedAdditions(lang));
  if (now - before.checkedAt < maxAge) {
    // Список могла дочитать другая страница: поп-ап рядом со вкладкой
    await growAtlas(lang);
    return false;
  }

  const seen = { ...before.seen };
  const reread = !resting(before.readAt);
  const again = new Map(reread ? before.sets.map((set) => [set.id, new Set(set.cards.map(({ id }) => id))]) : []);
  let failed = false;
  let changed = false;
  const grow = async (sets: readonly AtlasSetInput[]) => {
    if (sets.length === 0) return;
    changed = true;
    await growAtlas(lang, sets);
  };
  for (const source of SOURCES[lang]) {
    const added: AtlasSetInput[] = [];
    // Что источник успел отдать до ошибки, остаётся: прочитанное он уже отметил
    await source({ atlas: atlasNow(lang)!, seen, again, add: (set) => added.push(set) }).catch(() => (failed = true));
    if (NAMED_BY_JAPANESE.has(lang) && added.some((set) => set.cards.length > 0)) {
      await refreshAtlas('ja');
      await nameByJapanese(lang, added);
    }
    await grow(added);
  }
  // Свои отметки за это время мог оставить и открытый сет: из здешних пишутся только новые
  const read = Object.fromEntries(Object.entries(seen).filter(([key, value]) => before.seen[key] !== value));
  await growAtlas(lang, [], (saved) => ({
    // Источник не ответил — следующая сверка через час, а не через сутки
    checkedAt: failed ? now - DAY + HOUR : now,
    readAt: reread && !failed ? now : saved.readAt,
    seen: { ...saved.seen, ...read },
  }));
  return changed;
}

/** Открытые списки сверяются в тихую минуту после открытия страницы и когда к вкладке вернулись. */
export function keepListsFresh(): void {
  const waiting = new Set<TcgdexLanguage>();
  const opened = () => CATALOG_LANGUAGES.filter((lang) => atlasNow(lang));
  const watch = () => {
    for (const lang of opened()) {
      if (waiting.has(lang)) continue;
      waiting.add(lang);
      setTimeout(() => void refreshAtlas(lang), 8000);
    }
  };
  subscribeAtlas(watch);
  watch();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') for (const lang of opened()) void refreshAtlas(lang);
  });
}

// ---- TCGdex ----

/** Сеты TCGdex, которые в списке лежат под другим кодом: сами они там пустые. */
const TWICE = new Set(['PCG10', 'L1a', 'L1b', 'L2', 'L3']);
/** Сетов в одном запросе. */
const SETS_AT_ONCE = 10;

/** Сеты, где у TCGdex карт стало больше, чем в списке. */
async function fromTcgdex({ atlas, seen, again, add }: Job): Promise<void> {
  const { lang } = atlas;
  const wanted = (await tcgdexApi.sets(lang)).filter(({ id, name, cardCount: { total } }) => {
    if (isPocketId(id) || total === 0 || (lang === 'ja' && TWICE.has(id))) return false;
    if (again.has(id)) return true;
    if (seen[id] === total || resting(seen[id])) return false;
    const own = atlas.set(id);
    if (own) return total > countWhere(atlas, own, (at) => atlas.sourceOf(at) === 'catalog');
    const code = lang === 'ja' ? tcgdexJaLimitless(id, name) : null;
    return !code || !atlas.sets.some((set) => set.limitless === code);
  });
  let translate: ((name: string) => string | null) | null = null;
  for (let at = 0; at < wanted.length; at += SETS_AT_ONCE) {
    const part = wanted.slice(at, at + SETS_AT_ONCE);
    const read = await tcgdexApi.setCards(part.map(({ id }) => id), lang);
    for (const brief of part) {
      const { id, name, cardCount } = brief;
      const cards = read.get(id)!;
      const own = atlas.set(id);
      const places = placesOf(atlas, [own]);
      const fresh = cards.filter((card) => {
        if (atlas.find(card.id) >= 0) return again.get(id)?.has(card.id);
        const same = places.get(normalizeNumber(card.localId));
        // Карта уже есть из другой базы: оттуда приходят только имя и тип
        return !same || (same.source !== 'catalog' && !same.hp && same.attacks.length === 0);
      });
      if (fresh.length > 0) {
        const about = own?.total && own.date ? {} : await aboutSet(brief, lang);
        const total = own?.total ?? about.total ?? null;
        const english = lang === 'en' ? (value: string) => value.trim() : (translate ??= translator(atlas));
        const added = fresh.map((card): AtlasCardInput => {
          const input = catalogInput(card, { total, english: english(card.name) });
          const same = atlas.find(card.id) < 0 ? places.get(normalizeNumber(card.localId)) : undefined;
          return same ? { ...input, id: same.id, source: same.source, number: same.number, name: same.name, english: same.english, scans: 0 } : input;
        });
        add(emptySet({ name, ...about, id, cards: added }));
      }
      seen[id] = cards.length < cardCount.total ? Date.now() : cardCount.total;
    }
  }
}

async function aboutSet({ id }: SetBrief, lang: TcgdexLanguage): Promise<Partial<AtlasSetInput>> {
  const { name, cardCount, releaseDate, serie, abbreviation } = await tcgdexApi.set(id, lang);
  const official = cardCount.official ? String(cardCount.official) : null;
  return {
    name,
    // На азиатских картах число карт печатают из трёх знаков: «012/080»
    total: official && lang !== 'en' ? pad(official) : official,
    code: abbreviation?.official ?? null,
    date: releaseDate ?? null,
    serie: serie?.id ?? null,
    limitless: lang === 'ja' ? tcgdexJaLimitless(id, name) : null,
  };
}

function countWhere(atlas: Atlas, { from, to }: AtlasSet, fits: (index: number) => boolean): number {
  let count = 0;
  for (let at = from; at < to; at++) if (fits(at)) count++;
  return count;
}

// ---- Limitless ----

/** Японские сеты Limitless: колоды и промо, которых нет в TCGdex, а у остальных — английские имена и сканы. */
async function fromLimitless({ atlas, seen, again, add }: Job): Promise<void> {
  let translate: ((name: string) => string | null) | null = null;
  for (const { code, english, date, count } of await limitlessSets()) {
    const known = atlas.sets.filter((set) => set.limitless === code);
    const own = known[0] ?? atlas.set(code);
    const key = `lt:${code}`;
    const have = known.reduce((sum, set) => sum + countWhere(atlas, set, (at) => (atlas.data.cards.scans[at]! & SCAN_LIMITLESS) !== 0), 0);
    // Пока Limitless не сосчитал карты нового сета, видно только, что сет есть
    const due = count === null ? !resting(seen[key]) : count > have && count !== seen[key];
    if (!due && !(own && again.has(own.id))) continue;
    const set = await limitlessSet(code);
    if (set) {
      const places = placesOf(atlas, known.length > 0 ? known : [own]);
      const cards = set.cards.flatMap((card): AtlasCardInput[] => {
        const same = places.get(normalizeNumber(card.number));
        // «ボスの指令» Limitless до английского выхода переводит по-своему, а в списке у переиздания имя официальное
        const english = (translate ??= translator(atlas))(card.name) ?? card.englishName;
        if (!same) return [{ ...limitlessInput(card, code), english }];
        if (same.set.id !== own?.id || (same.scans & SCAN_LIMITLESS && same.english)) return [];
        const { id, source, number, name } = same;
        return [emptyCard({ id, source, number, name: printedName(name, card.name), english: same.english ?? english, kind: same.kind ?? limitlessKind(card).kind, rarity: same.rarity ?? card.rarity, scans: SCAN_LIMITLESS })];
      });
      if (cards.length > 0) add(emptySet({ id: own?.id ?? code, name: set.name, english, date, limitless: code, cards }));
    }
    seen[key] = count ?? Date.now();
  }
}

// ---- Тайвань, Индонезия, Таиланд ----

/**
 * Сеты официального сайта, которых в списке нет: TCGdex узнаёт о них через год или никогда. Сет встаёт в каталог сразу,
 * а карты читаются с сайта, когда его откроют (src/lib/atlas/site.ts). Дата — когда сет появился.
 */
async function fromAsia({ atlas, add }: Job): Promise<void> {
  const known = new Set(atlas.sets.map(({ id }) => id.toLowerCase()));
  for (const { code, name } of await asiaSets(asiaRegionOf(atlas.lang)!)) {
    if (!known.has(code.toLowerCase())) add(emptySet({ id: code, name, date: new Date().toISOString().slice(0, 7) }));
  }
}

// ---- Китай и Корея ----

/** Издание для КНР: вся база одним файлом, 4 МБ. Он обновляется раз в несколько недель и читается, только когда изменился. */
async function fromChina({ atlas, seen, add }: Job): Promise<void> {
  const changed = await cnCatalog.changedAt();
  if (changed <= (seen.data ?? Date.parse(atlas.built))) return;
  const sets = await cnCatalog.fresh();
  const translate = translator(atlas);
  for (const { id, name, releaseDate, serie, cards } of sets) {
    const fresh = cards.filter((card) => atlas.find(card.id) < 0);
    if (fresh.length === 0) continue;
    const added = fresh.map((card) => {
      const total = card.number.includes('/') ? card.number.slice(card.number.indexOf('/') + 1).trim() : null;
      return catalogInput({ ...(card.facts as CatalogFacts), id: card.id, localId: card.localId, name: card.name }, { total, english: translate(card.name), path: card.prints[0]?.i ?? null });
    });
    add(emptySet({ id, name, date: releaseDate, serie, total: usual(added.map((card) => card.total)), cards: added }));
  }
  seen.data = changed;
}

/** Общие папки корейской выгрузки: в списке эти карты разложены по кодам промо. */
const LOOSE = /^(?:promo|dppromo|no_set|none)$/;

/** Корейские сеты, которых в списке нет: каждый — один файл или по файлу на карту. */
async function fromKorea({ atlas, seen, add }: Job): Promise<void> {
  const known = new Set(atlas.sets.map((set) => set.id.toLowerCase()));
  const missing = (await koCatalog.sets()).filter(({ id }) => !LOOSE.test(id) && !known.has(id.toLowerCase()) && !resting(seen[id]));
  if (missing.length === 0) return;
  const translate = translator(atlas);
  // Тренеров с новым именем переводит японская карта: выгрузка знает её имя
  await refreshAtlas('ja');
  const ja = await openAtlas('ja');
  const translateJapanese = ja && translator(ja);
  for (const { id } of missing) {
    seen[id] = Date.now();
    // Папка бывает и недописанной: остальные сеты её не ждут
    const set = await koCatalog.full(id).catch(() => null);
    // У ce-dric файл бывает назван иначе, чем сам сет
    if (!set || known.has(set.id.toLowerCase())) continue;
    const total = pad(String(set.official));
    const cards = set.cards.map((card) => {
      const english = translate(card.name) ?? translateJapanese?.(card.japanese ?? '') ?? null;
      return catalogInput({ ...(card.facts as CatalogFacts), id: card.id, localId: pad(card.localId), name: card.name }, { total, english, path: card.image ?? null });
    });
    add(emptySet({ id: set.id, name: /「([^」]+)」/.exec(set.name)?.[1] ?? set.name, date: set.releaseDate, serie: set.serie, total, cards }));
  }
}

/** Самое частое значение. */
function usual(values: ReadonlyArray<string | null>): string | null {
  const counts = new Map<string, number>();
  for (const value of values) if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

// ---- Товары TCGplayer ----

const CATEGORY: Partial<Record<TcgdexLanguage, number>> = { en: 3, ja: TCGPLAYER_JAPAN };
/** Групп за одну сверку: TCGplayer правит и старые сеты, по две-три в день. */
const GROUPS_AT_ONCE = 6;
/** Выгрузки для списка скачивают за день-два до его сборки. */
const BEFORE_BUILD = 3 * DAY;
/** Столько после выхода ждём сет от основных баз. Не появился — его знает только TCGplayer: карты McDonald's, подарочные наборы. */
const ALONE = 45 * DAY;

const plain = (text: string | null) => (text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
/** «M8: Имя сета» — без кода. */
const groupName = (group: ProductGroup) => group.name.replace(/^[^:]{1,12}:\s*/, '');

/** Группа TCGplayer нового сета: код в начале имени («M8: …»), код группы или имя после двоеточия. */
function groupOf(groups: readonly ProductGroup[], { id, name, code, limitless }: Pick<AtlasSet, 'id' | 'name' | 'code' | 'limitless'>): ProductGroup | undefined {
  const codes = new Set([id, code, limitless].map(plain).filter(Boolean));
  return groups.find((group) => codes.has(plain(group.code)) || codes.has(plain(/^([^:]{1,12}):/.exec(group.name)?.[1] ?? '')) || plain(groupName(group)) === plain(name));
}

/**
 * Сеты, которые поменялись у TCGplayer после сборки списка. Картам товары дают цену всего сета одним файлом
 * (src/lib/set-prices.ts), скан и официальное английское имя, а секретные карты нового японского сета первое время
 * есть только там: они встают в сет своими картами.
 */
async function fromProducts({ atlas, seen, add }: Job): Promise<void> {
  const category = CATEGORY[atlas.lang]!;
  const groups = await productGroups(category);
  const fresh = new Set((await savedAdditions(atlas.lang))?.sets.map(({ id }) => id));
  const linked = new Map(
    atlas.sets.flatMap((set) => {
      const group = set.group ?? (fresh.has(set.id) ? groupOf(groups, set)?.id : null);
      return group ? [[group, set] as const] : [];
    }),
  );
  const since = Date.parse(atlas.built) - BEFORE_BUILD;
  const due = groups.filter(({ id, published, changed }) => {
    const [set, mark] = [linked.get(id), seen[`tp:${id}`]];
    if (set && fresh.has(set.id)) return changed !== mark;
    const out = Date.parse(published ?? '');
    return changed > (mark ?? since) && (set !== undefined || (out > since - ALONE && out < Date.now() - ALONE));
  });
  for (const group of due.sort((a, b) => (b.published ?? '').localeCompare(a.published ?? '')).slice(0, GROUPS_AT_ONCE)) {
    const products = await groupProducts(category, group.id);
    const set = linked.get(group.id);
    const cards = productCards(atlas, set, products, !set || fresh.has(set.id));
    if (cards.length > 0) {
      const about = set ? { id: set.id, name: set.name } : { id: `tp${group.id}`, name: groupName(group), english: groupName(group), date: group.published };
      add(emptySet({ ...about, total: set?.total ?? usual(cards.map((card) => card.total)), group: group.id, cards }));
    }
    seen[`tp:${group.id}`] = group.changed;
  }
}

/** Карты сета, о которых товары говорят новое, и карты, которых в нём нет. fresh — сет дочитан браузером, имена в нём ещё не официальные. */
export function productCards(atlas: Atlas, set: AtlasSet | undefined, products: readonly Product[], fresh: boolean): AtlasCardInput[] {
  const own = set ? atlas.cardsOf(set).map(({ index: _index, set: _set, ...card }): AtlasCardInput => card) : [];
  const places = Map.groupBy(own, (card) => normalizeNumber(card.number));
  const cardsAt = (product: Product) => places.get(normalizeNumber(product.number!)) ?? [];
  const prints = usualPrints(products);
  if (!isGroupOf(prints, own.length, cardsAt)) return [];

  const known = new Set<number | null>();
  /** Имена в остальных сетах: у переиздания имя уже официальное */
  const elsewhere = new Map<string, string>();
  for (let at = 0; at < atlas.size; at++) {
    known.add(atlas.productOf(at));
    const english = set && at >= set.from && at < set.to ? null : atlas.englishOf(at);
    if (english) elsewhere.set(atlas.nameOf(at), english);
  }
  const changed = new Set<AtlasCardInput>();
  const added: AtlasCardInput[] = [];
  for (const product of prints) {
    if (known.has(product.id)) continue;
    const card = cardsAt(product).find((item) => !item.product && isProductOf(item, product));
    if (card) {
      if (fresh) card.english = elsewhere.get(card.name) ?? null;
      fillFromProduct(card, product);
      changed.add(card);
    } else if (cardsAt(product).length === 0) {
      const input = productInput(product);
      places.set(normalizeNumber(input.number), [input]);
      added.push(input);
    }
  }
  if (atlas.lang === 'en') {
    for (const card of [...changed, ...added]) {
      if (card.attacks.length === 0) card.attacks = card.attacksEnglish;
      card.attacksEnglish = [];
    }
  } else for (const card of added) namePrinted(atlas, own, card);
  const total = set?.total ?? usual(prints.map((product) => product.total));
  if (fresh && total) for (const card of own) if (!card.total) changed.add(Object.assign(card, { total }));
  return [...changed, ...added];
}

/** Как карта названа на самой карте, TCGplayer не говорит: у секретной карты то же имя, что у обычной, иначе — как у последней тёзки. */
function namePrinted(atlas: Atlas, own: readonly AtlasCardInput[], card: AtlasCardInput): void {
  let twin = own.find(({ english, hp }) => english === card.english && hp === card.hp);
  if (twin) card.attacks = twin.attacks;
  for (let at = atlas.size - 1; at >= 0 && !twin; at--) if (atlas.englishOf(at) === card.english) twin = atlas.card(at);
  if (twin) [card.name, card.dexIds] = [twin.name, twin.dexIds];
}
