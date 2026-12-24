import type { Atlas, AtlasSet } from '@/lib/atlas/format';
import { sourcesOf } from '@/lib/atlas/sources';
import { namesMatch, normalizeNumber, simplify } from '@/lib/matching';

/**
 * Японская пара азиатской карты: по ней берутся товар TCGplayer и цена-ориентир. У корейских, тайваньских, индонезийских и
 * тайских карт коды сетов японские. У покемонов совпадает и номер, а тренеров корейские сеты перечисляют по своему
 * алфавиту: их пара — карта с тем же именем (inTwinSet). У карт для КНР сеты свои, у промо, колод и сборников остальных
 * изданий — тоже: их пара — печать с тем же рисунком (printOf).
 */

type Places = { numbers: Map<string, number[]>; names: Map<string, number[]> };
const places = new WeakMap<AtlasSet, Places>();

/** Имя без регистра и знаков, но «Charizard» и «Charizard ☆» — разные карты. */
function nameOf(atlas: Atlas, index: number): string {
  const name = atlas.englishOf(index) ?? atlas.nameOf(index);
  return simplify(name) + (name.match(/[◇☆]/g) ?? []).join('');
}

/** HP покемона; 0 — не покемон. У части предметов («Snorlax Doll») HP записан только в одной из баз. */
function hpOf({ data: { cards, dict } }: Atlas, index: number): number {
  const kind = cards.kind[index]!;
  return kind && dict.kinds[kind - 1]!.startsWith('Trainer') ? 0 : cards.hp[index]!;
}

/** Места карт сета по номеру и по английскому имени. */
function placesIn(atlas: Atlas, set: AtlasSet): Places {
  let known = places.get(set);
  if (!known) {
    const all = Array.from({ length: set.to - set.from }, (_, at) => set.from + at);
    known = { numbers: Map.groupBy(all, (at) => normalizeNumber(atlas.numbers[at]!)), names: Map.groupBy(all, (at) => nameOf(atlas, at)) };
    places.set(set, known);
  }
  return known;
}

const setsByCode = new WeakMap<Atlas, Map<string, AtlasSet[]>>();

function setsOf(ja: Atlas, code: string): AtlasSet[] {
  let codes = setsByCode.get(ja);
  if (!codes) {
    codes = new Map();
    for (const set of ja.sets) {
      const own = [set.id, set.limitless, set.code].filter((value) => value !== null).map((value) => value.toLowerCase());
      for (const key of new Set(own)) codes.set(key, [...(codes.get(key) ?? []), set]);
    }
    setsByCode.set(ja, codes);
  }
  return codes.get(code.toLowerCase()) ?? [];
}

const sameSpecies = (atlas: Atlas, index: number, ja: Atlas, other: number) => ja.dexOf(other).some((dex) => atlas.dexOf(index).includes(dex));

/** Один код бывает у разных товаров: «SCD» на Тайване — не японская «SCd». У одного товара под теми же номерами те же покемоны. */
function isSame(atlas: Atlas, set: AtlasSet, ja: Atlas, twin: AtlasSet): boolean {
  const { numbers } = placesIn(ja, twin);
  let balance = 0;
  for (let at = set.from; at < set.to; at++) {
    const hp = atlas.data.cards.hp[at]!;
    const there = hp ? numbers.get(normalizeNumber(atlas.numbers[at]!)) : undefined;
    if (there) balance += there.some((other) => ja.data.cards.hp[other] === hp && sameSpecies(atlas, at, ja, other)) ? 1 : -1;
  }
  return balance >= 0;
}

const twins = new WeakMap<Atlas, WeakMap<AtlasSet, readonly AtlasSet[]>>();

/** Японские сеты с тем же кодом и теми же картами. */
function twinsOf(atlas: Atlas, set: AtlasSet, ja: Atlas): readonly AtlasSet[] {
  const known = twins.get(ja) ?? new WeakMap<AtlasSet, readonly AtlasSet[]>();
  twins.set(ja, known);
  let found = known.get(set);
  if (!found) known.set(set, (found = atlas.lang === 'zh-cn' ? [] : setsOf(ja, set.id).filter((twin) => isSame(atlas, set, ja, twin))));
  return found;
}

/** Номер больше числа карт сета: редкая печать карты. */
const isSecret = (atlas: Atlas, index: number) => Number(atlas.numbers[index]) > Number(atlas.totalOf(index) ?? Infinity);
const isPromo = (atlas: Atlas, index: number) => /-P$/.test(atlas.totalOf(index) ?? '');

