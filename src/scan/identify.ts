import { listedByStats, listedCandidate, listedCandidates } from '@/lib/atlas/candidates';
import type { Atlas } from '@/lib/atlas/format';
import { openAtlas } from '@/lib/atlas/load';
import { findCards, heardWords, searchLists, type CardHit } from '@/lib/atlas/query';
import { findOnSite, isUnread } from '@/lib/atlas/site';
import { LOOK_FLOOR, LOOK_LEAD, LOOK_LIKELY, likenessOf, lookOdds, lookVerdict, rankByLook, type Look } from '@/lib/card-look';
import { findByStats, findCandidates, searchCatalog } from '@/lib/catalog';
import { CATALOG_LANGUAGES, catalogFor, type CardLanguage } from '@/lib/languages';
import { limiter } from '@/lib/limiter';
import { MAX_OPTIONS, byScore, decide, otherCard, sameNumber, statsAgree, worthChoosing, type Candidate, type Decision, type DetectedCard, type EnergyType } from '@/lib/matching';
import { isCyrillic } from '@/lib/sounds';
import type { ScanItem } from '@/scan/useScan';

/**
 * Какая карта на фото: поиск по прочитанному, потом сравнение вариантов с самим фото. Без React: один код у
 * сканера, тестов и стенда проверки на настоящих фото (.output/stand-real).
 *
 * Карта ищется в списке всех карт её языка (src/lib/atlas): без сети, и оценка варианта — вероятность (chance).
 * Сеть нужна, только если список не открылся или ни одна его карта не похожа на фото: карта свежее списка.
 * Новые тайваньские, индонезийские и тайские карты раньше всех знает официальный сайт (src/lib/atlas/site.ts).
 */

/** Что нашлось по прочитанному. */
export type Found = {
  decision: Decision;
  /** Все кандидаты, вероятные первыми: в вариантах на выбор — только начало */
  candidates: Candidate[];
  /** Ответил список всех карт, а не сеть */
  listed: boolean;
  /** База не ответила: карта не найдена, но искать можно снова */
  failed: boolean;
};

const NOTHING: Decision = { status: 'not-found' };

/** Поисков в сети сразу: у каждого — десяток запросов подряд. */
const inTurn = limiter(3);

/**
 * Кандидаты из сети. Если два прохода назвали карту по-разному (`alt`), ищутся оба
 * чтения, и ни один кандидат не узнаётся сам по оценке (weak): какое чтение верное, решают HP
 * и сходство с фото. HP и тип каждого кандидата сверены с тем чтением, по которому он найден.
 */
function onlineCandidates(card: DetectedCard): Promise<Candidate[]> {
  return inTurn(async () => {
    const main = await findCandidates(card);
    if (!card.alt) return main;
    const other = await findCandidates({ ...card.alt, box: card.box }).catch(() => []);
    const byId = new Map<string, Candidate>();
    for (const candidate of [...main, ...other]) {
      const known = byId.get(candidate.cardId);
      if (!known || byScore(candidate, known) < 0) byId.set(candidate.cardId, { ...candidate, weak: true });
    }
    return [...byId.values()].sort(byScore);
  });
}

/** Кандидаты для прочитанной карты: из списка всех карт, а без него — из сети. */
export async function candidatesOf(card: DetectedCard): Promise<Candidate[]> {
  return (await listedCandidates(card)) ?? onlineCandidates(card);
}

/** Поиск по прочитанному. */
export async function search(card: DetectedCard): Promise<Found> {
  const listed = await listedCandidates(card);
  if (listed) return { decision: decide(listed), candidates: listed, listed: true, failed: false };
  try {
    const candidates = await onlineCandidates(card);
    return { decision: decide(candidates, card.confidence), candidates, listed: false, failed: false };
  } catch {
    return { decision: NOTHING, candidates: [], listed: false, failed: true };
  }
}

/**
 * Поиск, в который человек вписал имя, номер или сет сам: карты языка с фото, потом всех остальных языков
 * (модель могла ошибиться и в языке), потом похожие (опечатка в имени или номере) и сеть (сет новее списка). Отдаёт
 * всё, что нашлось: печатей Пикачу на одном языке больше пятисот, и нужной может быть любая.
 */
