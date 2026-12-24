import type { AtlasSetInput } from '@/lib/atlas/format';
import { SCAN_LIMITLESS } from '@/lib/atlas/format';
import { limitlessImage, limitlessSetCode } from '@/lib/limitless';
import { bare, catalogInput, emptySet, plain, readGroups, readLimitlessEnglish, readOfficial, readTcgdex, type Group, type LimitlessScan, type OfficialCard, type Product } from './read';
import { spelled } from '@/lib/atlas/input';
import { nameSimilarity } from '@/lib/matching';
import { addSlot, attachRest, draftOf, fillFromProduct, fillKinds, fillVariants, finish, isPokemon, isVariantProduct, officialHp, officialInput, overlaps, productEnglish, productInput, settleByEnglish, spaced, type Draft, type Slot } from './merge';
import { completeProducts, only, settleFacts, settleStages, typeKey } from './facts';
import { dexOf } from './names';

/** «ナッシー[Exeggutor]»: одну карту сета Evolutions TCGdex записал по-японски, с переводом в скобках. */
const inEnglish = (text: string): string => text.replace(/^[^\x00-\x7F]+\[([^\]]+)\]$/, '$1');

/**
 * Английские карты: каталог TCGdex (без цифровых карт TCG Pocket) и товары TCGplayer — цены, картинки и карты,
 * которых в TCGdex нет: колоды чемпионатов, Prize Pack, карты лиг и наборов.
 */