/** Примета карты; пустая не совпадает ни с чем. */
type Mark = (atlas: Atlas, index: number) => string;

/** Рисунок карты: имя, HP и художник. Пусто — художник неизвестен. */
const drawingOf: Mark = (atlas, index) => {
  const artist = atlas.data.cards.illustrator[index]!;
  return artist ? `${nameOf(atlas, index)}|${hpOf(atlas, index)}|${simplify(atlas.data.dict.illustrators[artist - 1]!)}` : '';
};

/** Текст карты: имя, HP и атаки, без знаков («Mud Slap» и «Mud-Slap»). Пусто — атаки покемона неизвестны. */
const textOf: Mark = (atlas, index) => {
  const { cards, dict } = atlas.data;
  const [hp, attacks] = [hpOf(atlas, index), cards.attacksEnglish[index]!];
  return hp && !attacks ? '' : `${nameOf(atlas, index)}|${hp}|${attacks && dict.attacks[attacks - 1]!.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')}`;
};

const marked = new WeakMap<Atlas, Map<Mark, Map<string, number[]>>>();

/** Все печати японского списка с той же приметой, что у карты. */
function printsOf(atlas: Atlas, index: number, ja: Atlas, mark: Mark): readonly number[] {
  const known = marked.get(ja) ?? new Map<Mark, Map<string, number[]>>();
  marked.set(ja, known);
  let prints = known.get(mark);
  if (!prints) known.set(mark, (prints = Map.groupBy(Array.from({ length: ja.size }, (_, at) => at), (at) => mark(ja, at))));
  const own = mark(atlas, index);
  return (own && prints.get(own)) || [];
}

/** Начала эпох: Sun & Moon, Sword & Shield, Scarlet & Violet, Mega. В КНР карты выходят с первой: печать старше — другой рисунок. */
const ERAS = ['2016-11', '2019-11', '2023-01', '2025-07'];
const eraOf = (date: string | null) => ERAS.filter((start) => (date ?? '') >= start).length;

/** Китайский сет повторяет японский, если в том есть хотя бы такая доля его карт: «30周年» — M6a, CSV9.5C — SV8a. */
const REPEATED = 0.7;
/** Издания, у которых сборные сеты составлены из нескольких японских. */
const isGathered = (lang: string) => /^(?:zh-tw|id|th)$/.test(lang);
type Origin = {
  /** Места японских сетов, которые повторяет этот; пусто — карты собраны отовсюду */
  sets: ReadonlySet<number>;
  /** Эпоха большинства карт */
  era: number;
  /** Когда вышел сет: своя дата, а без неё (старые корейские) — японского сета, с которым больше всего общих карт */
  date: string | null;
};
const origins = new WeakMap<AtlasSet, Origin>();

/**
 * Сборный сет Тайваня, Индонезии и Таиланда составлен из нескольких японских. Из каких, видно по секретным картам: обычные
 * перепечатаны много раз, а редкая печать есть только в своём сете. Сборники, откуда взяты блестящие, не в счёт: их обычные
 * карты — сами перепечатки.
 */
function sourcesBySecrets(atlas: Atlas, set: AtlasSet, ja: Atlas): AtlasSet[] {
  if (!isGathered(atlas.lang)) return [];
  const votes = new Map<number, number>();
  const collections = new Set<number>();
  for (let at = set.from; at < set.to; at++) {
    const { rarity } = atlas.card(at);
    if (!isSecret(atlas, at)) continue;
    const drawn = printsOf(atlas, at, ja, drawingOf);
    const prints = (drawn.length > 0 ? drawn : printsOf(atlas, at, ja, textOf)).filter((other) => isSecret(ja, other) && ja.card(other).rarity === rarity);
    for (const index of new Set(prints.map((other) => ja.setIndex[other]!))) {
      if (rarity?.startsWith('Shiny')) collections.add(index);
      else votes.set(index, (votes.get(index) ?? 0) + 1);
    }
  }
  return [...votes].filter(([index, count]) => count >= 3 && !collections.has(index)).map(([index]) => ja.sets[index]!);
}

