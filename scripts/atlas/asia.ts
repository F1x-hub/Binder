import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Atlas, AtlasCardInput, AtlasSetInput } from '@/lib/atlas/format';
import { nameFrom } from '@/lib/atlas/english';
import { SCAN_TCGDEX, VARIANT_REVERSE } from '@/lib/atlas/format';
import { fitsName } from '@/lib/atlas/sources';
import { asiaCardFrom, asiaImage, asiaRegionOf, asiaSetsFrom, quotedName, withoutKind } from '@/lib/asia-tw';
import { bare, catalogInput, emptySet, mostCommon, pad, plain, readOfficial, readTcgdex, source, typesOf, type OfficialCard } from './read';
import {
  addParts, addSlot, borrowDates, draftOf, fillFromOfficial, fillFromTwin, fillKinds, fillVariants, finish, forget, officialHp, officialInput, sameCard, settleByEnglish, settleNames, settleRarities, twinCard, twinOf, type Draft, type Slot,
} from './merge';
import { nameAttacks, printAttacks } from './attacks';
import { settleFacts } from './facts';
import { CHINESE, CHINESE_FRAMES, INDONESIAN, INDONESIAN_FRAMES, TAIWANESE, THAI } from './hand-names';
import { dexOf, englishSpecies, registerSpecies, simplifier, Translator } from './names';
import { pagesByNumber, type Order } from './places';
import { complete, japanesePrints, printsIn, ranges, setBy, settleSecrets, totalIn, type Print } from './secrets';
import { addToplo, settleArtists } from './toplo';

export type Region = 'zh-tw' | 'id' | 'th';
export type AsiaResult = { region: Region; sets: AtlasSetInput[]; drafts: Draft[]; toEnglish: Translator; log: string[] };

/**
 * Когда вышли сеты, состава которых нет ни в одной выгрузке: примерно, по месяцу картинок в списке товаров сайта
 * (/id/products/, 23 декабря 2026). По ним сет встаёт в каталоге на своё место.
 */
const SITE_DATES: Record<string, string> = {
  MA7: '2026-12-18', MA6: '2026-09', MATL: '2026-07', MATK: '2026-07', MATS: '2026-07', MATH: '2026-07', MA5: '2026-06', MA4: '2026-03', MAAL: '2026-01', MAAF: '2026-01',
  MA3: '2026-01', MA2: '2025-11', MA1: '2025-09', SV11s: '2025-07', SV10s: '2025-06', SCF: '2022-10', SCE: '2022-04',
};

/** Сборные сеты Тайваня: TCGdex их дат не знает. */
const TAIWANESE_DATES: Record<string, string> = { AC1: '2019-10-09', AC2: '2019-12-20', AS5: '2020-02-18', AS6: '2020-04-10', SC2: '2020-08-21' };

/**
 * Тайские сеты Sun & Moon, которых на официальном сайте нет: код, имя и день выхода. Карты под теми же номерами — в индонезийских
 * сетах AS1–AS4 и в тайваньских AS5 и AS6. У колод AS2D, AS3D и AS4D номера в Таиланде свои, и их не знает никто.
 */
const THAI_SETS: ReadonlyArray<[code: string, name: string, date: string]> = [
  ['AS1a', 'เฟิร์สอิมแพค ชุด A', '2019-02-01'], ['AS1b', 'เฟิร์สอิมแพค ชุด B', '2019-02-01'], ['AS1D', 'GX Starter Deck เฟิร์สอิมแพค', '2019-02-01'],
  ['AS2a', 'ปลุกตำนาน ชุด A', '2019-05-09'], ['AS2b', 'ปลุกตำนาน ชุด B', '2019-05-09'],
  ['AS3a', 'เงาอำพราง ชุด A', '2019-08-11'], ['AS3b', 'เงาอำพราง ชุด B', '2019-08-11'],
  ['AS4a', 'เทพเวหา ชุด A', '2019-11-22'], ['AS4b', 'เทพเวหา ชุด B', '2019-11-22'],
  ['AS5a', 'ดับเบิ้ลเบิร์ส ชุด A', '2020-02-27'], ['AS5b', 'ดับเบิ้ลเบิร์ส ชุด B', '2020-02-27'], ['AS5D', 'GX Starter Deck ดับเบิ้ลเบิร์ส', '2020-02-27'],
  ['AS6a', 'ศึกตำนาน ชุด A', '2020-05-24'], ['AS6b', 'ศึกตำนาน ชุด B', '2020-05-24'], ['AS6D', 'GX Starter Deck ศึกตำนาน', '2020-05-24'],
];