export async function searchByWords(query: string, language: CardLanguage): Promise<{ found: Candidate[]; similar: boolean }> {
  const { tcgdex: own, exact } = catalogFor(language);
  const first = own && (await openAtlas(own));
  const everyList = async () => (await Promise.all(CATALOG_LANGUAGES.map(openAtlas))).filter((atlas) => atlas !== null);
  const found = (hits: readonly CardHit[]) => hits.map(({ atlas, index }) => listedCandidate(atlas, index, atlas === first && !exact));

  const mine = first ? findCards(first, query, isCyrillic(query) ? heardWords(await everyList(), query) : undefined) : [];
  if (mine.length > 0) return { found: found(mine), similar: false };
  const { cards, similar } = searchLists(await everyList(), query);
  if (cards.length === 0) return { found: await searchCatalog(query, language), similar: false };
  // Похожие — со всех языков: совпавший номер важнее языка, а при равенстве выше свой
  const isMine = ({ atlas }: CardHit) => Number(atlas === first);
  return { found: found(cards.sort((a, b) => b.score - a.score || isMine(b) - isMine(a))), similar };
}

/**
 * Имя, похоже, прочитано неверно: на карте прочитаны HP и тип, а у каждой печати этого имени HP
 * известен и расходится (ゾロア HP 70 прочитана как «ソルロック», у печатей Solrock HP 110). Или печатей
 * с таким именем нет вовсе. Печать с неизвестным HP (у карточки нет поля) — не расхождение.
 * Тогда сканер ищет карту по HP, типу и художнику (findByStats).
 */
export function nameMisread(detected: Pick<DetectedCard, 'hp' | 'type'>, options: readonly Candidate[]): boolean {
  if (!detected.hp || !detected.type) return false;
  const named = options.filter((option) => !option.byStats);
  return named.length === 0 || named.every((option) => Boolean(option.hp) && statsAgree(detected, option) === false);
}

const TYPE_LABELS: Record<EnergyType, string> = {
  Grass: 'трава',
  Fire: 'огонь',
  Water: 'вода',
  Lightning: 'молния',
  Psychic: 'психика',
  Fighting: 'боевой',
  Darkness: 'тьма',
  Metal: 'металл',
  Fairy: 'фея',
  Dragon: 'дракон',
  Colorless: 'бесцветный',
};

/**
 * Пояснение к выбору, если ни одна печать прочитанного имени не сошлась по HP и типу:
 * «На карте HP 70, а у печатей «ソルロック» — 110: имя, похоже, прочитано неверно». Если по HP
 * и типу нашлись похожие на фото карты, сказано, что они ниже; если нет — что такой печати в
 * базе, может быть, нет (フライゴン HP 100 эпохи ex). null — пояснять нечего.
 */
export function misreadNote(
  detected: Pick<DetectedCard, 'name' | 'hp' | 'type'>,
  options: readonly Candidate[],
): string | null {
  const named = options.filter((option) => !option.byStats && option.hp);
  if (!detected.hp || named.length === 0 || !nameMisread(detected, options)) return null;
  const hps = [...new Set(named.map((option) => option.hp!))].sort((a, b) => b - a);
  const theirs = hps.length > 3 ? `${hps.slice(0, 3).join(', ')} и другие` : hps.join(', ');
  const sameHp = hps.includes(detected.hp);
  const kind = detected.type ? ` и типом «${TYPE_LABELS[detected.type]}»` : '';
  const ours = detected.type ? `HP ${detected.hp}, тип «${TYPE_LABELS[detected.type]}»` : `HP ${detected.hp}`;
  // Печать с тем же HP разошлась по типу: так и сказать, иначе HP выглядел бы совпавшим
  const head = `На карте ${ours}, а у печатей «${detected.name}» — HP ${theirs}${sameHp ? ' и другой тип' : ''}`;
  return options.some((option) => option.byStats)
    ? `${head}: имя, похоже, прочитано неверно. Ниже — карты с HP ${detected.hp}${kind}, похожие на фото.`
    : `${head}: такой печати в базе может не быть, или имя прочитано неверно. Найди карту поиском или добавь как напечатана.`;
}

