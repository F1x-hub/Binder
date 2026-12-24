import { Atlas, packAtlas, VARIANT_REVERSE, type AtlasCardInput, type AtlasSetInput } from '@/lib/atlas/format';
import { twinOf as pairOf } from '@/lib/atlas/twin';
import { cedricSet, koCardId, printedNumber, typenullCard, typenullImage, type KoCard } from '@/lib/ko-catalog';
import type { CatalogFacts } from '@/lib/atlas/input';
import { bare, catalogInput, emptySet, mostCommon, pad, plain, readCedric, readKorea, readOfficial, type OfficialCard } from './read';
import { addParts, addSlot, borrowDates, draftOf, fillFromOfficial, fillFromTwin, fillKinds, fillVariants, finish, isPokemon, officialHp, officialInput, sameCard, sameKind, settleByEnglish, settleNames, twinCard, twinOf, type Draft, type Slot } from './merge';
import { nameAttacks, printAttacks } from './attacks';
import { settleFacts } from './facts';
import { KOREAN, KOREAN_FRAMES } from './hand-names';
import { dexOf, Translator } from './names';
import { addKorea, koreaSets } from './korea';
import { pairNames } from './pairs';
import { pictureOf } from './secrets';

/** «스칼렛&바이올렛 확장팩 「흑염의 지배자」» → «흑염의 지배자»; без кавычек — как есть */
const shortName = (name: string): string => /「([^」]+)」/.exec(name)?.[1]?.trim() ?? name.replace(/\s+/g, ' ').trim();
const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

