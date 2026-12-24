import { describe, expect, it } from 'vitest';
import { extendAtlas, mergeSets } from '@/lib/atlas/extend';
import { Atlas, packAtlas, type AtlasCardInput, type AtlasSet, type AtlasSetInput } from '@/lib/atlas/format';
import { emptyCard, emptySet } from '@/lib/atlas/input';
import { readAtlas } from '../atlas';

const unpack = (atlas: Atlas, set: AtlasSet): AtlasSetInput => {
  const { index: _index, from: _from, to: _to, ...fields } = set;
  return { ...fields, cards: atlas.cardsOf(set).map(({ index: _place, set: _set, ...card }) => card) };
};
const names = (set: AtlasSetInput) => set.cards.map((card) => card.number);
const card = (number: string, fields: Partial<AtlasCardInput> = {}) => emptyCard({ id: `A-${number}`, source: 'catalog', number, name: `Карта ${number}`, ...fields });

describe('пополнение списка карт', () => {
  it.each(['ja', 'zh-cn', 'ko'])('%s: вынутые сеты и карты возвращаются на свои места, остальные не меняются', async (lang) => {
    const whole = new Atlas(await readAtlas(lang));
    const sets = whole.sets.map((set) => unpack(whole, set));
    const added: AtlasSetInput[] = [];
    // Последние три сета вышли «после сборки», у сетов побольше не хватает первой, последней и каждой десятой карты
    const old = sets.slice(0, -3).map((set, at) => {
      if (at % 9 > 0 || set.cards.length < 12) return set;
      const gone = (_: AtlasCardInput, place: number) => place % 10 === 0 || place === set.cards.length - 1;
      added.push({ ...emptySet({ id: set.id, name: set.name }), cards: set.cards.filter(gone) });
      return { ...set, cards: set.cards.filter((item, place) => !gone(item, place)) };
    });
    added.push(...sets.slice(-3));
    const base = new Atlas(packAtlas(whole.lang, old, whole.built));
    expect(base.size).toBeLessThan(whole.size);

    const extended = extendAtlas(base, added);
    expect(extended.size).toBe(whole.size);
    expect(extended.sets.map(({ index, id, from, to, group, total }) => [index, id, from, to, group, total])).toEqual(whole.sets.map(({ index, id, from, to, group, total }) => [index, id, from, to, group, total]));
    let moved = 0;
    for (const set of whole.sets) {
      const [left, right] = [unpack(whole, set).cards, unpack(extended, extended.sets[set.index]!).cards];
      // Карты без номера и с одним номером могут поменяться местами между собой, но не пропасть
      if (JSON.stringify(left) !== JSON.stringify(right)) moved++;
      const byId = (a: AtlasCardInput, b: AtlasCardInput) => (a.id < b.id ? -1 : 1);
      expect(right.sort(byId)).toEqual(left.sort(byId));
    }
    expect(moved).toBeLessThan(12);
  });

  it('нечем пополнять — тот же список', async () => {
    const atlas = new Atlas(packAtlas('en', [emptySet({ id: 'A', name: 'A', cards: [card('1')] })], ''));
    expect(extendAtlas(atlas, [])).toBe(atlas);
  });

  it('карта с известным ID дополняется, сведения о сете дописываются, но не меняются', () => {
    const own = emptySet({ id: 'A', name: 'Свой', total: '3', cards: [card('001'), card('003', { product: 4, scans: 1, attacks: ['Укус'] })] });
    const [set] = mergeSets([own], [emptySet({ id: 'A', name: 'Чужой', total: '9', group: 7, cards: [card('002'), card('003', { hp: 60, scans: 2 }), card('TG1'), card('')] })]);
    expect(set).toMatchObject({ name: 'Свой', total: '3', group: 7 });
    expect(names(set!)).toEqual(['001', '002', '003', '', 'TG1']);
    expect(set!.cards[2]).toMatchObject({ hp: 60, product: 4, scans: 3, attacks: ['Укус'] });
  });
});