/** Почти одинаковое сходство с фото: одна картинка у двух печатей (обычная и голо промо 032 и 033/ADV-P). */
const LOOK_TIE = 0.05;

/**
 * Если два соседних варианта похожи на фото почти одинаково (разница меньше LOOK_TIE), выше тот, чья
 * оценка заметно больше (на 0.1 и больше: обычно совпал прочитанный номер). フライゴン HP 120 «033»:
 * 032/ADV-P (без голо) — 0.807, 033/ADV-P (голо) — 0.769, у 033 номер совпал — он первый.
 */
export function breakLookTies(options: readonly Candidate[], likeness: Record<string, number>): Candidate[] {
  const result = [...options];
  for (let index = 0; index + 1 < result.length; index++) {
    const [a, b] = [result[index]!, result[index + 1]!];
    const [la, lb] = [likeness[a.cardId], likeness[b.cardId]];
    if (la === undefined || lb === undefined || la - lb >= LOOK_TIE || b.score - a.score < 0.1) continue;
    result[index] = b;
    result[index + 1] = a;
  }
  return result;
}

/** Сколько карт поиска по HP и типу оставить в вариантах: только похожие на фото, лучшие. */
const STATS_KEEP = 6;

/**
 * Какие находки поиска по HP и типу оставить. Самая похожая на фото — если она от LOOK_FLOOR (0.35)
 * и заметно лучше следующей находки (на LOOK_LEAD, 0.12): ゾロア SV6a-072 — 0.448 против 0.228.
 * Остальные — только от LOOK_LIKELY (0.45). Две случайные карты по 0.38 без отрыва (у フライゴン HP 100)
 * не проходят. Не больше шести, по сходству.
 */
export function keptExtras(extras: readonly Candidate[], likeness: Record<string, number>): Candidate[] {
  const ranked = extras
    .filter((extra) => likeness[extra.cardId] !== undefined)
    .sort((a, b) => likeness[b.cardId]! - likeness[a.cardId]!);
  const [best, second] = ranked;
  const leader = best && likeness[best.cardId]! >= LOOK_FLOOR && likeness[best.cardId]! - (second ? likeness[second.cardId]! : 0) >= LOOK_LEAD;
  return ranked.filter((extra, index) => (index === 0 && leader) || likeness[extra.cardId]! >= LOOK_LIKELY).slice(0, STATS_KEEP);
}

/**
 * Варианты по сходству с фото. Карты поиска по HP и типу (`extras`) добавляются, только если
 * заметно похожи на фото (keptExtras). Карты из списка стоят по вероятности (chances). У найденных в сети порядок —
 * по группам, внутри группы по сходству: печати имени, не разошедшиеся по HP и типу; потом находки поиска по HP
 * и типу; в конце печати с другим HP. Печать имени с тем же HP никогда не уступает место
 * находке по HP (поиск по HP и включается, только если таких печатей нет).
 */
export function orderOptions(options: readonly Candidate[], extras: readonly Candidate[], likeness: Record<string, number>): Candidate[] {
  const have = new Set(options.map((option) => option.cardId));
  const found = extras.filter((extra) => !have.has(extra.cardId));
  const kept = keptExtras(found, likeness);
  if ([...options, ...found].some((option) => option.chance)) {
    return chances([...options, ...found], likeness)
      .filter((option) => have.has(option.cardId) || kept.some((extra) => extra.cardId === option.cardId))
      .slice(0, MAX_OPTIONS);
  }
  const ranked = breakLookTies(rankByLook([...options, ...kept], likeness), likeness);
  const group = (option: Candidate) => (otherCard(option) ? 2 : option.byStats ? 1 : 0);
  return [0, 1, 2].flatMap((wanted) => ranked.filter((option) => group(option) === wanted));
}

/** Как часто у двух печатей одной карты одна и та же картинка. */
const SAME_ART = 0.3;