/** Сет, который в тайваньской выгрузке назван не так, как на сайте и на картах. */
const SITE_CODE: Record<string, string> = { AS6Dout: 'AS6D', SVO: 'SVOM' };

/** Номер, который выгрузка записала неверно: у 異獸能量◇ (Beast Energy ◇) из AC2a — 18 вместо 198. */
const MISPRINTED: Record<number, string> = { 4639: '198' };

/**
 * Чего на странице сайта не хватает или что там неверно, по номеру страницы; остальное правит японская карта (facts.ts).
 * У 6023 и 6024 текст стоит от старых карт, а на картинках — промо 345/S-P и 346/S-P.
 */
const CORRECTIONS: Record<Region, Record<number, Partial<OfficialCard>>> = {
  'zh-tw': { 1037: { name: '伽勒爾 呆殼獸V' } },
  id: {
    1938: { hp: 60 }, 3670: { hp: 60 },
    3425: { hp: 70, author: ['Kyoko Umemoto'], attacks: [{ name: 'Potongan Ganda' }] }, 3438: { hp: 60, author: ['Megumi Mizutani'], attacks: [{ name: 'Menggaruk' }, { name: 'Mengelabui' }] },
    3471: { types: ['Colorless'], author: ['kirisAki'], attacks: [{ name: 'Bear Hug' }, { name: 'Superpower' }] }, 3194: { name: 'Royal Mask' },
    1729: { types: ['Water'] }, 1730: { types: ['Water'] }, 1908: { types: ['Metal'] },
    6023: { number: '345', set_total: 'S-P', author: ['Sanosuke Sakuma'] }, 6024: { number: '346', set_total: 'S-P', author: ['Souichirou Gunjima'] },
  },
  th: { 57: { name: 'อิเอซซันV' }, 737: { name: 'ไฟร์แอโรว์V' }, 3749: { types: ['Metal'], pokedex_number: 375 } },
};

/** Страницы, на которых стоит текст соседней карты: чья она, видно по картинке. */
const TEXT_FROM: Partial<Record<Region, Record<number, number>>> = { id: { 4050: 4051, 4051: 4052, 4052: 4050, 4177: 4178, 4178: 4177 } };

/** У TCGdex в промо SV-P верны имя и номер, а сведения — от других карт: тайваньский 050, детектив Пикачу, — трава с HP 70. */
const isMixedUp = (set: string): boolean => set === 'SV-P';

/** Страницы карт сетов по порядку, как их выдаёт сайт (sets-{регион}.json). */
function readOrder(region: Region): Record<string, Order> {
  const file = join(source.root, `asia/sets-${asiaRegionOf(region)}.json`);
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Record<string, Order>) : {};
}

/** Карта сайта Pokémon Asia в форме официальной базы: код сета и номер её страницы. */
type SiteCard = { code: string; page: number; card: OfficialCard };

/** Скачанная страница сайта: карту из двух или четырёх частей он показывает одной, а номеров на ней несколько. */
function pageCards(region: Region, id: number, html: string): SiteCard[] {
  const page = asiaCardFrom(asiaRegionOf(region)!, id, html);
  if (!page?.setCode) return [];
  const { category, stage, trainerType, energyType, hp, types, dexId, illustrator, attacks } = page.facts;
  const card: OfficialCard = {
    path: '', name: page.name, set_total: page.total ?? '', hp: hp ?? undefined, types: types ?? [], stage: stage ?? undefined,
    card_type: hp ? 'Pokémon' : category === 'Energy' ? `${energyType === 'Normal' ? 'Basic' : 'Special'} Energy` : (trainerType ?? ''),
    pokedex_number: dexId?.[0], author: illustrator ? [illustrator] : [], attacks: attacks as OfficialCard['attacks'], img: page.image,
    ...CORRECTIONS[region][id],
  };
  return [card.number ?? page.number, ...page.also].map((number) => ({ code: page.setCode!, page: id, card: { ...card, number } }));
}

