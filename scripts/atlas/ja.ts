import type { AtlasCardInput, AtlasSetInput } from '@/lib/atlas/format';
import { SCAN_LIMITLESS, SCAN_TCGDEX } from '@/lib/atlas/format';
import { tcgdexJaLimitless } from '@/lib/limitless';
import { limitlessInput, limitlessKind, printedName } from '@/lib/limitless-set';
import { ORIGINAL_FIXES } from '@/lib/set-names-data';
import { coreName, nameSimilarity, searchName } from '@/lib/matching';
import {
  bare, catalogInput, damagesOf, emptySet, mostCommon, plain, readGroups, readLimitless, readOfficial, readTcgdex,
  type Group, type OfficialCard, type Product, type TcgdexCard,
} from './read';
import {
  addSlot, attachRest, draftOf, fillFromOfficial, fillFromProduct, fillFromSibling, fillKinds, fillVariants, finish, isVariantProduct, officialHp, officialInput, overlaps, productEnglish, productInput, sameCard, settleByEnglish, settleNames, settleRarities,
  type Draft, type Slot,
} from './merge';
import { completeProducts, settleStages } from './facts';
import { JAPANESE, OFFICIAL_ENGLISH } from './hand-names';
import { dexOf, englishSpecies, speciesNameIn, Translator } from './names';
import { OLD_NAMES } from './old-names';

/** Сеты TCGdex до BW: часть имён карт и все атаки там — машинный перевод с английского. */
const MACHINE_NAMES = /^(?:PMCG\d|neo\d|VS1|web1|E\d|ADV\d|PCG\d+)$/;
/** Последние карты S8 в TCGdex стоят не в том порядке, что в сете: под каким ID лежит карта с этим номером. */
const MOVED: Record<string, string> = { 'S8-126': 'S8-129', 'S8-127': 'S8-126', 'S8-128': 'S8-127', 'S8-129': 'S8-128' };
/** Карты, о которых TCGdex ошибается, а больше их никто не знает: проверены по картинкам. */
const TRUE_CARDS: Record<string, Partial<TcgdexCard>> = {
  'SM8b-248': { hp: 230, attacks: [{ name: 'かっくう' }, { name: 'ルナジャベリン' }, { name: 'レクイエムGX' }] },
  'SM8b-249': { attacks: [{ name: 'ターボストライク' }, { name: 'プロミネンスGX' }] },
  'S6H-092': { hp: 110, illustrator: null, attacks: [{ name: 'しねんのずつき' }] },
  'SM12a-197': { name: 'ホミカ' },
};
/** Печати существующих сетов, а не сеты: «Expansion Pack (No Rarity)»; в 24900 одна карта, она есть в HSP, а номер у товара чужой. */
const NOT_SETS = new Set([23740, 24900]);

/** Чьи покемоны и какие они в сетах до DP: этих приставок нет в парах имён, а TCGdex переводит их машинно («フォークナーのpidgeot»). */
const OWNERS: Record<string, string> = {
  Brock: 'タケシ', Misty: 'カスミ', 'Lt. Surge': 'マチス', Erika: 'エリカ', Koga: 'キョウ', Sabrina: 'ナツメ', Blaine: 'カツラ', Giovanni: 'サカキ',
  Falkner: 'ハヤト', Bugsy: 'ツクシ', Whitney: 'アカネ', Morty: 'マツバ', Chuck: 'シジマ', Jasmine: 'ミカン', Pryce: 'ヤナギ', Clair: 'イブキ', Janine: 'アンズ',
  Will: 'イツキ', Karen: 'カリン', Lance: 'ワタル', Bruno: 'シバ', Rocket: 'ロケット団', 'Team Rocket': 'ロケット団', 'Team Magma': 'マグマ団', 'Team Aqua': 'アクア団', Holon: 'ホロン',
};
const OLD_FRAMES: Array<[string, string]> = [
  ...Object.entries(OWNERS).flatMap(([english, japanese]): Array<[string, string]> => [[`${english}'s |`, `${japanese}の|`], [`${english}'s | ex`, `${japanese}の|ex`]]),
  ['Dark |', 'わるい|'], ['Dark | ex', 'わるい|ex'], ['Light |', 'やさしい|'], ['Shining |', 'ひかる|'], ['| Star', '|☆'], ['| Star δ', '|☆ δ'], ['| Gold Star', '|☆'],
];
const ENERGIES = { Grass: '草', Fire: '炎', Water: '水', Lightning: '雷', Psychic: '超', Fighting: '闘', Darkness: '悪', Metal: '鋼', Fairy: 'フェアリー' };
/**
 * Наборы TCGplayer, которые в приложении известны под своим кодом: пустые сеты TCGdex и промо. Последние три — сеты других
 * баз, с которыми набор сам не сходится: общих карт у них мало или одни базовые энергии.
 */