/**
 * Вероятности с учётом фото: у варианта, похожего на фото, она растёт, у непохожего падает (lookOdds), и всё
 * снова делится между вариантами и «среди них этой карты нет». У варианта, чья обложка не сравнена, картинка
 * может быть та же, что у самого похожего: его доля растёт вслед. Печати с одной картинкой похожи одинаково,
 * и между ними по-прежнему решает прочитанное.
 */
export function chances(options: readonly Candidate[], likeness: Record<string, number>): Candidate[] {
  const unseen = Math.max(1, SAME_ART * lookOdds(Math.max(-1, ...options.map((option) => likeness[option.cardId] ?? -1))));
  const weights = options.map((option) => option.score * (likeness[option.cardId] === undefined ? unseen : lookOdds(likeness[option.cardId]!)));
  const other = Math.max(0, 1 - options.reduce((sum, option) => sum + option.score, 0));
  const total = weights.reduce((sum, weight) => sum + weight, other);
  return options.map((option, index) => ({ ...option, score: total > 0 ? weights[index]! / total : 0 })).sort(byScore);
}

/** Вероятность, с которой карта выбирается сама. */
const CHANCE_SURE = 0.9;
/** Сходство, с которого печать, похожая намного больше других, выбирается сама, даже если прочитано другое. */
const LOOK_ALONE = 0.6;
/** Доля несравненных карт, при которой их можно не смотреть. */
const OPEN_SHARE = 0.1;
/** Печати с такой разницей в сходстве — с одной картинкой; вероятность, с которой вторую ещё нельзя отбросить. */
const LOOK_TWIN = 0.1;
const TWIN_CHANCE = 0.01;

/**
 * Карта, которую можно взять без вопроса: вероятная и подтверждённая номером или картинкой. Если такая же картинка
 * у печати с другим номером, решает один номер, а без числа карт ему верить нельзя: 033/ADV-P модель в каждом
 * пятом прогоне читала как «032/086», и 032/ADV-P — та же карта без голо.
 */
function sureOf(options: readonly Candidate[], likeness: Record<string, number>): Candidate | null {
  const [first] = options;
  if (!first || first.approximate || otherCard(first)) return null;
  const look = likeness[first.cardId] ?? 0;
  const twin = options.some(
    ({ cardId, localId, score }) => score >= TWIN_CHANCE && !sameNumber(localId, first.localId) && look - (likeness[cardId] ?? -1) < LOOK_TWIN,
  );
  if (first.score >= CHANCE_SURE && (!first.weak || (look >= LOOK_LIKELY && !twin))) return first;
  const { best, sure } = lookVerdict(likeness);
  const unseen = options.reduce((sum, { cardId, score }) => (likeness[cardId] === undefined ? sum + score : sum), 0);
  return sure && best === first.cardId && look >= LOOK_ALONE && unseen < OPEN_SHARE ? first : null;
}

/**
 * Что сделать с вариантами после сравнения с фото: новый порядок, самый похожий и карта, которую можно выбрать
 * саму. Похожую карту (язык не узнан) — никогда: она не та же карта. Печать с другим HP не бывает
 * «самой похожей»: это другая карта. Ненайденная карта, у которой нашлись похожие по HP и типу, переходит
 * к выбору. options — найденное поиском, а не уже пересчитанное: сходство учитывается один раз.
 */
