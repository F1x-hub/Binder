import { listedEnglish } from '@/lib/atlas/listed';
import { cardDetails } from '@/lib/card-details';
import { catalog } from '@/lib/catalog';
import { cnCatalog } from '@/lib/cn-catalog';
import type { PrintedCard } from '@/lib/collection';
import { baseDocId, catalogFor, catalogIdOf, isCardLanguage, type CardLanguage, type TcgdexLanguage } from '@/lib/languages';
import { findJapaneseCard, japaneseCardText, limitlessImage, type LimitlessRef } from '@/lib/limitless';
import { nameVerdict } from '@/lib/matching';
import { CatalogError, cardImage, type CardDetail } from '@/lib/tcgdex';
import type { BattleCard } from '../contract';
import { emptyCard, fromCatalogCard, fromLimitless, type Raw } from './build';
import { categoryOf, numberOf, parseDamage } from './parse';

/**
 * Боевая карта по карте альбома. Данные берутся из тех же загрузчиков и кэшей, что у альбома
 * и колод, новых запросов к базам нет:
 * - английские и международные издания — карточка TCGdex (общий загрузчик card-details,
 *   IndexedDB на 30 дней);
 * - японские карты TCGdex — карточка японского каталога (стоимость, урон, здоровье, слабость)
 *   и английский перевод Limitless (?translate, имена и тексты, IndexedDB на 30 дней);
 * - японские карты вне TCGdex («как есть», x-ja-…) — JSON Limitless, только после сверки имени
 *   с напечатанным: под неверно прочитанным кодом сета лежит чужая карта;
 * - корейские — японская пара под тем же кодом сета и номером (корейские сеты повторяют японские),
 *   скан и корейское имя — из корейского каталога;
 * - тайваньские, индонезийские и тайские — карточка своего каталога TCGdex; английский перевод
 *   Limitless берётся, только если у японской пары под тем же кодом и номером то же здоровье,
 *   столько же атак и тот же урон (коды сетов у этих изданий японские, но это проверяется);
 * - китайские для КНР — выгрузка официальной базы (src/lib/cn-catalog.ts): атаки и тексты есть,
 *   но только по-китайски; английское имя карты — из списка карт, а если его там нет — из PikaQian;
 * - язык other (похожая карта), карты «как есть» на других языках и без данных — source 'none':
 *   имя и, если есть, картинка, без атак.
 * Если база не ответила (нет связи), промис отклоняется с CatalogError('unavailable'):
 * это не «нет данных», карту стоит запросить ещё раз.
 */

export type BattleCardOptions = {
  /** Что напечатано, у карты вне базы (документ альбома с printed): без него карта вне базы — 'none' */
  printed?: PrintedCard | null;
  /** Язык карты, если его не видно по docId */
  lang?: CardLanguage;
};

/** Язык и ID в каталоге по ID документа альбома: «SV2a-094_ja», «x-ja-MBG-3», «sv03-125». */
export function parseDocId(fullId: string): { lang: CardLanguage; custom: boolean; cardId: string } {
  // Хвост версии («__first») к карте каталога не относится: и 1-е издание, и Unlimited — одна боевая карта
  const docId = baseDocId(fullId);
  const custom = docId.match(/^x-(zh-cn|zh-tw|[a-z]{2}|other)-(.+)$/);
  if (custom && isCardLanguage(custom[1])) return { lang: custom[1], custom: true, cardId: custom[2]! };
  const suffix = docId.match(/_(zh-cn|zh-tw|[a-z]{2}|other)$/);
  if (suffix && isCardLanguage(suffix[1])) return { lang: suffix[1], custom: false, cardId: catalogIdOf(docId, suffix[1]) };
  return { lang: 'en', custom: false, cardId: docId };
}

const isMissing = (error: unknown) => error instanceof CatalogError && error.reason === 'not-found';

/** Карточка каталога через общий загрузчик альбома и колод: одна карта — один запрос на вкладку. */
async function catalogCard(cardId: string, lang: TcgdexLanguage): Promise<CardDetail | null> {
  const key = `t:${lang}:${cardId}`;
  const known = cardDetails.get(key);
  if (known?.kind === 'tcgdex') return known.raw;
  let failure: unknown = null;
  await cardDetails.load([
    {
      key,
      load: async () => {
        try {
          return { kind: 'tcgdex', raw: await catalog.card(cardId, lang) };
        } catch (error) {
          failure = error;
          throw error;
        }
      },
    },
  ]);
  const loaded = cardDetails.get(key);
  if (loaded?.kind === 'tcgdex') return loaded.raw;
  if (failure && !isMissing(failure)) throw failure;
  return null;
}

