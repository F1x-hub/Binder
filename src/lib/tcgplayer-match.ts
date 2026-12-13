import type { ArtCard } from '@/lib/card-art';
import { catalog, speciesName } from '@/lib/catalog';
import {
  TCGDEX_JA_TO_TCGPLAYER,
  TCGPLAYER_JA_PROMOS,
  isNumberedSet,
  matchingPrinted,
  matchingProducts,
  nameAgrees,
  setUrlByCode,
  setUrlsLike,
  tcgplayerJaSets,
  tcgplayerSearch,
  tcgplayerSearchAll,
  tcgplayerSet,
  type TcgplayerProduct,
} from '@/lib/tcgplayer';
import { sameNumber } from '@/lib/matching';
import type { CardDetail } from '@/lib/tcgdex';
import { speciesIn } from '@/lib/species-names';

/**
 * Точного сета у TCGplayer нет (половины BW и XY, корейские коды): карта ищется во всех похожих, и кроме номера
 * и HP должно сойтись имя — под одним номером в половинах лежат разные карты.
 */
async function looseMatches(urls: readonly string[], card: ArtCard, englishNames: string[], detail: CardDetail | null): Promise<TcgplayerProduct[]> {
  if (urls.length === 0) return [];
  const names = [...englishNames];
  const species = (await speciesIn(card.name, card.lang).catch(() => null)) ?? (detail?.dexId?.[0] ? await speciesName(detail.dexId[0]).catch(() => null) : null);
  if (species) names.push(species);
  if (names.length === 0) return [];
  const found = await Promise.all(
    urls.map(async (url) =>
      matchingProducts(await tcgplayerSet(url), {
        number: card.number,
        total: card.total ?? null,
        hp: detail?.hp ?? null,
        category: detail?.category ?? null,
        englishNames: names,
      }).filter((product) => nameAgrees(product, names)),
    ),
  );
  return found.flat();
}

/**
 * Тренер по точному сету и номеру, без имени: Limitless и TCGplayer переводят имена тренеров по-разному
 * («Boss's Command» и «Boss's Orders»). Только для ссылки в магазин: цена чужой карты хуже, чем её нет.
 */
export async function trainerByNumber(card: Pick<ArtCard, 'set' | 'number'>): Promise<TcgplayerProduct | null> {
  const setUrl = card.set ? (TCGDEX_JA_TO_TCGPLAYER[card.set] ?? setUrlByCode(await tcgplayerJaSets(), card.set)) : null;
  if (!setUrl) return null;
  const same = (await tcgplayerSet(setUrl)).filter((product) => product.number !== null && sameNumber(product.number, card.number));
  return same.length === 1 && /^trainer/i.test(same[0]!.type ?? '') ? same[0]! : null;
}

/** Латинская часть имени TCGdex: «Snorlax（デルタ種）» → «Snorlax»; японское имя — null. */
function latinPart(name: string): string | null {
  const latin = name.replace(/[^\x20-\x7e]+/g, ' ').replace(/\s+/g, ' ').trim();
  return /[A-Za-z]{3}/.test(latin) ? latin : null;
}

/**
 * Товары японского каталога TCGplayer, которые и есть эта карта (у первого — обычная печать, дальше
 * бывают узоры). Карта каталога узнаётся по сету (до BW — из таблицы, дальше — по коду в названии
 * сета TCGplayer), номеру со знаменателем и второй примете — HP, виду карты (только до BW) или
 * английскому имени; карта вне TCGdex — по номеру со знаменателем и английскому имени. Корейские и
 * тайваньские карты ищутся по тому же коду сета и номеру: это японская пара карты.
 */
export async function tcgplayerMatches(card: ArtCard): Promise<TcgplayerProduct[]> {
  const promo = card.set ? TCGPLAYER_JA_PROMOS[card.set.toUpperCase()] : undefined;
  if (card.catalog === null) {
    if (!card.englishName) return [];
    const wanted = { number: card.number, total: promo ? card.set!.toUpperCase() : (card.total ?? ''), englishName: card.englishName };
    if (promo) return matchingPrinted(await tcgplayerSet(promo), wanted);
    if (!card.total) return [];
    const found = matchingPrinted(await tcgplayerSearch(card.englishName), wanted);
    // У частых имён (Pikachu) товаров сотни, и нужный бывает не на первой странице
    return found.length > 0 ? found : matchingPrinted(await tcgplayerSearchAll(card.englishName), wanted);
  }
  const old = TCGDEX_JA_TO_TCGPLAYER[card.set!];
  const sets = old || promo ? [] : await tcgplayerJaSets();
  const setUrl = old ?? promo ?? setUrlByCode(sets, card.set!);
  const detail = card.cardId ? await catalog.card(card.cardId, card.catalog).catch(() => null) : null;
  const englishNames = [card.englishName, detail ? latinPart(detail.name) : null, latinPart(card.name)].filter(
    (name): name is string => Boolean(name),
  );
  if (!setUrl) return looseMatches(setUrlsLike(sets, card.set!), card, englishNames, detail);
  const products = await tcgplayerSet(setUrl);
  // Без номеров (PMCG, neo) карту узнают по виду покемона и HP
  if (!isNumberedSet(products) && detail?.dexId?.[0]) {
    const species = await speciesName(detail.dexId[0]).catch(() => null);
    if (species) englishNames.push(species);
  }
  return matchingProducts(products, {
    number: card.number,
    total: promo ? card.set!.toUpperCase() : (card.total ?? null),
    hp: detail?.hp ?? null,
    category: detail?.category ?? null,
    englishNames,
    trustNumbers: Boolean(old),
  });
}