export function applyLikeness(
  item: Pick<ScanItem, 'status' | 'options' | 'manual'>,
  likeness: Record<string, number>,
  extras: readonly Candidate[] = [],
): Pick<ScanItem, 'options' | 'likeness' | 'bestLook' | 'looking' | 'status'> & {
  auto: Candidate | null;
} {
  const options = orderOptions(item.options, extras, likeness);
  const chance = options.some((option) => option.chance);
  // Отрыв считается от всех вариантов, и с другим HP тоже: иначе печать, похожая на 0.56, «выигрывала»
  // у пустоты, когда вторая по сходству (0.49) разошлась по HP, и выбиралась сама (ナックラー δ на
  // странице Trapinch — печать, которой в базе нет). Самой похожей печать с другим HP не бывает.
  const verdict = lookVerdict(likeness);
  const alike = options.find((option) => option.cardId === verdict.best && !otherCard(option)) ?? null;
  const best = chance && alike !== options[0] ? null : alike;
  const status = item.status === 'not-found' && worthChoosing(options) ? 'choose' : item.status;
  const auto = chance ? sureOf(options, likeness) : verdict.sure && best && !best.approximate && status === 'choose' ? best : null;
  return {
    options,
    likeness,
    bestLook: best?.cardId ?? null,
    looking: false,
    status,
    auto: item.manual || status === 'skipped' ? null : auto,
  };
}

/** Сравнение с фото: из чего выбирать, находки по HP и типу и сходство обложек. */
export type Compared = {
  options: Candidate[];
  extras: Candidate[];
  likeness: Record<string, number>;
  /** Сеть не ответила, а в списке ничего похожего нет */
  failed: boolean;
};

/** Сколько обложек сравнивать сначала (не меньше и не больше) и сколько потом за раз. */
const FIRST_WAVE = [8, 24] as const;
const WAVE = 16;
/** Вариантам не меньше этой доли от вероятности лучшего место в первой волне. */
const LIKELY_SHARE = 0.05;
/** Сколько обложек искать по всей сети: у этих карт её нет ни в одной базе с готовым адресом. */
const ART_SEARCHES = 8;

/**
 * Сравнить варианты с картой на фото; null — сравнивать нечего. onStep получает промежуточный ответ перед каждым
 * поиском в сети: он долгий, а выбрать карту уже можно.
 */
export async function comparePhoto(
  look: Look[] | null,
  detected: DetectedCard,
  found: Found,
  onStep?: (compared: Compared) => void,
): Promise<Compared | null> {
  if (found.listed) return compareListed(look, detected, found, onStep);
  // Ответила сеть: сравниваются варианты на выбор, а если имя, похоже, прочитано неверно, — и карты с тем же HP
  const options = found.decision.status === 'choose' ? found.decision.options : [];
  if (!look || found.decision.status === 'ready' || (options.length < 2 && !nameMisread(detected, options))) return null;
  const extras = nameMisread(detected, options) ? await findByStats(detected).catch(() => []) : [];
  const have = new Set(options.map((option) => option.cardId));
  const pool = [...options, ...extras.filter((extra) => !have.has(extra.cardId))];
  const likeness = pool.length > 0 ? await likenessOf(look, pool).catch(() => ({})) : {};
  return { options, extras, likeness, failed: false };
}

/** Поискать прочитанную карту на официальном сайте издания: сколько карт добавилось в список. */
async function onSite(detected: DetectedCard): Promise<number> {
  const lang = catalogFor(detected.language).tcgdex;
  for (const { name, englishName, hp, setCode } of lang ? [detected, ...(detected.alt ? [detected.alt] : [])] : []) {
    const added = await findOnSite(lang!, { name, english: englishName, hp, codes: setCode ? [setCode] : [] }).catch(() => 0);
    if (added > 0) return added;
  }
  return 0;
}