const PRODUCT_SET_IDS: Record<number, string> = {
  24139: 'ADV2', 24128: 'ADV3', 24124: 'ADV4', 24119: 'ADV5', 24138: 'PCG-P', 24140: 'ADV-P', 24143: 'P', 24157: 'T', 24142: 'J', 24155: 'PLAY',
  24903: 'HS', 23878: 'SMB', 24785: 'no_set',
};
/** Папки официальной базы, где лежит вторая часть чужого сета: SM-XY — карты 7–18 той же коробки, что SMB. */
const PARTS: Record<string, string> = { 'SM-XY': 'SMB' };
/** Имена английских карт, как на них напечатано. По ним видно вольный перевод: «Revenge Punch» по-английски — «Vengeful Punch». */
const englishNames = (cards: readonly TcgdexCard[]): Map<string, string> => new Map(cards.map((card) => [plain(card.name), card.name.replace(/’/g, "'").trim()]));

const prismKey = (english: string | null, card: { hp: number | null; illustrator: string | null }) => `${plain(english?.replace(/\s*◇$/, ''))}|${card.hp ?? 0}|${plain(card.illustrator)}`;
/** Карты Prism Star по-английски: имя, HP и художник. Часть японских баз не помечает вовсе: «ギラティナ» — «Giratina». */
const prismCards = (cards: readonly TcgdexCard[]): Set<string> => new Set(cards.filter((card) => card.name.endsWith('◇')).map((card) => prismKey(card.name, card)));

/** Код серии в начале имени группы: «DP1: Space-Time Creation» → «Space-Time Creation». */
const groupName = (name: string): string => name.replace(/^[A-Za-z0-9+.-]{1,10}:\s+/, '').trim();

export type JaResult = { sets: AtlasSetInput[]; drafts: Draft[]; toJapanese: Translator; toEnglish: Translator; log: string[] };