function readPages(region: Region): SiteCard[] {
  const file = join(source.root, `asia/cards-${asiaRegionOf(region)}.ndjson`);
  if (!existsSync(file)) return [];
  const pages = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { id: number; html: string });
  // Обычная печать карты стоит на сайте раньше её узоров
  const cards = pages.sort((a, b) => a.id - b.id).flatMap(({ id, html }) => pageCards(region, id, html));
  return cards.map((own) => {
    const text = cards.find(({ page }) => page === TEXT_FROM[region]?.[own.page])?.card;
    return text ? { ...own, card: { ...text, number: own.card.number, set_total: own.card.set_total, img: own.card.img } } : own;
  });
}

/** Карта без номера, которая уже есть: её узнаёт картинка. TCGdex картинок не знает, у его карт решает имя. */
function unnumbered({ slots }: Draft, card: OfficialCard): Slot | undefined {
  const same = slots.filter((slot) => /^(?:no\d+)?$/.test(slot.card.number));
  return same.find((slot) => slot.card.path === card.img) ?? same.find((slot) => !slot.official && plain(slot.card.name) === plain(card.name));
}

/**
 * Списки Тайваня, Индонезии и Таиланда. ID карт в альбомах — из TCGdex, остальные карты — из официальной базы: у Тайваня это
 * выгрузка, у всех трёх — страницы сайта (asia-pages.mjs).
 */