/**
 * Перевод Limitless японской карты; null — такой карты у Limitless нет. Нет связи — ошибка,
 * а не карта без перевода: иначе японские тексты запомнились бы до перезагрузки вкладки.
 */
function limitlessText(set: string, number: string) {
  return japaneseCardText(set, number);
}

function tcgdexImage(image: unknown): BattleCard['image'] | undefined {
  if (typeof image !== 'string' || !image) return undefined;
  const high = cardImage(image, 'high');
  const low = cardImage(image, 'low');
  return high && low ? { high, low } : undefined;
}

function limitlessImages(ref: LimitlessRef): BattleCard['image'] | undefined {
  const high = limitlessImage(ref, 'LG');
  const low = limitlessImage(ref, 'SM');
  return high && low ? { high, low } : undefined;
}

const setIdOf = (card: CardDetail) => card.set?.id ?? '';

/**
 * Та же ли карта у перевода Limitless: здоровье (если оба знают), число атак и урон каждой.
 * Нужна для изданий, которые сверяются с японскими по коду сета и номеру.
 */
export function sameShape(card: Raw, translation: Raw): boolean {
  const kind = categoryOf(card.category);
  const otherKind = categoryOf(translation.card_type);
  if (kind && otherKind && kind !== otherKind) return false;
  const hp = numberOf(card.hp);
  const otherHp = numberOf(translation.hp);
  if (hp !== null && otherHp !== null && hp !== otherHp) return false;
  // Атак нет в данных вовсе (у части корейских выгрузок): сверяется только здоровье
  if (!Array.isArray(card.attacks)) return true;
  const attacks = Array.isArray(card.attacks) ? (card.attacks as Raw[]).filter((attack) => attack?.name) : [];
  const other = [1, 2, 3, 4].filter((index) => translation[`a${index}_name`]);
  if (attacks.length !== other.length) return false;
  return attacks.every((attack, index) => {
    const mine = parseDamage(attack.damage);
    const theirs = parseDamage(translation[`a${other[index]}_dmg`]);
    return mine.damage === theirs.damage;
  });
}

/** Японская карта TCGdex (или пара тайваньской, корейской карты): каталог плюс перевод. */
async function withTranslation(card: CardDetail, docId: string, options: { check: boolean; textLang: string; printedName?: string; image?: BattleCard['image'] }) {
  const set = setIdOf(card);
  const text = set && card.localId ? await limitlessText(set, card.localId) : null;
  const raw = card as unknown as Raw;
  const english = text?.english && (!options.check || sameShape(raw, text.english)) ? text.english : null;
  const image = options.image ?? tcgdexImage(card.image) ?? (set && card.localId ? limitlessImages({ region: 'jp', set, number: card.localId }) : undefined);
  const textLang = options.textLang;
  return fromCatalogCard(
    raw,
    { docId, source: 'tcgdex', textLang, ...(options.printedName ? { printedName: options.printedName } : {}), ...(image ? { image } : {}) },
    english,
  );
}

/** Японская карта вне TCGdex: JSON Limitless, если имя под этим кодом и номером совпало с напечатанным. */
async function customJapanese(docId: string, printed: PrintedCard): Promise<BattleCard> {
  const name = printed.englishName || printed.name;
  if (!printed.setCode) return emptyCard({ docId, source: 'none', name, printedName: printed.name });
  const found = await findJapaneseCard(printed.setCode, printed.number);
  const verdict = found
    ? nameVerdict({ name: printed.name, englishName: printed.englishName, language: 'ja' }, { name: found.name, lang: 'ja', englishName: found.englishName })
    : null;
  if (!found || verdict === null || verdict < 0.8) return emptyCard({ docId, source: 'none', name, printedName: printed.name });
  const ref: LimitlessRef = { region: 'jp', set: found.set, number: found.number };
  const image = limitlessImages(ref);
  const text = await japaneseCardText(found.set, found.number);
  if (!text) return emptyCard({ docId, source: 'none', name, printedName: printed.name, ...(image ? { image } : {}) });
  return fromLimitless(text.original, text.english, { docId, source: 'limitless', englishName: found.englishName, ...(image ? { image } : {}) });
}