const ENERGIES = { 풀: '草', 불꽃: '炎', 물: '水', 번개: '雷', 초: '超', 격투: '闘', 악: '悪', 강철: '鋼', 페어리: 'フェアリー' };
/** Профессор и босс бывают разные, а карта одна: «박사의 연구(마박사)», «보스의 지령(태홍)». */
const baseName = (name: string): string => name.replace(/^(박사의 연구|보스의 지령)\s*\(.*$/, '$1');
/** Секретная печать тренера стоит после числа карт сета. */
const isSecret = (card: AtlasCardInput): boolean => Number(card.number) > Number(card.total ?? Infinity);

/** Карты, которых нет ни в одной из выгрузок: прочитаны на официальном сайте 23 декабря 2026. У M-P 040 там один скан, без страницы. */
const IMAGES = 'https://cards.image.pokemonkorea.co.kr/data/wmimages';
const MISSING: OfficialCard[] = [
  { path: 'data_ko/S11/101.json', name: '마폭시 V', number: '101', set_total: '100', hp: 210, types: ['Fire'], card_type: 'Pokémon', stage: '기본', rarity: 'SR', author: ['PLANETA Yamashita'], attacks: [{ name: '괴상한등불' }, { name: '매지컬파이어' }], img: `${IMAGES}/S/S11/S11_101.png` },
  { path: 'data_ko/S8b/226.json', name: '모르페코 V-UNION', number: '226', set_total: '184', hp: 310, types: ['Lightning'], card_type: 'Pokémon', stage: 'V-UNION', author: ['Yuu Nishida'], attacks: [{ name: '유니온게인' }, { name: '마음껏먹기' }, { name: '버스트휠' }, { name: '라이트닝볼' }] },
  { path: 'data_ko/sm2k/014.json', name: '딜리버드', number: '014', set_total: '050', hp: 90, types: ['Water'], card_type: 'Pokémon', stage: '기본', rarity: 'C', author: ['sui'], attacks: [{ name: '펑펑프레젠트' }, { name: '허찌르기' }], img: `${IMAGES}/SM/SM2K/SM2K_014.png` },
  { path: 'data_ko/xyf/006.json', name: '라프라스', number: '006', set_total: '016', hp: 120, types: ['Water'], card_type: 'Pokémon', stage: '기본', author: ['kirisAki'], attacks: [{ name: '심부름' }, { name: '물보라' }], img: `${IMAGES}/XY/XYF/XYF_006.jpg` },
  { path: 'data_ko/promo/MP040.json', name: '잉어킹', number: '040', set_total: 'M-P', hp: 30, types: ['Water'], card_type: 'Pokémon', stage: '기본', author: ['The Pokémon Company'], attacks: [{ name: '힘차게 튀어오르기' }], img: `${IMAGES}/MEGA/M-P/M-P_040.webp` },
];
/** Marshadow и Necrozma GX: номера SM-P 078 и 079 выгрузка перепутала. */
const TRUE_NUMBERS: Record<string, string> = { SMP000000103: '079', SMP000000104: '078' };

/**
 * Корейские карты: сеты ce-dric (полные) и type-null, как в src/lib/ko-catalog.ts, — с теми же ID. Промо у type-null
 * лежат в общих папках, номера там повторяются, поэтому они разложены по коду промо («S-P», «SM-P») и в каталог не входят.
 */
export function buildKo(japan: readonly Draft[], ja: Atlas): { sets: AtlasSetInput[]; drafts: Draft[]; log: string[] } {
  const log: string[] = [];
  const drafts: Draft[] = [];
  const byCode = new Map<string, Draft>();
  const cedric = new Map(readCedric().map((raw) => [cedricSet(raw).id.toLowerCase(), raw]));
  const folders = new Map<string, OfficialCard[]>();
  // Чего нет в папке сета, того не знает и каталог приложения
  const outside = new Set<OfficialCard>(MISSING);
  const series = new Map<string, string | undefined>();
  for (const card of [...readOfficial('ko'), ...MISSING]) {
    let folder = card.path.split('/')[1]!;
    if (card.path.startsWith('site/')) outside.add(card);
    // Код «MG» — и у колоды эпохи BW, и у колоды 2026 года: их различает серия в адресе картинки
    const serie = /wmimages\/([^/]+)\//.exec(card.img ?? '')?.[1];
    if (!series.has(folder)) series.set(folder, serie);
    else if (folder === 'MG' && serie !== series.get(folder)) folder = `${serie}-MG`;
    card.number = TRUE_NUMBERS[card.ko_id ?? ''] ?? card.number;
    if (folder === 'SMI' && Number(card.number) > 110) card.set_total = '038';
    if (folder === 'no_set') {
      // Базовые энергии выгрузка сложила в одну папку, а чья карта, говорит имя картинки: «SVF_045.png»
      folder = /([^/_]+)_[^/]*$/.exec(card.img ?? '')![1]!;
      if (/-P$/.test(folder)) [card.set_total, folder] = [folder, 'promo'];
      outside.add(card);
    }
    if (folder === 'none') {
      // Первую карту «퍼스트 세트 - 풀의 진화» выгрузка держит отдельно от остальных
      folder = 'fsg';
      outside.add(card);
    }
    if (card.name === '페어리참(페어리)') continue; // Вторая запись 페어리참(격투), с ошибкой в имени
    // На bs3 60/60 напечатано «특수 에너지», как и на соседней «특수 악 에너지»
    if (card.card_type === '특수 에너지') card.name = card.name?.replace(/^기본 /, '특수 ');
    folders.set(folder, [...(folders.get(folder) ?? []), card]);
  }
  for (const code of cedric.keys()) if (![...folders.keys()].some((folder) => folder.toLowerCase() === code)) folders.set(cedricSet(cedric.get(code)!).id, []);

  const catalogCard = (card: KoCard) => catalogInput({ ...(card.facts as CatalogFacts), id: card.id, localId: pad(card.localId), name: card.name }, { path: card.image ?? null });

  let extra = 0;
  for (const [folder, cards] of folders) {
    const raw = cedric.get(folder.toLowerCase());
    const loose = /^(?:promo|dppromo)$/.test(folder);
    // «012-2.json» — зеркальная печать карты из «012.json», но так записаны и карты второй колоды из той же коробки: чужих среди них много
    const files = new Map(cards.map((card) => [card.path, card]));
    const doubles = cards.flatMap((card) => {
      const base = /-\d+\.json$/.test(card.path) ? files.get(card.path.replace(/-\d+\.json$/, '.json')) : undefined;
      return base ? [{ card, base, other: plain(base.name) !== plain(card.name) || Boolean(base.hp && card.hp && base.hp !== card.hp) }] : [];
    });
    const isSecond = doubles.filter(({ other }) => other).length >= 5;
    const others = new Set(doubles.filter(({ other }) => other || isSecond).map(({ card }) => card));
    const mirrored = new Set<string>();
    for (const { card, base } of doubles) {
      if (others.has(card)) continue;
      mirrored.add(base.path);
      base.hp ??= card.hp;
    }
    const bases = cards.filter((card) => !doubles.some((double) => double.card === card));
    const draftFor = (id: string, name: string, extraFields: Partial<AtlasSetInput> = {}): Draft => {
      const known = byCode.get(id.toLowerCase());
      if (known) return known;
      const draft = draftOf(emptySet({ id, name, ...extraFields }), loose ? 'official' : 'catalog');
      byCode.set(id.toLowerCase(), draft);
      drafts.push(draft);
      return draft;
    };
    const title = shortName(mostCommon(cards.map((card) => card.set_full_name)) ?? folder);
    if (raw) {
      const set = cedricSet(raw);
      const draft = draftFor(folder, shortName(set.name), { date: set.releaseDate, serie: set.serie });
      const japanese = new Map(raw.cards.map((card) => [card.number, card.nameJa]));
      for (const card of set.cards) addSlot(draft, { card: { ...catalogCard(card), id: koCardId(folder, card.localId) }, japaneseNamed: Boolean(japanese.get(card.localId)) });
    }
    for (const card of loose ? cards : [...bases, ...others]) {
      const code = card.set_total ?? '';
      const promo = /-P$/.test(code) ? code : folder === 'dppromo' ? (code === 'BW' ? 'BW-P' : 'DP-P') : folder;
      const draft = loose ? draftFor(promo, '프로모 카드') : draftFor(isSecond && others.has(card) ? `${folder}-2` : folder, title, folder === 'MEGA-MG' ? { code: 'MG' } : {});
      const number = printedNumber(folder, card);
      // Без номера карту узнаёт картинка: «знаков победителя» с одним именем больше десятка
      const same = (draft.numbers.get(bare(number)) ?? []).find((slot) =>
        number ? sameCard(slot, { name: card.name ?? null, hp: officialHp(card) }) !== false : plain(slot.card.name) === plain(card.name) && (!slot.official || slot.official.img === card.img));
      const image = typenullImage(card.img);
      if (same) {
        if (!same.official) {
          fillFromOfficial(same, card, 'ko');
          same.card.path ??= image ?? null;
          if (mirrored.has(card.path)) same.card.variants |= VARIANT_REVERSE;
        }
        continue;
      }
      // ID каталога приложения (src/lib/ko-catalog.ts) — у карт из основных файлов
      const made = loose || others.has(card) || outside.has(card) ? null : typenullCard(folder, { ...card, hp: officialHp(card) ?? undefined, attacks: [] }, mirrored.has(card.path));
      const input = officialInput({ ...card, number }, draft.set.id, 'ko');
      if (made && !draft.slots.some((slot) => slot.card.id === made.id)) {
        addSlot(draft, { card: { ...input, ...catalogCard(made), total: input.total, attacks: input.attacks, types: input.types, dexIds: input.dexIds, rarity: input.rarity ?? text(made.facts.rarity), path: image ?? null }, official: card });
      } else {
        if (!input.number || draft.numbers.has(bare(input.number))) input.id = `${input.id}.${card.ko_id ?? extra}`;
        addSlot(draft, { card: { ...input, path: image ?? null }, official: card });
        extra++;
      }
    }
  }

  const korea = readKorea();
  const listed = koreaSets(korea, drafts);
  // Даты выхода у ce-dric точные, у каталога — до месяца; остальные — японские
  for (const [set, draft] of listed) if (!/-P$/.test(draft.set.id)) draft.set.date ??= set.date;

  const toEnglish = new Translator('ko', 'en');
  const alone: string[] = [];
  const pairs: Array<{ draft: Draft; twin: Draft }> = [];
  const doubtful: Array<{ slot: Slot; options: Slot[] }> = [];
  for (const draft of drafts) {
    const twin = twinOf(draft, japan);
    if (!twin) {
      alone.push(draft.set.id);
      continue;
    }
    pairs.push({ draft, twin });
    draft.set.date ??= twin.set.date;
    draft.set.serie ??= twin.set.serie;
    // Номера у покемонов японские. Но одного покемона двух хозяев сет ставит по своему алфавиту: Магма раньше Аквы, а в Японии наоборот
    for (const slot of draft.slots.filter(({ card }) => isPokemon(card))) {
      if (!slot.card.hp && slot.card.dexIds.length === 0) slot.card.dexIds = dexOf(slot.card.name, 'ko');
      const other = twinCard(slot, twin);
      if (!other) continue;
      const rivals = twin.slots.filter(({ card }) => card.hp === slot.card.hp && card.dexIds.length > 0 && sameKind(card, other.card) && card.english !== other.card.english);
      if (rivals.length === 0) fillFromTwin(slot.card, other.card);
      else doubtful.push({ slot, options: [other, ...rivals] });
    }
  }
  const learn = () => {
    for (const draft of drafts) for (const { card } of draft.slots) if (card.english) toEnglish.learn(card.name, card.english);
  };
  learn();
  for (const [frame, english] of KOREAN_FRAMES) toEnglish.know(frame, english);
  for (const { slot, options } of doubtful) {
    const english = plain(toEnglish.translate(slot.card.name));
    fillFromTwin(slot.card, (options.find(({ card }) => plain(card.english) === english) ?? options[0]!).card);
  }

  // Тренеры и энергия — по составу сетов (pairs.ts). ce-dric подписывает карты японскими именами, но местами неверно: они — только там, где состав молчит
  const trainers = (draft: Draft) => draft.slots.map((slot) => slot.card).filter((card) => !isPokemon(card));
  const compositions = pairs.map(({ draft, twin }) => ({ own: trainers(draft).map((card) => ({ ...card, name: baseName(card.name) })), twin: trainers(twin) }));
  const spelled = new Map(japan.flatMap(trainers).filter((card) => card.english).map((card) => [plain(card.english), card.name]));
  const seen = pairNames(compositions, new Map([
    ...Object.entries(ENERGIES).map(([korean, sign]) => [plain(`기본 ${korean} 에너지`), `基本${sign}エネルギー`] as const),
    ...KOREAN.flatMap(([korean, name]) => (spelled.has(plain(name)) ? [[plain(korean), spelled.get(plain(name))!] as const] : [])),
  ]));
  const written = Map.groupBy([...cedric.values()].flatMap((raw) => raw.cards).filter((card) => card.nameKo && card.nameJa), (card) => plain(baseName(card.nameKo!)));
  const japanese = pairNames(compositions, new Map([...[...written].map(([name, cards]) => [name, mostCommon(cards.map((card) => card.nameJa))!] as const), ...seen]));
  const english = new Map(japan.flatMap(trainers).filter((card) => card.english).map((card) => [plain(card.name), card.english!]));
  const twins = new Map(pairs.map(({ draft, twin }) => [draft, Map.groupBy(trainers(twin), (card) => plain(card.name))]));
  for (const draft of drafts) {
    for (const card of trainers(draft)) {
      const name = plain(japanese.get(plain(baseName(card.name))));
      const same = twins.get(draft)?.get(name);
      if (same) fillFromTwin(card, same.find((other) => isSecret(other) === isSecret(card)) ?? same[0]!);
      card.english = english.get(name) ?? null;
    }
  }
  learn();
  for (const [korean, name] of KOREAN) toEnglish.say(korean, name);
  let translated = 0;
  for (const draft of drafts) {
    for (const { card } of draft.slots) {
      if (!card.english && (card.english = toEnglish.translate(card.name))) translated++;
      if (card.dexIds.length === 0 && card.hp) card.dexIds = card.english ? dexOf(card.english, 'en') : dexOf(card.name, 'ko');
    }
  }
  log.push(...addKorea(drafts, korea, listed, new Map(pairs.map(({ draft, twin }) => [draft, twin])), japan, toEnglish));
  const cards = drafts.flatMap((draft) => draft.slots.map((slot) => slot.card));
  nameAttacks(cards, japan, 'ko');
  printAttacks(cards, 'ko');
  borrowDates(drafts, [], ja);
  fillKinds(drafts, 'ko');
  // У сетов начала 2000-х имена взяты по номерам: «아가씨» там Lass, а на современных картах — Beauty
  settleNames(drafts.filter(({ origin }) => origin !== 'korea'), 'ko');
  const changed = settleByEnglish(drafts, japan);
  log.push(`ko: вид исправлен по японской карте у ${changed.length}: ${changed.join('; ')}`);
  const facts = settleFacts(drafts, japan, 'ko');
  log.push(`ko: HP, тип и стадия исправлены по японской карте у ${facts.length}: ${facts.join('; ')}`);
  log.push(`ko: вторых половин карт добавлено ${addParts(drafts)}`);
  fillVariants(drafts);
  log.push(`ko: имён тренеров узнано по составу ${seen.size}, вместе с ce-dric ${japanese.size}; покемонов двух хозяев ${doubtful.length}`);
  log.push(`ko: сетов ${drafts.length}, без японской пары ${alone.length}: ${alone.join(', ')}; вне каталога ${extra}; имён по словарю ${translated} (${toEnglish.size})`);
  const sets = drafts.map(finish).filter((set) => set.cards.length > 0).sort((a, b) => (a.date ?? '0').localeCompare(b.date ?? '0'));
  log.push(`ko: вместо мёртвых сканов взяты японские: ${replaceScans(sets, ja).join(' ')}`);
  return { sets, drafts, log };
}

/** Сканы, которых на официальном сервере нет (24 декабря 2026 проверены все), и XY-P 112: под его номером лежит карта 113. */
const DEAD_SCANS = /\/(?:SVI_\d+|bw_promo_043|bw1_fs_g_en_1|XYpromo_(?:112|126)|S8b_22[789]|M6_07[246]|M6a_(?:152|16[678])|MEE_021|MEZ_021|MEM_019)\.\w+$/;

/** Ставит на их место скан японской печати. */
function replaceScans(sets: readonly AtlasSetInput[], ja: Atlas): string[] {
  const ko = new Atlas(packAtlas('ko', sets, ''));
  const dead = sets.flatMap(({ cards }) => cards).filter(({ path }) => DEAD_SCANS.test(path ?? ''));
  for (const card of dead) {
    const pair = pairOf(ko, ko.find(card.id), ja);
    card.path = pair < 0 ? null : pictureOf(ja.card(pair), 'ja');
  }
  return dead.map(({ id, path }) => (path ? id : `${id} (без скана)`));
}