export function buildAsia(region: Region, japan: readonly Draft[], ja: Atlas, others: readonly AsiaResult[] = []): AsiaResult {
  const twins = others.flatMap(({ drafts }) => drafts.filter(({ origin }) => origin !== 'copy'));
  const log: string[] = [];
  const drafts: Draft[] = [];
  const codes = new Map<string, Draft>();
  const site = new Map(asiaSetsFrom(readFileSync(join(source.root, `asia/asia-${asiaRegionOf(region)}.html`), 'utf8')).map((set) => [set.code.toLowerCase(), set]));
  const tcgdex = readTcgdex(region);
  const add = (id: string, name: string, origin: string, extra: Partial<AtlasSetInput> = {}): Draft => {
    const draft = draftOf(emptySet({ id, name, ...extra }), origin);
    drafts.push(draft);
    codes.set(id.toLowerCase(), draft);
    return draft;
  };
  for (const [id, cards] of tcgdex.cards) {
    const info = tcgdex.info[id] ?? {};
    const draft = add(id, info.name ?? tcgdex.sets.find((set) => set.id === id)?.name ?? id, 'tcgdex', { date: info.releaseDate ?? null, serie: info.serie ?? null });
    for (const card of cards) {
      const input = catalogInput({ ...card, name: withoutKind(card.name.trim()) }, { rarity: tcgdex.rarity.get(card.id) ?? null });
      addSlot(draft, { card: isMixedUp(id) ? forget(input) : input });
    }
  }

  /** Сет с таким кодом; новый называется так же, как на сайте. */
  const draftFor = (code: string, name: string): Draft => {
    const known = site.get(code.toLowerCase());
    return codes.get(code.toLowerCase()) ?? add(known?.code ?? code, known?.name ?? name, 'official');
  };

  // ---- Официальные карты: выгрузка Тайваня и скачанные страницы; карты без номера — после остальных, по порядку страниц ----
  const official = [...(region === 'zh-tw' ? officialTaiwan() : []), ...readPages(region)].sort((a, b) => Number(!a.card.number) - Number(!b.card.number) || (a.card.number ? 0 : a.page - b.page));
  let filled = 0;
  let extra = 0;
  for (const { code, page, card } of official) {
    const draft = draftFor(code, quotedName(card.set_full_name ?? code));
    const same = card.number ? (draft.numbers.get(bare(card.number)) ?? []).find((slot) => sameCard(slot, { name: card.name ?? null, hp: officialHp(card) }) !== false) : unnumbered(draft, card);
    if (same) {
      if (CORRECTIONS[region][page]?.name) same.card.name = card.name!;
      if (!same.official) fillFromOfficial(same, card, region);
      // Вторая карта того же номера — реверс или узор («001-2.json»)
      else if (card.number && same.official.img !== card.img) same.card.variants |= VARIANT_REVERSE;
      // Карту без номера по картинке узнаёт и браузер, который читает промо дальше
      if (!same.card.path && card.img && !(card.number && same.card.scans & SCAN_TCGDEX)) same.card.path = card.img;
      filled++;
      continue;
    }
    const input = officialInput(card, draft.set.id, region);
    if (!input.number || draft.numbers.has(bare(input.number))) input.id = `${input.id}.${page}`;
    addSlot(draft, { card: { ...input, path: card.img ?? null }, official: card });
    extra++;
  }
  log.push(`${region}: сетов TCGdex ${tcgdex.cards.size}, официальных карт ${official.length}: дополнено ${filled}, новых ${extra}; сетов ${drafts.length}`);

  // Тайваньский S6H обе базы хранят с атаками другого сета: у 001 они от S6K-028, у 002 — от S6K-029 и так далее
  if (region === 'zh-tw') for (const { card } of codes.get('s6h')!.slots) card.attacks = [];
  if (region === 'id') log.push(...addToplo(drafts, (code) => draftFor(code, code), japan));

  // ---- Пары: японская, а у Индонезии и Таиланда ещё и тайваньская ----
  const spoken = new Translator(region, 'en');
  const own = { 'zh-tw': TAIWANESE, id: INDONESIAN, th: THAI }[region];
  for (const [name, english] of own) spoken.say(name, english);
  if (region === 'id') for (const [frame, english] of INDONESIAN_FRAMES) spoken.know(frame, english);
  const pairs = new Map<Draft, Draft | null>();
  for (const draft of drafts) {
    const twin = twinOf(draft, twins) ?? twinOf(draft, japan);
    pairs.set(draft, twin);
    if (!twin) continue;
    draft.set.date ??= SITE_DATES[draft.set.id] ?? twin.set.date;
    if (!draft.slots.some(({ card }) => card.total)) draft.set.total ??= twin.set.total ?? mostCommon(twin.slots.map(({ card }) => card.total)) ?? null;
    for (const slot of draft.slots) {
      const other = twinCard(slot, twin);
      if (!other) continue;
      fillFromTwin(slot.card, other.card);
      slot.card.rarity = other.card.rarity ?? slot.card.rarity;
    }
  }
  // Сеты, собранные из нескольких японских: имена — по японским картам с тем же видом, HP и художником
  const nameRest = () => nameFrom(ja, region, drafts.filter(({ slots }) => slots.some(({ card }) => !card.english)).map(({ set, slots }) => ({ ...set, cards: slots.map(({ card }) => card) })));
  nameRest();
  if (region === 'th') {
    const names = new Map<number, string[]>();
    for (const draft of drafts) {
      for (const { card } of draft.slots) {
        // Вид без приставки: «Charizard ex» и «Hisuian Sneasler» его имя называют, а «Bloodmoon Ursaluna» — нет
        const [dex, ...more] = card.dexIds;
        const kind = (name: string) => name.replace(/^(?:Alolan|Galarian|Hisuian|Paldean|อโลลา|กาลาร์|ฮิซุย|พัลเดีย) /, '').replace(/(?:\s|(?<=[^\x00-\x7F]))(?:ex|VMAX|VSTAR|GX|V)$/, '');
        if (dex && more.length === 0 && card.english && plain(kind(card.english)) === plain(englishSpecies(dex))) names.set(dex, [...(names.get(dex) ?? []), kind(card.name)]);
      }
    }
    for (const [name, english] of THAI) {
      const [dex] = dexOf(english, 'en');
      if (dex && !names.has(dex) && plain(english) === plain(englishSpecies(dex))) names.set(dex, [name]);
    }
    registerSpecies('th', new Map([...names].map(([dex, list]) => [dex, mostCommon(list)!])));
  }
  for (const draft of drafts) for (const { card } of draft.slots) if (card.english ??= spoken.exact(card.name)) spoken.learn(card.name, card.english);

  // ---- Непрочитанные страницы: сайт выдаёт карты по номерам, поэтому видно, где чей скан и всех ли знает список ----
  const read = new Map<number, number[]>();
  for (const { page, card } of official) read.set(page, [...(read.get(page) ?? []), ...(Number(card.number) ? [Number(card.number)] : [])]);
  for (const [code, order] of Object.entries(readOrder(region))) {
    const draft = codes.get(code.toLowerCase());
    if (!draft) continue;
    const pages = pagesByNumber(order, (page) => read.get(page) ?? null);
    for (const { card } of draft.slots) {
      const page = pages.get(Number(card.number));
      if (page && !card.path && !(card.scans & SCAN_TCGDEX)) card.path = asiaImage(asiaRegionOf(region)!, page);
    }
    const last = Math.max(0, ...order.flatMap((page) => read.get(page ?? 0) ?? []));
    const isWhole = read.has(order.at(-1) ?? 0) && Array.from({ length: last }, (_, at) => String(at + 1)).every((number) => draft.numbers.has(number));
    const unknown = order.filter((page) => page && !read.has(page)).length;
    if (unknown > 0 && !isWhole) draft.set.partial = true;
    log.push(`${region}: ${code} — на сайте ${order.length}, не прочитано ${unknown}, в списке ${draft.slots.length}${draft.set.partial ? ', неполон' : ''}`);
  }
  // Сеты сайта, состава которых нет ни в одной выгрузке, лежат в списке пустыми: карты читаются с сайта, когда сет откроют
  const unread = [...site.values()].filter(({ code }) => !codes.get(code.toLowerCase())?.slots.length);
  for (const { code, name } of unread) {
    const draft = codes.get(code.toLowerCase()) ?? add(code, name, 'site');
    draft.origin = 'site';
  }
  log.push(`${region}: состав неизвестен у сетов сайта: ${unread.map(({ code, name }) => `${code} ${name}`).join('; ')}`);
  // Тайваньские тренеры — по общему с КНР словарю, упрощёнными знаками
  const simple = region === 'zh-tw' ? simplifier() : null;
  const chinese = new Translator('zh-cn', 'en');
  for (const [name, english] of CHINESE) chinese.say(name, english);
  for (const [frame, english] of CHINESE_FRAMES) chinese.know(frame, english);
  // Покемон без имени в парах — та же карта на другом языке: вид, HP и художник
  const same = new Map<string, Set<string>>();
  const content = (card: AtlasCardInput) => (card.hp && card.dexIds.length > 0 && card.illustrator ? `${card.dexIds.join('+')}|${card.hp}|${plain(card.illustrator)}|${card.types[0] ?? ''}` : null);
  for (const draft of [...twins, ...japan]) for (const { card } of draft.slots) {
    const key = card.english ? content(card) : null;
    if (key) same.set(key, (same.get(key) ?? new Set()).add(card.english!));
  }
  let translated = 0;
  const translate = () => {
    for (const draft of drafts) {
      for (const { card } of draft.slots) {
        const [alike = '', ...others] = same.get(content(card) ?? '') ?? [];
        if (!card.english && (card.english = spoken.translate(card.name) ?? (simple ? chinese.translate(simple(card.name)) : null) ?? (alike && others.length === 0 && fitsName(card, alike) ? alike : null))) {
          spoken.learn(card.name, card.english);
          translated++;
        }
        if (card.dexIds.length === 0 && card.hp) card.dexIds = card.english ? dexOf(card.english, 'en') : dexOf(card.name, region);
      }
    }
  };
  translate();
  // Кто остался без имени, того теперь меньше: тренера по виду карты и художнику находит и второй проход
  nameRest();
  for (const draft of drafts) for (const { card } of draft.slots) if (card.english && !spoken.exact(card.name)) spoken.learn(card.name, card.english);
  translate();

  // ---- Карты, которых официальный сайт не показывает: на Тайване они под японскими номерами, в Таиланде — под индонезийскими и тайваньскими ----
  const native = new Translator('en', region);
  for (const draft of drafts) for (const { card } of draft.slots) if (card.english) native.learn(card.english, card.name);
  const hand = new Map(own.map(([name, english]) => [plain(english), name]));
  const unnamed = new Set<string>();
  const nameOf = (english: string): string | null => {
    const name = native.exact(english) ?? hand.get(plain(english)) ?? native.exact(`Basic ${english}`) ?? native.translate(english);
    if (!name) unnamed.add(english);
    return name;
  };
  if (region === 'th') for (const [code, name, date] of THAI_SETS) if (!codes.has(code.toLowerCase())) add(code, name, 'copy', { date });
  for (const draft of drafts.filter(({ set }) => region !== 'id' && !/-P$/.test(set.id) && set.id !== 'SI')) {
    // Индонезия — раньше Тайваня: с ней у Таиланда общие и сборные сеты
    const donors = region === 'zh-tw' ? [] : [...others].reverse().flatMap((other) => [setBy(other.drafts, draft.set.id)].flatMap((donor) => (donor ? [{ donor, from: other.region }] : [])));
    const fits = donors.find(({ donor }) => draft.slots.length === 0 || (totalIn(donor) === totalIn(draft) && twinOf(draft, [donor])));
    const prints = region === 'zh-tw' ? japanesePrints(draft, japan) : fits ? printsIn(fits.donor, fits.from) : new Map<string, Print>();
    // У Тайваня обычных карт хватает, а чужой номер до числа карт сета — это японская карта, которой там нет
    const from = region === 'zh-tw' ? Number(totalIn(draft)) : 0;
    // Энергия с буквами вместо номера у изданий бывает разная: берётся, только когда сет переписывается целиком
    const isEmpty = draft.slots.length === 0;
    const added = complete(draft, new Map([...prints].filter(([number, { card }]) => isEmpty || card.total === 'RGB' || Number(number) > from)), nameOf);
    if (added.length > 0) log.push(`${region}: ${draft.set.id} дополнен картами ${fits ? `${fits.from} ` : ''}${ranges(added)}`);
  }
  log.push(`${region}: своего имени у добавленных карт нет: ${[...unnamed].join('; ') || 'таких нет'}`);

  const cards = drafts.flatMap((draft) => draft.slots.map((slot) => slot.card));
  nameAttacks(cards, japan, region);
  printAttacks(cards, region);
  const alone = [...pairs].filter(([, twin]) => !twin).map(([draft]) => draft.set.id);
  log.push(`${region}: без пары на другом языке ${alone.length} сетов: ${alone.join(', ')}; английских имён по словарю ${translated} (${spoken.size})`);
  log.push(`${region}: одно имя — одно английское: ${settleNames(drafts, region)}`);
  const changed = settleByEnglish(drafts, japan);
  log.push(`${region}: вид исправлен по японской карте у ${changed.length}: ${changed.join('; ')}`);
  for (const { set } of drafts) set.date ??= SITE_DATES[set.id] ?? (region === 'zh-tw' ? TAIWANESE_DATES[set.id.slice(0, 3).toUpperCase()] : null) ?? null;
  // Сайт выдаёт сеты от новых к старым: где даты нет, она примерно та же, что у соседа постарше
  let older = '';
  for (const { code } of [...site.values()].reverse()) {
    const set = codes.get(code.toLowerCase())?.set;
    if (!set || /-P$/.test(set.id)) continue;
    set.date ??= older.slice(0, 7) || null;
    older = set.date ?? older;
  }
  borrowDates(drafts, twins, ja);
  const facts = settleFacts(drafts, japan, region);
  log.push(`${region}: HP, тип и стадия исправлены по японской карте у ${facts.length}: ${facts.join('; ')}`);
  log.push(`${region}: вторых половин карт добавлено ${addParts(drafts)}`);
  fillKinds(drafts, region);
  settleSecrets(drafts, japan);
  settleRarities(drafts);
  if (region === 'id') log.push(`id: художник секретных карт исправлен: ${settleArtists(drafts, japan).join('; ')}`);
  fillVariants(drafts);
  const sets = drafts.filter(({ slots, origin }) => slots.length > 0 || origin === 'site').map(finish).sort((a, b) => (a.date ?? '0').localeCompare(b.date ?? '0'));
  return { region, sets, drafts, toEnglish: spoken, log };
}

/** Карты Тайваня с настоящим кодом сета: в папках и на странице он бывает с припиской («SV2a F», «SV9aF»). */
function officialTaiwan(): SiteCard[] {
  const cards = readOfficial('tc');
  const folderCode = new Map<string, string | null>();
  for (const [folder, list] of Object.entries(Object.groupBy(cards, (card) => card.path.split('/')[1]!))) {
    folderCode.set(folder, mostCommon(list!.map((card) => /^asia:(.+)-[^-]*$/.exec(card.print_key ?? '')?.[1])) ?? folder);
  }
  return cards.map((card) => {
    const folder = folderCode.get(card.path.split('/')[1]!)!;
    const code = SITE_CODE[folder] ?? folder;
    const page = Number(/(\d+)\.png$/.exec(card.img ?? '')?.[1]);
    const number = MISPRINTED[page] ?? card.number ?? '';
    // «n» из «n» и «a» — это «n/a»: номера на карте нет
    return { code, page, card: { ...card, ...(/^[A-Z]{3}$|^\d/.test(number) ? { number } : { number: '', set_total: /-P$/.test(code) ? code : '' }), ...CORRECTIONS['zh-tw'][page] } };
  });
}

export { pad, plain, typesOf };