/** Корейская карта: японская пара (TCGdex и перевод, иначе JSON Limitless), скан и имя — корейские. */
async function korean(docId: string, cardId: string): Promise<BattleCard> {
  const ko = await catalogCard(cardId, 'ko');
  const koName = ko?.name || undefined;
  const koImage = ko ? tcgdexImage(ko.image) : undefined;
  const ja = await catalogCard(cardId, 'ja');
  if (ja && (!ko || sameShape(ko as unknown as Raw, toLimitlessShape(ja)))) {
    return withTranslation(ja, docId, { check: true, textLang: 'ja', ...(koName ? { printedName: koName } : {}), ...(koImage ? { image: koImage } : {}) });
  }
  const at = cardId.lastIndexOf('-');
  const set = at > 0 ? cardId.slice(0, at) : '';
  const number = at > 0 ? cardId.slice(at + 1) : '';
  const text = set && number ? await limitlessText(set, number) : null;
  if (text && (!ko || sameShape(ko as unknown as Raw, text.original))) {
    const image = koImage ?? limitlessImages({ region: 'jp', set, number });
    return fromLimitless(text.original, text.english, { docId, source: 'limitless', ...(koName ? { printedName: koName } : {}), ...(image ? { image } : {}) });
  }
  return emptyCard({ docId, source: 'none', name: koName ?? docId, ...(koImage ? { image: koImage } : {}), category: categoryFrom(ko) });
}

/** Карточка каталога в виде ответа Limitless (hp, a1_dmg…) — для сверки двух каталогов sameShape. */
function toLimitlessShape(card: CardDetail): Raw {
  const raw = card as unknown as Raw;
  const shape: Raw = { hp: raw.hp };
  const attacks = Array.isArray(raw.attacks) ? (raw.attacks as Raw[]).filter((attack) => attack?.name) : [];
  attacks.slice(0, 4).forEach((attack, index) => {
    shape[`a${index + 1}_name`] = attack.name;
    shape[`a${index + 1}_dmg`] = attack.damage;
  });
  return shape;
}

const categoryFrom = (card: CardDetail | null) => categoryOf((card as unknown as Raw | null)?.category);

async function build(docId: string, options: BattleCardOptions): Promise<BattleCard> {
  const parsed = parseDocId(docId);
  const lang = options.lang ?? parsed.lang;
  const printed = options.printed ?? null;

  if (printed || parsed.custom) {
    if (printed && lang === 'ja') return customJapanese(docId, printed);
    const name = printed ? printed.englishName || printed.name : docId;
    return emptyCard({ docId, source: 'none', name, ...(printed && printed.name !== name ? { printedName: printed.name } : {}) });
  }

  const cardId = parsed.cardId;
  const { tcgdex, exact } = catalogFor(lang);
  if (!tcgdex) return emptyCard({ docId, source: 'none', name: docId });

  if (!exact) {
    // Язык не определён: в каталоге похожая карта, а не эта. Имя и картинка — для стола, данных нет
    const similar = await catalogCard(cardId, tcgdex);
    const image = similar ? tcgdexImage(similar.image) : undefined;
    return emptyCard({ docId, source: 'none', name: similar?.name ?? docId, ...(image ? { image } : {}), category: categoryFrom(similar) });
  }

  if (lang === 'ko') return korean(docId, cardId);

  const card = await catalogCard(cardId, tcgdex);
  if (!card) return emptyCard({ docId, source: 'none', name: docId });

  if (tcgdex === 'en') {
    const image = tcgdexImage(card.image);
    return fromCatalogCard(card as unknown as Raw, { docId, source: 'tcgdex', ...(image ? { image } : {}) });
  }
  if (tcgdex === 'zh-cn') {
    const englishName = (await listedEnglish('zh-cn', cardId)) ?? (await cnCatalog.englishName(cardId).catch(() => null));
    const image = tcgdexImage(card.image);
    return fromCatalogCard(card as unknown as Raw, { docId, source: 'cn', textLang: 'zh-cn', englishName, ...(image ? { image } : {}) });
  }
  // Японский каталог — те же коды и номера, что у Limitless; у остальных изданий сверяется форма карты
  return withTranslation(card, docId, { check: tcgdex !== 'ja', textLang: tcgdex });
}

const memory = new Map<string, Promise<BattleCard>>();

/**
 * Боевая карта по ID документа альбома. Ответы хранятся в памяти вкладки (две копии одной карты
 * в колоде — один разбор), неудачи не запоминаются. printed нужен картам вне базы: у японской
 * карты «как есть» по нему сверяется имя, у остальных из него берётся имя.
 */
export function toBattleCard(docId: string, options: BattleCardOptions = {}): Promise<BattleCard> {
  const key = `${docId}|${options.lang ?? ''}|${options.printed ? JSON.stringify(options.printed) : ''}`;
  let task = memory.get(key);
  if (!task) {
    task = build(docId, options).catch((error: unknown) => {
      memory.delete(key);
      throw error;
    });
    memory.set(key, task);
  }
  return task;
}

/** Только для тестов: забыть разобранные карты. */
export function resetBattleCardsForTests(): void {
  memory.clear();
}