export function buildJa(): JaResult {
  const log: string[] = [];
  const drafts: Draft[] = [];

  // ---- 1. TCGdex: ID карт в альбомах участников отсюда ----
  const tcgdex = readTcgdex('ja');
  const limitless = readLimitless();
  const limitlessCodes = new Map(limitless.map((set) => [set.code, set]));
  for (const [id, cards] of tcgdex.cards) {
    const info = tcgdex.info[id] ?? {};
    const name = info.name ?? tcgdex.sets.find((set) => set.id === id)?.name ?? id;
    const code = tcgdexJaLimitless(id, name);
    const draft = draftOf(
      emptySet({ id, name: ORIGINAL_FIXES[`ja:${id}`] ?? name, date: info.releaseDate ?? null, serie: info.serie ?? null, limitless: code && limitlessCodes.has(code) ? code : null }),
      'tcgdex',
    );
    const machine = MACHINE_NAMES.test(id);
    for (const own of cards) {
      const card = { ...(cards.find((other) => other.id === MOVED[own.id]) ?? own), ...TRUE_CARDS[own.id] };
      const [english = null, japanese] = OLD_NAMES[own.id] ?? [];
      addSlot(draft, {
        card: catalogInput({ ...card, id: own.id, localId: own.localId }, { name: japanese ?? card.name.trim(), english, rarity: tcgdex.rarity.get(card.id) ?? null, ...(machine ? { attacks: [] } : {}) }),
        japaneseNamed: !machine || Boolean(japanese),
      });
    }
    drafts.push(draft);
  }

  // ---- 2. Limitless: от BW до свежих сетов, колоды и промо, английские имена ----
  let added = 0;
  const respelled: string[] = [];
  for (const set of limitless) {
    const known = drafts.filter((draft) => draft.set.limitless === set.code);
    const draft = known[0] ?? draftOf(emptySet({ id: set.code, name: set.name, date: set.date, limitless: set.code, english: set.english }), 'limitless');
    if (known.length === 0) drafts.push(draft);
    else {
      draft.set.date ??= set.date;
      draft.set.english ??= set.english;
    }
    for (const card of set.cards) {
      const same = (draft.numbers.get(bare(card.number)) ?? [])[0];
      if (same) {
        same.card.english ??= card.englishName;
        same.card.scans |= SCAN_LIMITLESS;
        same.card.kind ??= limitlessKind(card).kind;
        same.card.rarity ??= card.rarity;
        if (same.card.types.length === 0 && card.type) same.card.types = [card.type];
        const name = printedName(same.card.name, card.name);
        if (name !== same.card.name) respelled.push(`${same.card.id} ${same.card.name} → ${name}`);
        same.card.name = name;
        continue;
      }
      if (known.length > 0) added++;
      addSlot(draft, { card: limitlessInput(card, set.code), japaneseNamed: true });
    }
  }
  log.push(`Limitless: сетов ${limitless.length}, новых сетов ${drafts.length - tcgdex.cards.size}, карт, которых нет в сете TCGdex, ${added}; имя взято у Limitless: ${respelled.join(', ')}`);

  // ---- 3. Официальная база: HP, атаки, художники; DP, DPt, L целиком отсюда ----
  const basic = (card: { name?: string | null }) => /^基本.*エネルギー$/.test(card.name ?? '');
  /** Одного HP мало: под тем же номером в чужом сете бывает другой покемон с тем же HP. */
  const sameOfficial = (slot: Slot, card: { name: string | null; hp: number | null }): boolean | null => {
    const same = sameCard(slot, card);
    const [own, wanted] = [slot.card.dexIds.length > 0 ? slot.card.dexIds : dexOf(slot.card.name, 'ja'), dexOf(card.name ?? '', 'ja')];
    return same && card.hp && own.length > 0 && wanted.length > 0 ? own.some((dex) => wanted.includes(dex)) : same;
  };
  /** Карты без номера: у Limitless на его месте свой — «NAN4». */
  const unnumbered = ({ card }: Slot) => /^(?:NAN\d*)?$/i.test(card.number);
  /** Девять «ピカチュウ» без номера в XY-P не различить: каждому достаётся только то, в чём они все сходятся. */
  const shared = (cards: OfficialCard[]) =>
    Object.fromEntries(Object.entries(cards[0]!).filter(([key, value]) => cards.every((card) => JSON.stringify(card[key as keyof OfficialCard]) === JSON.stringify(value)))) as unknown as OfficialCard;
  const folders = new Map<string, OfficialCard[]>();
  for (const card of readOfficial('jp')) {
    const folder = card.path.split('/')[1]!;
    const list = folders.get(folder) ?? [];
    list.push(card);
    folders.set(folder, list);
  }
  let filled = 0;
  let extra = 0;
  let repeated = 0;
  const lonely: string[] = [];
  for (const [folder, cards] of folders) {
    // Энергии под одними и теми же кодами (GRA, FIR…) есть в сетах всех эпох: пары сетов они не доказывают
    const plainCards = cards.filter((card) => !basic(card)).map((card) => ({ number: card.number ?? null, name: card.name ?? null, hp: officialHp(card) }));
    const found = overlaps(drafts, plainCards, sameOfficial).filter(
      (item) => item.same >= 3 && item.same / Math.min(plainCards.length, item.draft.slots.filter(({ card }) => !basic(card)).length) >= 0.5,
    );
    // Две колоды под одним кодом: карта ложится туда, где совпали и номер, и имя
    const whole = drafts.find(({ set }) => set.id === PARTS[folder]);
    const targets = whole ? [{ draft: whole }] : found.filter((item) => item.draft.origin !== 'official');
    if (targets.length === 0) {
      const draft = draftOf(emptySet({ id: folder, name: folder }), 'official');
      const seen = new Set<string>();
      for (const card of cards) {
        const input = officialInput(card, folder, 'ja');
        const key = `${bare(input.number)}|${plain(input.name)}|${input.hp ?? ''}|${input.number ? '' : damagesOf(card)}`;
        // Энергия без номера есть в каждой колоде: её печати собраны по эпохам в сетах TCGplayer
        if (seen.has(key) || (!input.number && basic(card))) {
          repeated++;
          continue;
        }
        seen.add(key);
        if (!input.number || draft.numbers.has(bare(input.number))) input.id = `${input.id}.${card.jp_id ?? seen.size}`;
        addSlot(draft, { card: { ...input, path: card.img ?? null }, official: card, japaneseNamed: true });
      }
      if (draft.slots.length === 0) continue;
      const names = mostCommon(cards.flatMap((card) => (card.sources ?? []).map((item) => item.name)).filter((name) => name && /「[^」]+」/.test(name)));
      draft.set.name = ORIGINAL_FIXES[`ja:${folder}`] ?? /「([^」]+)」/.exec(names ?? '')?.[1] ?? folder;
      drafts.push(draft);
      lonely.push(`${folder} (${draft.slots.length}: ${draft.set.name})`);
      continue;
    }
    // «勝利のしるし（2位）»: чем отличаются карты без номера, база пишет в скобках
    const nameOf = (card: OfficialCard) => (bare(card.number) ? card.name : card.name?.replace(/[(（][^)）]*[)）]$/, '')) ?? null;
    const nameless = Map.groupBy(cards.filter((card) => !bare(card.number)), nameOf);
    for (const card of cards) {
      const number = bare(card.number);
      const wanted = { name: nameOf(card), hp: officialHp(card) };
      const near = targets.flatMap(({ draft }) => (number ? draft.numbers.get(number) : undefined) ?? (!number || basic(card) ? draft.slots.filter(unnumbered) : []));
      // Вид покемона у машинных имён TCGdex местами неверный: в своём сете решают номер и HP
      const slot = near.filter((item) => (item.japaneseNamed ? sameOfficial : sameCard)(item, wanted));
      const free = slot.find((item) => !item.official) ?? null;
      if (free) {
        fillFromOfficial(free, number ? card : shared(nameless.get(wanted.name)!), 'ja');
        filled++;
        if (!(free.card.scans & (SCAN_TCGDEX | SCAN_LIMITLESS)) && card.img) free.card.path = card.img;
      } else if (slot.length > 0 || (number && targets.some((item) => item.draft.numbers.has(number))) || (!number && basic(card))) repeated++;
      else {
        const { draft } = targets[0]!;
        const input = officialInput(card, draft.set.id, 'ja');
        if (!input.number) input.id = `${input.id}.${card.jp_id ?? extra}`;
        addSlot(draft, { card: { ...input, path: card.img ?? null }, official: card, japaneseNamed: true });
        extra++;
      }
    }
  }
  log.push(`Официальная база: дополнено ${filled}, новых карт в сетах ${extra}, повторов ${repeated}, своих сетов ${lonely.length}: ${lonely.join(', ')}`);

  // ---- 4. TCGplayer: английские имена, товары (цены), картинки; старые колоды и промо — отсюда ----
  const groups = readGroups(85).filter((group) => !NOT_SETS.has(group.id) && group.products.length > 0);
  const toEnglish = new Translator('ja', 'en');
  const toJapanese = new Translator('en', 'ja');
  const learn = (slot: Slot) => {
    if (!slot.japaneseNamed || !slot.card.english) return;
    toEnglish.learn(slot.card.name, slot.card.english);
    toJapanese.learn(slot.card.english, slot.card.name);
  };
  /** «◇» карты Prism Star печатают после имени, а японские базы его не пишут: знак видно по английской карте. */
  const english = [...readTcgdex('en').cards.values()].flat();
  const prisms = prismCards(english);
  function markPrism(draft: Draft, card: AtlasCardInput): void {
    if (/^SM/.test(draft.set.id) && card.english && card.illustrator && !card.english.endsWith('◇') && prisms.has(prismKey(card.english, card))) card.english = `${card.english} ◇`;
    if (!/ (?:Prism Star|◇)$/.test(card.english ?? '')) return;
    card.english = card.english!.replace(/ Prism Star$/, ' ◇');
    if (!card.name.endsWith('◇')) card.name = `${card.name}◇`;
  }

  for (const draft of drafts) {
    for (const slot of draft.slots) {
      markPrism(draft, slot.card);
      learn(slot);
    }
  }
  for (const [japanese, english] of JAPANESE) if (!toEnglish.exact(japanese)) toEnglish.say(japanese, english);
  for (const [english, sign] of Object.entries(ENERGIES)) for (const name of [`Basic ${english} Energy`, `${english} Energy`]) if (!toJapanese.exact(name)) toJapanese.say(name, `基本${sign}エネルギー`);
  for (const [english, japanese] of OLD_FRAMES) {
    toJapanese.know(english, japanese);
    toEnglish.know(japanese, english);
  }
  // Английские имена картам официальной базы — до сверки с товарами: без них сверяется только HP.
  // У старых сетов TCGdex имя, которое встречается и на новых картах («きずぐすり»), — настоящее
  const translate = (slot: Slot) => (slot.card.english ??= slot.japaneseNamed ? toEnglish.translate(slot.card.name) : toEnglish.exact(slot.card.name));
  for (const draft of drafts) for (const slot of draft.slots) translate(slot);

  const taken = new Map<Draft, Group>();
  const rows: string[] = [];
  const real = englishNames(english);
  const isReal = (name: string | null) => name !== null && real.has(plain(name));
  const attached: Array<[Draft, readonly Product[]]> = [];
  const unmatched: Group[] = [];
  const pairs = groups
    .map((group) => {
      const numbered = group.products.filter((product) => product.number);
      const list = numbered.length * 2 >= group.products.length ? numbered : [];
      const own = drafts.find(({ set }) => set.id === PRODUCT_SET_IDS[group.id]);
      const best = own ? { draft: own, same: list.length } : overlaps(drafts, list.map((product) => ({ number: product.number, name: null, english: productEnglish(product), hp: product.hp })))[0];
      return { group, list, best, own };
    })
    .sort((a, b) => (b.best?.same ?? 0) - (a.best?.same ?? 0));
  for (const { group, list, best, own } of pairs) {
    if (best && (own || (best.same >= 3 && best.same / Math.min(new Set(list.map((product) => bare(product.number))).size, best.draft.slots.length) >= 0.5))) {
      attach(best.draft, list);
      if (!taken.has(best.draft)) claim(best.draft, group);
      rows.push(`${group.id} ${group.name} → ${best.draft.set.id} ${best.same}/${list.length} из ${best.draft.slots.length}`);
    } else unmatched.push(group);
  }

  /** Главная группа сета: под ней цены, а у сетов без своего имени — имя и дата. */
  function claim(draft: Draft, group: Group): void {
    taken.set(draft, group);
    draft.set.group = group.id;
    draft.set.date ??= group.published;
    if (draft.origin === 'official') draft.set.english ??= groupName(group.name);
  }

  function attach(draft: Draft, products: readonly Product[]): void {
    attached.push([draft, products]);
    // Обычная печать раньше узоров и изданий: её товар и становится товаром карты
    const sorted = [...products].sort((a, b) => Number(isVariantProduct(a)) - Number(isVariantProduct(b)) || a.id - b.id);
    const usual = Map.groupBy(sorted.filter((product) => !isVariantProduct(product)), (product) => bare(product.number));
    // Сначала товары с тем же именем: под одним номером бывает и чужой — «Basic Darkness Energy — 028/DPt-P» в наборе 2015 года
    for (const sure of [true, false]) {
      for (const product of sorted) {
        const slots = draft.numbers.get(bare(product.number)) ?? [];
        const verdicts = slots.map((item) => sameCard(item, { name: null, english: productEnglish(product), hp: product.hp }));
        let slot = slots[verdicts.indexOf(true)];
        if (!slot && !sure) {
          // Тренера с вольным переводом имени по имени не узнать: номер в сете один — карта та же
          const alone = slots.length === 1 && !product.hp && !slots[0]!.card.hp && !isReal(slots[0]!.card.english) && usual.get(bare(product.number))?.length === 1;
          slot = slots[verdicts.indexOf(null)] ?? (alone ? slots[0] : undefined);
        }
        if (slot) {
          if (!slot.product) fillFromProduct(slot, product);
        } else if (!sure && slots.length === 0) addSlot(draft, { card: productInput(product), product });
      }
    }
  }

  /** Товар с чужим номером («Dust Island — 089/095», а карта — 090): в одном сете карту без товара узнают имя и HP, если она такая одна. */
  function attachByName(): number {
    const key = (english: string | null, hp: number | null) => `${plain(english)}|${hp ?? 0}`;
    let count = 0;
    for (const [draft, products] of attached) {
      const used = new Set(draft.slots.map((slot) => slot.product?.id));
      const left = Map.groupBy(products.filter((product) => !used.has(product.id) && !isVariantProduct(product)), (product) => key(productEnglish(product), product.hp));
      for (const [name, slots] of Map.groupBy(draft.slots.filter((slot) => !slot.product && slot.card.english), (slot) => key(slot.card.english, slot.card.hp))) {
        if (slots.length !== 1 || left.get(name)?.length !== 1) continue;
        fillFromProduct(slots[0]!, { ...left.get(name)![0]!, total: null });
        count++;
      }
    }
    return count;
  }

  /**
   * Механика и «Mega» — как на картах. «EX» печатали в 2011–2016 годах, «ex» — до и после них; «M Gengar EX» — тогда же,
   * «Mega Gengar ex» — с 2025 года. У Limitless верно японское имя, а английское — нет («MラティオスEX» = «Latios»,
   * «キュレムEX» = «Kyurem ex»); у карт, чьё японское имя переведено с английского, — наоборот.
   */
  function spellMechanic({ card, japaneseNamed }: Slot): void {
    if (!card.hp || !card.english) return;
    if (card.kind === 'MEGA' && /^(?!M|ゲンシ).*EX$/.test(card.name)) card.name = `M${card.name}`;
    const written = /(?<=[\s-])(?:ex|EX)$/.exec(card.english)?.[0];
    if (written && !japaneseNamed) card.name = card.name.replace(/ex$/i, written).replace(written === 'EX' ? /^メガ(?!ニウム|ヤンマ)/ : /^M(?=[ァ-ヶ])/, written === 'EX' ? 'M' : 'メガ');
    const mark = /(?:VMAX|VSTAR|GX|EX|ex|V)$/.exec(card.name)?.[0];
    if (!mark) return;
    const mega = /^M(?=[ァ-ヶ])(?!ゲンシ)/.test(card.name) ? 'M ' : /^メガ(?!ニウム|ヤンマ)/.test(card.name) ? 'Mega ' : '';
    if (card.english.startsWith(mega) && [` ${mark}`, `-${mark}`].some((end) => card.english!.endsWith(end))) return;
    card.english = `${mega}${mega ? coreName(card.english.replace(/^Meag /, 'Mega ')) : searchName(card.english)} ${mark}`;
  }

  /** Имена всех карт: знак ◇, одно английское имя у одного тренера, написание — как на английской карте. */
  function settle(): number {
    for (const draft of drafts) for (const { card } of draft.slots) markPrism(draft, card);
    const settled = settleNames(drafts, 'ja', (slot) => Boolean(slot.japaneseNamed));
    for (const draft of drafts) {
      for (const slot of draft.slots) {
        const { card } = slot;
        if (!card.hp && isReal(card.english)) card.english = real.get(plain(card.english))!;
        spellMechanic(slot);
      }
    }
    return settled;
  }

  // Сеты без номеров (PMCG, neo) и DP с номерами своего вида: вид, HP и тип
  // Второй круг — вторые половины DP4 и DP5: у TCGplayer это две группы, у официальной базы один сет
  for (const [group, second] of [...unmatched.map((item) => [item, false] as const), ...unmatched.map((item) => [item, true] as const)]) {
    if (!unmatched.includes(group)) continue;
    const signature = (dex: readonly number[], hp: number | null, name: string) => (hp ? `${dex.join('+')}|${hp}` : plain(name));
    const products = group.products.filter((product) => !/\((?:No Rarity|Error|Misprint)/i.test(product.name));
    // Базовая энергия есть у всех и сета не выдаёт
    const wanted = new Set(products.filter((product) => !/basic energy/i.test(product.kind ?? '')).map((product) => signature(dexOf(productEnglish(product), 'en'), product.hp, productEnglish(product))));
    let best: { draft: Draft; same: number } | null = null;
    for (const draft of drafts) {
      if (second ? draft.origin !== 'official' || !taken.has(draft) || products.length < 20 : taken.has(draft)) continue;
      if (draft.slots.length < products.length * 0.5 || draft.slots.length > products.length * (draft.origin === 'official' ? 3 : 2)) continue;
      const same = new Set(draft.slots.map((slot) => signature(slot.card.dexIds, slot.card.hp, slot.card.english ?? '')).filter((key) => wanted.has(key))).size;
      if (!best || same > best.same) best = { draft, same };
    }
    if (!best || best.same === 0 || best.same / wanted.size < (second ? 0.7 : 0.5)) continue;
    unmatched.splice(unmatched.indexOf(group), 1);
    if (!second) claim(best.draft, group);
    let paired = 0;
    const free = new Set(best.draft.slots.filter((slot) => !slot.product));
    // Сначала точнее: вид, HP, тип, урон и отход; потом без урона
    for (const exact of [true, false]) {
      for (const product of products) {
        if ([...best.draft.slots].some((slot) => slot.product?.id === product.id)) continue;
        const english = productEnglish(product);
        const key = signature(dexOf(english, 'en'), product.hp, english);
        const options = [...free].filter((slot) => signature(slot.card.dexIds, slot.card.hp, slot.card.english ?? '') === key && (product.types.length === 0 || !product.hp || slot.card.types.some((type) => product.types.includes(type))));
        const slot = exact ? options.find((item) => item.official && damagesOf(item.official) === product.damages && (item.official.retreat ?? null) === product.retreat) : options.length === 1 ? options[0] : undefined;
        if (!slot) continue;
        fillFromProduct(slot, product);
        free.delete(slot);
        paired++;
      }
    }
    rows.push(`${group.id} ${group.name} → ${best.draft.set.id} без номеров: приметы ${best.same}/${wanted.size}, товаров ${paired}/${products.length} на ${best.draft.slots.length} карт`);
  }

  // Limitless переводит карты сам, пока они не вышли по-английски, и потом не правит: «Boss's Command», «Balloon».
  // Настоящее имя — у товара этой карты или у другой карты с тем же японским именем, остальное — вручную
  const votes = new Map<string, string[]>();
  for (const draft of drafts) {
    for (const { card, product } of draft.slots) {
      const name = [card.english, product ? productEnglish(product) : null].find(isReal);
      if (name) votes.set(plain(card.name), [...(votes.get(plain(card.name)) ?? []), real.get(plain(name))!]);
    }
  }
  const official = new Map(OFFICIAL_ENGLISH.map(([japanese, english]) => [plain(japanese), english]));
  let corrected = 0;
  const invented = new Map<string, string>();
  for (const draft of drafts) {
    for (const { card, product } of draft.slots) {
      const known = official.get(plain(card.name).replace(/◇$/, ''));
      if (known) {
        card.english = known;
        toEnglish.say(card.name, known);
        corrected++;
        continue;
      }
      if (!card.english || isReal(card.english)) continue;
      const sign = card.english.replace(/ Gold Star$/, ' ☆').replace(/^Mega (.+) EX$/i, 'M $1 EX');
      const name = [product ? productEnglish(product) : null, sign].find(isReal);
      const english = name ? real.get(plain(name))! : mostCommon(votes.get(plain(card.name)) ?? []);
      if (english) {
        card.english = english;
        toEnglish.say(card.name, english);
        corrected++;
      } else if (!card.hp) invented.set(card.name, card.english);
    }
  }
  log.push(`Английские имена: вместо перевода поставлено настоящее у ${corrected} карт; таких карт на английском нет у ${invented.size} имён: ${[...invented].map((pair) => pair.join('=')).join('; ')}`);
  log.push(`Одно имя — одно английское: исправлено ${settle()}; товаров с чужим номером найдено по имени ${attachByName()}, по одному номеру — ${attachRest(attached)}`);

  for (const draft of drafts) {
    for (const slot of draft.slots) {
      learn(slot);
      if (slot.japaneseNamed && slot.product && !slot.card.hp) toJapanese.learn(productEnglish(slot.product), slot.card.name);
    }
  }
  for (const draft of drafts) for (const slot of draft.slots) translate(slot);

  // Остальные группы — свои сеты: старые колоды, промо ADV и PCG, подарочные наборы
  for (const group of unmatched) {
    const id = PRODUCT_SET_IDS[group.id] ?? `tp${group.id}`;
    const name = tcgdex.info[id]?.name ?? group.name;
    const draft = draftOf(emptySet({ id, name, english: groupName(group.name), date: group.published, group: group.id, serie: tcgdex.info[id]?.serie ?? null }), 'tcgplayer');
    const seen = new Set<string>();
    for (const product of [...group.products].sort((a, b) => Number(isVariantProduct(a)) - Number(isVariantProduct(b)) || a.id - b.id)) {
      const key = `${bare(product.number)}|${plain(productEnglish(product))}|${product.hp ?? ''}`;
      if (seen.has(key) && product.number) continue;
      seen.add(key);
      addSlot(draft, { card: productInput(product), product });
    }
    drafts.push(draft);
  }
  log.push(`TCGplayer: групп ${groups.length}, привязано ${rows.length}, своих сетов ${unmatched.length}`);
  log.push(...rows.map((row) => `  ${row}`));
  log.push(`  без пары: ${unmatched.map((group) => `${group.id} ${group.name} (${group.products.length})`).join('; ')}`);

  // ---- 5. Имена: старые сеты TCGdex и карты только из TCGplayer получают японское имя по английскому ----
  let renamed = 0;
  let restored = 0;
  let foreign = 0;
  for (const draft of drafts) {
    for (const slot of draft.slots) {
      const { card } = slot;
      if (card.dexIds.length === 0 && card.hp) card.dexIds = card.english ? dexOf(card.english, 'en') : dexOf(card.name, 'ja');
      if (slot.japaneseNamed) continue;
      const english = card.english ?? (/^[\x00-\x7F]+$/.test(card.name) ? card.name : null);
      const [, owner, machine] = /^(.+)'s Technical Machine (\d\d)$/.exec(english ?? '') ?? [];
      const japanese = owner && OWNERS[owner] ? `${OWNERS[owner]}のわざマシン${machine}` : english ? toJapanese.translate(english) : null;
      if (japanese) {
        if (draft.origin === 'tcgdex') {
          if (plain(japanese) !== plain(card.name)) renamed++;
        } else restored++;
        card.name = japanese;
      } else if (draft.origin === 'tcgdex' && card.hp && card.dexIds.length === 1 && card.category === 'Pokemon') {
        // Пары в TCGplayer нет: чистое имя вида лучше машинного перевода, если это не «わるい…» и не имя владельца
        const kind = speciesNameIn(card.dexIds[0]!, 'ja');
        if (kind && !card.name.includes(kind) && (nameSimilarity(card.name, kind) >= 0.5 || /^[a-z]+$/.test(card.name))) card.name = kind;
        else foreign++;
      } else foreign++;
    }
  }
  log.push(`Имена: исправлено в старых сетах ${renamed}, восстановлено у карт TCGplayer ${restored}, осталось как в базе ${foreign}; переводчик: ${toEnglish.size}`);

  // Опечатки перевода («Kuraidon»): у карты с чистым именем вида английское имя — из таблицы видов
  let fixed = 0;
  for (const draft of drafts) {
    for (const { card } of draft.slots) {
      if (card.dexIds.length !== 1 || !card.english || plain(card.name) !== plain(speciesNameIn(card.dexIds[0]!, 'ja'))) continue;
      const kind = englishSpecies(card.dexIds[0]!);
      if (kind && plain(kind) !== plain(card.english) && nameSimilarity(kind, card.english) >= 0.6) {
        card.english = kind;
        fixed++;
      }
    }
  }
  log.push(`Исправлено английских имён по таблице видов: ${fixed}; одно имя — одно английское: ${settle()}`);

  // Чужое название атаки: «つつく» у TCGplayer 108 раз «Peck» и один раз «Leech Seed». Порог выше 2 % уже трогает верные
  // названия: у S7D-087 неверны японские, а не английские
  const fighters = drafts.flatMap((draft) => draft.slots.map(({ card }) => card)).filter(({ attacks, attacksEnglish }) => attacks.length === attacksEnglish.length);
  const said = Map.groupBy(fighters.flatMap(({ attacks, attacksEnglish }) => attacks.map((name, at) => ({ name, english: attacksEnglish[at]! }))), ({ name }) => name);
  const slips: string[] = [];
  for (const card of fighters) {
    card.attacksEnglish = card.attacksEnglish.map((english, at) => {
      const all = said.get(card.attacks[at]!)!.map((pair) => pair.english);
      if (all.filter((other) => other === english).length / all.length > 0.02) return english;
      const usual = mostCommon(all)!;
      slips.push(`${card.attacks[at]} ${english} → ${usual}`);
      return usual;
    });
  }
  log.push(`Чужих названий атак исправлено ${slips.length}: ${slips.join('; ')}`);

  drafts.forEach(fillFromSibling);
  fillKinds(drafts, 'ja');
  const changed = settleByEnglish(drafts);
  log.push(`Вид по другим картам с тем же именем исправлен у ${changed.length}: ${changed.join('; ')}`);
  log.push(`Второй тип, а где не было — и HP взяты у английской карты с теми же атаками: ${completeProducts(drafts, english.map((card) => catalogInput(card, { english: card.name }))).join('; ')}`);
  const stages = settleStages(drafts);
  log.push(`Стадия исправлена по виду покемона у ${stages.length}: ${stages.join('; ')}`);
  settleRarities(drafts);
  fillVariants(drafts);
  const sets = drafts.map(finish).filter((set) => set.cards.length > 0);
  sets.sort((a, b) => (a.date ?? '0').localeCompare(b.date ?? '0'));
  return { sets, drafts, toJapanese, toEnglish, log };
}