function originOf(atlas: Atlas, set: AtlasSet, ja: Atlas): Origin {
  let found = origins.get(set);
  if (!found) {
    const [sets, eras] = [new Map<number, number>(), new Map<number, number>()];
    let cards = 0;
    for (let at = set.from; at < set.to; at++) {
      const prints = new Set(printsOf(atlas, at, ja, drawingOf).map((other) => ja.setIndex[other]!));
      if (prints.size > 0) cards++;
      for (const index of prints) sets.set(index, (sets.get(index) ?? 0) + 1);
      for (const era of new Set([...prints].map((index) => eraOf(ja.sets[index]!.date)))) eras.set(era, (eras.get(era) ?? 0) + 1);
    }
    const most = (counts: Map<number, number>) => [...counts].sort((a, b) => b[1] - a[1])[0] ?? [-1, 0];
    const [best, count] = most(sets);
    const twins = twinsOf(atlas, set, ja);
    const sources = twins.length > 0 ? twins : sourcesBySecrets(atlas, set, ja);
    const size = ({ from, to }: AtlasSet) => to - from;
    // Маленькая колода целиком состоит и из карт большого сборника, но повторяет не его
    const isRepeat = cards >= 5 && count / cards >= REPEATED && (!isGathered(atlas.lang) || size(ja.sets[best]!) <= size(set) * 2);
    const own = sources.length > 0 ? sources : isRepeat ? [ja.sets[best]!] : sourcesOf(ja, atlas.cardsOf(set));
    found = { sets: new Set(own.map(({ index }) => index)), era: most(eras)[0], date: set.date ?? ja.sets[best]?.date ?? null };
    origins.set(set, found);
  }
  return found;
}

/**
 * Японская печать карты без сета-близнеца: имя, HP и художник у неё те же. Печатей бывает несколько, и верную выбирают атаки,
 * сет-близнец, редкость и дата. Где художник в японском списке неизвестен (радужные и золотые карты) или у издания для КНР
 * рисунок свой, пара — карта с тем же текстом.
 */
function printOf(atlas: Atlas, index: number, ja: Atlas): number {
  const { set, number, hp, rarity, attacksEnglish, illustrator } = atlas.card(index);
  const [secret, promo] = [isSecret(atlas, index), isPromo(atlas, index)];
  const origin = originOf(atlas, set, ja);
  const drawn = printsOf(atlas, index, ja, drawingOf);
  const isSigned = (at: number) => ja.data.cards.illustrator[at] !== 0;
  const eraAt = (at: number) => eraOf(ja.sets[ja.setIndex[at]!]!.date);
  // Та же редкая печать, у которой в одной из баз записан не тот художник: сет, а с ним редкость или номер — те же
  const texts = printsOf(atlas, index, ja, textOf);
  const near = atlas.lang === 'zh-cn' ? [] : texts.filter((at) => isSecret(ja, at) && origin.sets.has(ja.setIndex[at]!));
  const isAlias = (at: number) => near.includes(at) && (rarity ? ja.card(at).rarity === rarity : near.length === 1 || normalizeNumber(ja.numbers[at]!) === normalizeNumber(number));
  // Обычная карта с другим рисунком стоит тех же денег, редкая — своих
  const same = texts.filter((at) => !drawn.includes(at) && (secret ? isAlias(at) || (!isSigned(at) && eraAt(at) === origin.era) : !isSigned(at) || !isSecret(ja, at)));
  // Обычных карт с этим рисунком нет, а промо есть: это и есть редкая печать
  const isRare = (at: number) => isSecret(ja, at) || (drawn.includes(at) && drawn.every((other) => isPromo(ja, other) || isSecret(ja, other)));
  const prints = [...drawn, ...same].map((at) => {
    const card = ja.card(at);
    const { date } = card.set;
    const { attacksEnglish: attacks } = card;
    const era = eraAt(at);
    const isNear = origin.sets.has(card.set.index);
    // Дата промо — дата первой карты серии
    const later = !promo && !isPromo(ja, at) && set.date && date && date.slice(0, set.date.length) > set.date.slice(0, date.length);
    // Что меньше, то лучше
    const place = [
      // Редкой карте обычная печать не пара
      secret && !isRare(at),
      era === 0 && eraOf(set.date) > 0,
      // Тот же покемон того же художника, но другая карта
      attacks.length > 0 && attacksEnglish.length > 0 && !attacks.some((name) => attacksEnglish.includes(name)),
      // У редкой карты чужой рисунок хуже, а печать другой редкости — ещё хуже
      !illustrator || drawn.includes(at) ? 0 : isSigned(at) || (secret && rarity && card.rarity && rarity !== card.rarity) ? 2 : secret ? 0 : 1,
      isPromo(ja, at) ? !promo : isSecret(ja, at) === secret ? 0 : 2,
      // Перепечатка новее самой карты
      later,
      era !== origin.era,
      // Знак редкости у печатей одной карты в разных изданиях один
      !secret || !rarity || rarity === card.rarity ? 0 : card.rarity ? 2 : 1,
      !isNear,
      isNear && normalizeNumber(card.number) !== normalizeNumber(number),
      String(attacks) !== String(attacksEnglish),
      !isSigned(at),
    ].map(Number);
    // Рисунок — первой печати: потом карту повторяют колоды и сборники. А Корея печатает и сами колоды, через недели после Японии
    const day = Date.parse(date ?? '9999');
    return { at, place, far: atlas.lang !== 'ko' || !origin.date ? day : Math.abs(day - Date.parse(origin.date)) };
  });
  const by = (a: (typeof prints)[number], b: (typeof prints)[number]) => a.place.map((value, step) => value - b.place[step]!).find(Boolean) ?? (a.far - b.far || a.at - b.at);
  const best = prints.sort(by)[0]?.at ?? -1;
  if (best < 0 || !secret) return best;
  // Редкой карте обычная печать не пара: цена у неё другая
  if (!isRare(best)) return -1;
  if (isPromo(ja, best) || (isSigned(best) && !drawn.includes(best))) return best;
  // Редких печатей карты в сете бывает несколько, и порядок у изданий общий: полная, радужная, золотая. Если знак редкости тот же,
  // порядок важен только среди карт с этим знаком
  const isAlike = (list: Atlas, at: number) => rarity === null || ja.card(best).rarity !== rarity || list.card(at).rarity === rarity;
  const mark = isSigned(best) ? drawingOf : textOf;
  const isDrawn = (at: number) => printsOf(atlas, at, ja, drawingOf).some((other) => isSecret(ja, other));
  const own = Array.from({ length: set.to - set.from }, (_, step) => set.from + step).filter(
    (at) => isSecret(atlas, at) && mark(atlas, at) === mark(atlas, index) && (isSigned(best) || !isDrawn(at)) && isAlike(atlas, at),
  );
  const there = prints.map(({ at }) => at).filter((at) => ja.setIndex[at] === ja.setIndex[best] && isSecret(ja, at) && (isSigned(best) ? drawn.includes(at) : !isSigned(at)) && isAlike(ja, at));
  return there.sort((a, b) => a - b)[Math.min(Math.max(own.indexOf(index), 0), there.length - 1)]!;
}

