import { Atlas, packAtlas, type AtlasCardInput, type AtlasSet, type AtlasSetInput } from '@/lib/atlas/format';
import { byNumber } from '@/lib/atlas/input';

const isEmpty = (value: unknown): boolean => value === null || value === 0 || (Array.isArray(value) && value.length === 0);

/** Карта, о которой узнали больше: новые сведения главнее прежних, пустые ничего не стирают. */
function enriched(own: AtlasCardInput, more: AtlasCardInput): AtlasCardInput {
  const news = Object.fromEntries(Object.entries(more).filter(([, value]) => !isEmpty(value)));
  return { ...own, ...news, scans: own.scans | more.scans };
}

/** Новая карта встаёт после последней с меньшим номером, известная (тот же ID) — дополняется: порядок остальных не меняется. */
function joined(own: readonly AtlasCardInput[], added: readonly AtlasCardInput[]): AtlasCardInput[] {
  const cards = [...own];
  for (const card of added) {
    const known = cards.findIndex(({ id }) => id === card.id);
    if (known >= 0) cards[known] = enriched(cards[known]!, card);
    else cards.splice(cards.findLastIndex(({ number }) => byNumber(number, card.number) <= 0) + 1, 0, card);
  }
  return cards;
}

/** Сведения о сете: что было известно, то и остаётся, пополнение дописывает недостающее. Все ли карты на месте, знает последний. */
function filled(own: Omit<AtlasSetInput, 'cards'>, more: AtlasSetInput): AtlasSetInput {
  const known = Object.fromEntries(Object.entries(own).filter(([, value]) => value !== null));
  return { ...more, ...known, partial: more.partial ?? own.partial, cards: [] };
}

function unpacked(atlas: Atlas, set: AtlasSet): AtlasSetInput {
  const { index: _index, from: _from, to: _to, ...fields } = set;
  return { ...fields, cards: atlas.cardsOf(set).map(({ index: _place, set: _set, ...card }) => card) };
}

/** Сеты с картами в одну стопку: у сета из обеих стопок карты складываются. */
export function mergeSets(own: readonly AtlasSetInput[], added: readonly AtlasSetInput[]): AtlasSetInput[] {
  const more = new Map(added.map((set) => [set.id, set]));
  const sets = own.map((set) => {
    const extra = more.get(set.id);
    more.delete(set.id);
    return extra ? { ...filled(set, extra), cards: joined(set.cards, extra.cards) } : set;
  });
  return [...sets, ...more.values()];
}

/**
 * Список, пополненный картами, которых в нём не было: сеты, вышедшие после сборки, — в конец (они самые новые), карты
 * прежних сетов — на свои места. Нетронутые сеты переписываются столбцами.
 */
export function extendAtlas(base: Atlas, extra: readonly AtlasSetInput[]): Atlas {
  if (extra.length === 0) return base;
  const more = new Map(extra.map((set) => [set.id, set]));
  const sets = base.sets.map((set) => {
    const added = more.get(set.id);
    if (!added) return set;
    more.delete(set.id);
    return mergeSets([unpacked(base, set)], [added])[0]!;
  });
  return new Atlas(packAtlas(base.lang, [...sets, ...more.values()], base.built, base));
}