async function compareListed(
  look: Look[] | null,
  detected: DetectedCard,
  found: Found,
  onStep?: (compared: Compared) => void,
): Promise<Compared | null> {
  const result: Compared = { options: found.candidates, extras: [], likeness: {}, failed: false };
  let { decision } = found;
  const compare = async (cards: readonly Candidate[], findArt?: null) => {
    if (look && cards.length > 0) Object.assign(result.likeness, await likenessOf(look, cards, findArt));
  };
  const alike = () => Object.values(result.likeness).some((value) => value >= LOOK_LIKELY);
  /** Дальше смотреть незачем: карта нашлась — или среди несравненных её почти наверняка нет. */
  const clear = () => {
    const weighed = chances([...result.options, ...result.extras], result.likeness);
    const [first] = weighed;
    if (first && first.score >= CHANCE_SURE && (result.likeness[first.cardId] ?? 0) >= LOOK_FLOOR) return true;
    const seen = weighed.reduce((sum, { cardId, score }) => (result.likeness[cardId] === undefined ? sum : sum + score), 0);
    return alike() && 1 - seen < OPEN_SHARE;
  };
  const inWaves = async (cards: readonly Candidate[], first: number) => {
    const rest = [...cards];
    for (let size = first; rest.length > 0 && !clear(); size = WAVE) await compare(rest.splice(0, size), null);
  };
  const step = () => onStep?.({ ...result, likeness: { ...result.likeness } });
  /** Найденное на сайте встаёт в список, и варианты считаются заново. Ответ — те, которых раньше не было. */
  const askSite = async (): Promise<Candidate[]> => {
    if ((await onSite(detected)) === 0) return [];
    const known = new Set(result.options.map(({ cardId }) => cardId));
    result.options = (await listedCandidates({ ...detected })) ?? result.options;
    decision = decide(result.options);
    return result.options.filter(({ cardId }) => !known.has(cardId));
  };

  // На карте код сета, карт которого в списке ещё нет: среди остальных искать её незачем
  const unread = decision.status !== 'ready' && isUnread(catalogFor(detected.language).tcgdex, detected.setCode);
  if (unread) {
    step();
    await askSite();
  }
  if (decision.status === 'ready') {
    // Карта узнана по надписям: хватает её же обложки. Не похожа — на фото может быть другая печать
    const { pick } = decision;
    await compare([pick]);
    if ((result.likeness[pick.cardId] ?? 1) >= LOOK_FLOOR) return result;
  }
  if (look) {
    const candidates = result.options;
    const best = candidates[0]?.score ?? 0;
    const likely = candidates.filter((candidate) => !otherCard(candidate) && candidate.score >= best * LIKELY_SHARE).length;
    await inWaves(candidates, Math.min(Math.max(likely, FIRST_WAVE[0]), FIRST_WAVE[1]));
    const bare = candidates.filter((candidate) => result.likeness[candidate.cardId] === undefined && !otherCard(candidate)).slice(0, ART_SEARCHES);
    if (bare.length > 0 && !clear()) {
      step();
      await compare(bare);
    }
    if (!clear() && decision.status !== 'ready') {
      // Ни одна печать этого имени не похожа: имя могло быть прочитано неверно, а HP, тип и атаки — верно
      result.extras = (await listedByStats(detected)) ?? [];
      await inWaves(result.extras, WAVE);
    }
  }
  const done = () => decision.status === 'ready' || clear() || alike() || result.options.some((candidate) => !candidate.weak && !look);
  if (done()) return result;
  // Карты нет в списке или ничего похожего: она может быть свежее списка
  step();
  const added = unread ? [] : await askSite();
  if (added.length > 0) {
    await inWaves(added, WAVE);
    if (done()) return result;
    step();
  }
  try {
    const fresh = await fromNet(detected, result.options);
    result.options = [...result.options, ...fresh].sort(byScore);
    await compare(fresh);
  } catch {
    result.failed = result.options.length === 0;
  }
  return result;
}

/** Карты из сети, которых нет в списке; оценка — вероятность: сеть нашла карту саму, по номеру или только по имени. */
async function fromNet(detected: DetectedCard, listed: readonly Candidate[]): Promise<Candidate[]> {
  const online = await onlineCandidates(detected);
  const decision = decide(online, detected.confidence);
  const codes = (candidate: Candidate) => [candidate.setId, candidate.setCode].filter(Boolean).map((code) => code!.toUpperCase());
  const known = (candidate: Candidate) =>
    listed.some(
      (other) =>
        other.cardId === candidate.cardId ||
        (sameNumber(other.localId, candidate.localId) && codes(other).some((code) => codes(candidate).includes(code))),
    );
  return online
    .filter((candidate) => !known(candidate))
    .map((candidate) => ({
      ...candidate,
      chance: true,
      score: decision.status === 'ready' && decision.pick.cardId === candidate.cardId ? 0.9 : candidate.score * (candidate.weak ? 0.02 : 0.3),
    }));
}