export function buildEn(japan: readonly Draft[]): { sets: AtlasSetInput[]; drafts: Draft[]; log: string[] } {
  const log: string[] = [];
  const drafts: Draft[] = [];
  const tcgdex = readTcgdex('en');
  for (const [id, cards] of tcgdex.cards) {
    const info = tcgdex.info[id] ?? {};
    if (info.serie === 'tcgp' || cards.some((card) => card.image?.includes('/tcgp/')) || /^(?:P-A|[AB]\d[ab]?)$/.test(id)) continue;
    const draft = draftOf(
      emptySet({ id, name: info.name ?? id, english: info.name ?? null, code: info.abbreviation ?? null, date: info.releaseDate ?? null, serie: info.serie ?? null, total: info.official ? String(info.official) : null }),
      'tcgdex',
    );
    for (const card of cards) {
      // У половины карт LV.X в TCGdex имя без «LV.X», а на карте оно есть; золотая звезда записана тремя способами
      const title = spelled(spaced(inEnglish(card.name.trim()).replaceAll('’', "'").replace(/ (?:★|Star)$/, card.hp ? ' ☆' : '$&')));
      const name = card.stage === 'LEVEL-UP' && !/LV\.?X/i.test(title) ? `${title} LV.X` : title;
      const attacks = (card.attacks ?? []).map((attack) => ({ name: inEnglish(attack.name ?? '') }));
      addSlot(draft, {
        card: catalogInput({ ...card, attacks }, { number: decodeURIComponent(card.localId), name, english: name, rarity: name.endsWith('◇') ? 'Prism Rare' : (tcgdex.rarity.get(card.id) ?? null) }),
      });
    }
    drafts.push(draft);
  }

  const groups = readGroups(3).filter((group) => group.products.length > 0);
  const rows: string[] = [];
  const alone: Group[] = [];
  let paired = 0;
  let extra = 0;
  const pairs = groups.map((group) => ({ group, best: pairFor(drafts, group, group.products) })).sort((a, b) => (b.best?.same ?? 0) - (a.best?.same ?? 0));
  for (const { group, best } of pairs) {
    if (!best) {
      alone.push(group);
      continue;
    }
    // Группа бывает из двух наших сетов: у «EX Unseen Forces» буквы Unown в TCGdex лежат отдельно
    const targets = [best.draft];
    let left = [...sorted(group.products)];
    for (let target: Draft | undefined = best.draft; target; ) {
      const draft: Draft = target;
      if (!draft.set.group) {
        draft.set.group = group.id;
        draft.set.date ??= group.published;
      }
      left = left.filter((product) => {
        const slot = product.number ? draft.numbers.get(bare(product.number))?.find((item) => sameNamed(item, { ...asCard(product), hp: null })) : undefined;
        if (!slot) return true;
        if (!slot.product) {
          fillFromProduct(slot, product);
          paired++;
        }
        return false;
      });
      const next = pairFor(drafts.filter((item) => !targets.includes(item)), group, left);
      target = next && next.same >= next.draft.slots.length * 0.8 ? next.draft : undefined;
      if (target) targets.push(target);
    }
    let added = 0;
    for (const product of left) {
      if (!product.number || isVariantProduct(product) || best.draft.numbers.has(bare(product.number))) continue;
      addSlot(best.draft, { card: productInput(product), product });
      added++;
    }
    extra += added;
    rows.push(`  ${group.id} ${group.name} → ${targets.map((draft) => `${draft.set.id} ${draft.set.name}`).join(' + ')}: ${best.same} из ${best.draft.slots.length - added}${added ? `, добавлено ${added}` : ''}`);
  }
  for (const group of alone) {
    const same = byNames(drafts, group);
    if (same) {
      rows.push(`  ${group.id} ${group.name} → по именам ${same.set.id} ${same.set.name}`);
      continue;
    }
    const draft = draftOf(emptySet({ id: `tp${group.id}`, name: group.name, english: group.name, code: group.abbreviation || null, date: group.published, group: group.id }), 'tcgplayer');
    const seen = new Set<string>();
    for (const product of sorted(group.products)) {
      // Энергии двух серий под одним номером: «Basic Grass Energy - 001» и «Basic Grass Energy - MEE 001»
      const key = `${bare(product.number)}|${plain(productEnglish(product))}|${product.hp ?? ''}|${/- MEE \d/.test(product.name)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      addSlot(draft, { card: productInput(product), product });
    }
    drafts.push(draft);
  }
  const byId = new Map(groups.map((group) => [group.id, group.products]));
  const rest = attachRest(drafts.map((draft) => [draft, byId.get(draft.set.group ?? 0) ?? []]));
  vote(drafts, log);
  const own = drafts.filter((draft) => draft.origin === 'tcgplayer');
  log.push(`en: групп TCGplayer ${groups.length}, привязано ${rows.length} (товаров ${paired} и ${rest} по одному номеру, добавлено карт ${extra}), своих сетов ${own.length}`, ...rows);
  log.push(`  свои сеты: ${own.map((draft) => `${draft.set.name} (${draft.slots.length})`).join('; ')}`);
  for (const draft of drafts) {
    for (const { card } of draft.slots) {
      // Вид — по имени: у TCGdex он местами неверный или не весь («Mewtwo & Mew-GX»)
      const dex = isPokemon(card) ? dexOf(card.name, 'en') : [];
      if (dex.length > 0) card.dexIds = dex;
      // Напечатанные атаки у английских карт и есть английские: второй список нужен только без первого
      if (card.attacks.length === 0) card.attacks = card.attacksEnglish;
      card.attacksEnglish = [];
    }
  }
  markScans(drafts, log);
  fillKinds(drafts, 'en');
  const changed = settleByEnglish(drafts);
  log.push(`  вид по другим картам с тем же именем исправлен у ${changed.length}: ${changed.join('; ')}`);
  const completed = completeProducts(drafts, drafts.flatMap((draft) => draft.slots.map(({ card }) => card)));
  log.push(`  тип, а где не было — и HP взяты у карты с теми же атаками у ${completed.length}: ${completed.join('; ')}`);
  const facts = settleFacts(drafts, japan, 'en');
  log.push(`  HP, тип и стадия исправлены по японской карте у ${facts.length}: ${facts.join('; ')}`);
  const stages = settleStages(drafts, [...drafts, ...japan]);
  log.push(`  стадия исправлена по виду покемона у ${stages.length}: ${stages.join('; ')}`);
  fillVariants(drafts);
  const sets = drafts.map(finish).filter((set) => set.cards.length > 0).sort((a, b) => (a.date ?? '0').localeCompare(b.date ?? '0'));
  return { sets, drafts, log };
}

const asCard = (product: Product) => ({ number: product.number, name: null, english: productEnglish(product), hp: product.hp });

/** У английских баз имена на одном языке: одного HP мало, имя должно совпасть. */
const basic = (name: string | null | undefined) => (name ?? '').replace(/^basic\s+(?=\w+ energy)/i, '');
function sameNamed(slot: Slot, other: { english?: string | null; hp: number | null }): boolean {
  if (slot.card.hp && other.hp && slot.card.hp !== other.hp) return false;
  const [ours, theirs] = [basic(slot.card.english), basic(other.english)];
  return ours === theirs || nameSimilarity(ours, theirs) >= 0.75;
}

/** Наш сет для группы TCGplayer: тот же номер и имя у большей части и группы, и сета. */
function pairFor(drafts: readonly Draft[], group: Group, products: readonly Product[]): { draft: Draft; same: number } | null {
  const cards = [...new Map(products.filter((product) => product.number).map((product) => [`${bare(product.number)}|${plain(productEnglish(product))}`, asCard(product)])).values()];
  const numbers = new Set(cards.map((card) => bare(card.number))).size;
  const coded = (draft: Draft) => (group.abbreviation && [draft.set.code, draft.set.id].some((code) => plain(code) === plain(group.abbreviation)) ? 0.5 : 0);
  return overlaps(drafts, cards, sameNamed)
    .filter(({ draft, same }) => same >= 3 && same / numbers >= 0.5 && same / Math.min(numbers, draft.slots.length) >= 0.6)
    .sort((a, b) => b.same + coded(b.draft) - a.same - coded(a.draft))[0] ?? null;
}

/**
 * Сет, где номера баз разные: у переизданий TCGplayer пишет номер с карты («4/102»), TCGdex — свой («CC002»).
 * Имя и HP у каждой карты в таких наборах одни. Напечатанный номер остаётся у карты для сканера.
 */
function byNames(drafts: readonly Draft[], group: Group): Draft | null {
  const products = sorted(group.products);
  for (const draft of drafts) {
    if (draft.set.group || draft.origin !== 'tcgdex') continue;
    const taken = new Map<Slot, Product>();
    for (const product of products) {
      const slot = draft.slots.find((item) => !taken.has(item) && sameNamed(item, asCard(product)));
      if (slot) taken.set(slot, product);
    }
    if (taken.size < 10 || taken.size < draft.slots.length * 0.8 || taken.size < products.length * 0.5) continue;
    draft.set.group = group.id;
    for (const [slot, product] of taken) {
      fillFromProduct(slot, product);
      if (product.number && bare(product.number) !== bare(slot.card.number)) slot.card.printed = product.total ? `${product.number}/${product.total}` : product.number;
    }
    return draft;
  }
  return null;
}

/** HP и тип у баз местами расходятся: у «Quagsire» из Unseen Forces в TCGdex тип — огонь. Третья база решает большинством; без неё остаётся то, что в TCGdex. */
function vote(drafts: readonly Draft[], log: string[]): void {
  const byName = new Map<string, OfficialCard[]>();
  for (const card of readOfficial('en')) {
    const key = `${bare(card.number)}|${plain(card.name)}`;
    byName.set(key, [...(byName.get(key) ?? []), card]);
  }
  let fixed = 0;
  let open = 0;
  const retyped: string[] = [];
  for (const draft of drafts) {
    for (const { card, product } of draft.slots) {
      const same = (byName.get(`${bare(card.number)}|${plain(card.name)}`) ?? []).filter((other) => !draft.set.total || bare(String(other.set_total ?? '')) === bare(draft.set.total));
      const types = only(same.map((other) => typeKey(officialInput(other, '', 'en'))));
      if (types && types !== typeKey(card) && (card.types.length === 0 || (product && types === typeKey(product)))) {
        retyped.push(`${card.id} ${card.name}: ${typeKey(card) || 'нет'} → ${types}`);
        card.types = types.split('+');
      }
      if (!product?.hp || !card.hp || product.hp === card.hp) continue;
      const votes = same.map(officialHp);
      if (votes.includes(product.hp) && !votes.includes(card.hp)) {
        card.hp = product.hp;
        fixed++;
      } else if (!votes.includes(card.hp)) open++;
    }
  }
  log.push(`  HP расходится: исправлено ${fixed}, не решено ${open}; тип исправлен у ${retyped.length}: ${retyped.join('; ')}`);
}

/** Номер без букв и нулей: промо у TCGdex — «BW01», «SWSH001», у Limitless — «1». */
const digits = (number: string) => number.replace(/^\D*0*/, '');

/**
 * У каких карт есть скан на CDN Limitless (он отвечает в разы быстрее TCGdex). Сет находится по коду, а если коды
 * разные — по номерам и именам. Скан засчитывается карте, только если там под её номером карта с тем же именем
 * и адрес, который построит расширение (limitlessImage), — тот самый, что в списке сета. У сетов, где номера у баз
 * записаны по-разному (промо, 30th Classic Collection), карта хранит сам адрес. Сканы старых сетов в их списках
 * лежат не на их CDN, а в закрывающемся pokemontcg.io: они не берутся.
 */
function markScans(drafts: readonly Draft[], log: string[]): void {
  const sources = readLimitlessEnglish()
    .map(({ code, scans }) => ({ code, scans: scans.filter((scan) => scan.url.startsWith('https://limitlesstcg.')) }))
    .filter(({ scans }) => scans.length > 0)
    .map(({ code, scans }) => ({ code, scans, byUrl: new Map(scans.map((scan) => [scan.url, scan])) }));
  const byCode = new Map(sources.map((source) => [source.code, source]));
  const without: string[] = [];
  let marked = 0;
  let addressed = 0;
  const large = (scan: LimitlessScan) => scan.url.replace(/_XS\.png$/, '_LG.png');
  /** Сет, где те же карты под другой записью номера: адреса сканов по карте. */
  const renumbered = (draft: Draft) =>
    sources
      .map(({ code, scans }) => {
        const urls = new Map<Slot, string>();
        for (const slot of draft.slots) {
          const same = scans.filter((scan) => digits(scan.number) === digits(slot.card.number) && sameNamed(slot, { english: scan.name, hp: null }));
          if (same.length === 1) urls.set(slot, large(same[0]!));
        }
        return { code, urls };
      })
      .sort((a, b) => b.urls.size - a.urls.size)[0];
  /** 30th Classic Collection: у TCGdex свой порядок карт, а имена не повторяются. Подсет — номера с одной приставкой. */
  const byNameOnly = (draft: Draft, { code, scans }: (typeof sources)[number]) =>
    [...new Set(scans.map((scan) => scan.number.replace(/\d+$/, '')))]
      .map((prefix) => {
        const urls = new Map<Slot, string>();
        const subset = scans.filter((scan) => scan.number.replace(/\d+$/, '') === prefix);
        for (const slot of draft.slots) {
          const same = subset.filter((scan) => plain(scan.name) === plain(slot.card.english));
          if (same.length === 1 && draft.slots.filter((other) => plain(other.card.english) === plain(slot.card.english)).length === 1) urls.set(slot, large(same[0]!));
        }
        return { code, urls };
      })
      .sort((a, b) => b.urls.size - a.urls.size)[0];
  for (const draft of drafts) {
    if (draft.origin !== 'tcgdex') continue;
    const marks = (source: (typeof sources)[number]) =>
      draft.slots.filter((slot) => {
        const scan = source.byUrl.get(limitlessImage({ region: 'en', set: source.code, number: slot.card.number }, 'XS') ?? '');
        return scan && sameNamed(slot, { english: scan.name, hp: null });
      });
    const coded = draft.set.code ? byCode.get(limitlessSetCode('en', draft.set.code)) : undefined;
    const best = [...(coded ? [coded] : sources)].map((source) => ({ source, slots: marks(source) })).sort((a, b) => b.slots.length - a.slots.length)[0];
    if (!best || best.slots.length < Math.min(5, draft.slots.length * 0.5)) {
      const other = [renumbered(draft), coded && byNameOnly(draft, coded)].find((found) => found && found.urls.size >= draft.slots.length * 0.6);
      if (other) {
        for (const [{ card }, url] of other.urls) card.path ??= url;
        addressed += other.urls.size;
        log.push(`  Limitless ${other.code} → ${draft.set.id} по адресам: ${other.urls.size} из ${draft.slots.length}`);
        continue;
      }
      without.push(`${draft.set.id} ${draft.set.name} (${draft.slots.length}${coded ? `, код ${coded.code}` : ''})`);
      continue;
    }
    draft.set.limitless = best.source.code;
    for (const { card } of best.slots) card.scans = (card.scans ?? 0) | SCAN_LIMITLESS;
    marked += best.slots.length;
    if (best.slots.length < draft.slots.length) log.push(`  Limitless ${best.source.code} → ${draft.set.id}: ${best.slots.length} из ${draft.slots.length}`);
  }
  log.push(`  сканы Limitless: ${marked} карт и ${addressed} по адресам; нет у сетов: ${without.join('; ')}`);
}

/** Обычная печать раньше узоров, штампов и изданий: её товар и становится товаром карты. */
const sorted = (products: readonly Product[]) => [...products].sort((a, b) => Number(isVariantProduct(a)) - Number(isVariantProduct(b)) || a.id - b.id);