/** Место японской пары в списке ja; -1 — пары нет. */
export function twinOf(atlas: Atlas, index: number, ja: Atlas): number {
  const near = inTwinSet(atlas, index, ja);
  return near < 0 ? printOf(atlas, index, ja) : near;
}

/** Пара из сета с тем же кодом: по номеру, а у тренеров — по имени. */
function inTwinSet(atlas: Atlas, index: number, ja: Atlas): number {
  const set = atlas.sets[atlas.setIndex[index]!]!;
  const sets = twinsOf(atlas, set, ja).map((twin) => placesIn(ja, twin));
  if (sets.length === 0) return -1;
  const hp = hpOf(atlas, index);
  const number = normalizeNumber(atlas.numbers[index]!);
  const name = nameOf(atlas, index);
  const fits = (at: number) => !hp || !hpOf(ja, at) || hpOf(ja, at) === hp;
  const here = !number ? [] : sets.flatMap(({ numbers }) => numbers.get(number) ?? []).filter(fits);
  const named = sets.flatMap(({ names }) => names.get(name) ?? []).filter(fits);
  const exact = here.find((at) => named.includes(at));
  if (exact !== undefined) return exact;

  const same = here.find((at) => sameSpecies(atlas, index, ja, at) || namesMatch(atlas.englishOf(index) ?? atlas.nameOf(index), ja.englishOf(at) ?? ja.nameOf(at)) >= 0.9);
  // Покемон с другим видом под своим номером — карта другого товара. Имя под соседним номером — его, только если местами
  // поменялись два покемона одного вида («Team Magma’s Baltoy» и «Team Aqua’s Baltoy»)
  if (hp && same === undefined) return -1;
  // Печатей одного имени бывает несколько, и порядок у изданий общий: обычная, потом редкие
  const secret = isSecret(atlas, index);
  const rank = placesIn(atlas, set).names.get(name)!.filter((at) => isSecret(atlas, at) === secret && hpOf(atlas, at) === hp).indexOf(index);
  const prints = named.filter((at) => isSecret(ja, at) === secret);
  return prints[rank] ?? prints.at(-1) ?? same ?? (hp ? undefined : named[0]) ?? -1;
}
