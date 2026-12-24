import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Atlas, packAtlas } from '@/lib/atlas/format';
import { emptySet } from '@/lib/atlas/input';
import { atlasNow, setAtlas } from '@/lib/atlas/load';
import { findOnSite, readSiteSet } from '@/lib/atlas/site';
import { readAtlas } from '../atlas';

// Карты сетов, которых нет в списке расширения, с официального сайта Pokémon Asia (нужен интернет, около сорока запросов).
// В нынешнем списке есть все сеты сайта, поэтому два из него вынуты: таким список видит сет, который вышел после сборки.
const UNREAD = new Set(['MATL', 'MA3']);

const store = vi.hoisted(() => new Map<string, unknown>());
vi.mock('@/lib/kv-cache', () => ({
  cacheGet: async (key: string) => structuredClone(store.get(key)),
  cachePut: async (key: string, value: unknown) => void store.set(key, structuredClone(value)),
  cached: async (_key: string, _age: number, load: () => unknown) => load(),
}));

beforeAll(async () => {
  const full = new Atlas(await readAtlas('id'));
  const sets = full.sets.map((set) => (UNREAD.has(set.id) ? emptySet({ ...set, partial: true, cards: [] }) : set));
  setAtlas('id', new Atlas(packAtlas('id', sets, full.data.built, full)));
});

const cardsOf = (id: string) => {
  const atlas = atlasNow('id')!;
  return atlas.cardsOf(atlas.set(id)!);
};

describe('сеты официального сайта', () => {
  it('небольшой сет читается целиком: номера, HP, английские имена и сканы', async () => {
    expect(cardsOf('MATL')).toEqual([]);
    const atlas = atlasNow('id')!;
    await readSiteSet(atlas, atlas.set('MATL')!);
    const cards = cardsOf('MATL');
    console.info(cards.map((card) => `${card.number}/${card.total} ${card.name} = ${card.english} ${card.hp ?? ''} ${card.kind} ${card.dexIds} ${card.illustrator}`).join('\n'));
    expect(atlasNow('id')!.set('MATL')!.partial).toBe(false);
    expect(cards.length).toBeGreaterThan(10);
    expect(new Set(cards.map((card) => card.id)).size).toBe(cards.length);
    expect(cards.filter((card) => !card.number || !card.name || (card.category === 'Pokemon' && !card.hp)).map((card) => card.id)).toEqual([]);
    expect(cards.filter((card) => card.english).length / cards.length).toBeGreaterThan(0.8);
  }, 120_000);

  it('карта ищется по имени и HP сразу во всех непрочитанных сетах', async () => {
    const added = await findOnSite('id', { name: 'Mega Gengar ex', english: 'Mega Gengar ex', hp: 350 }, 1);
    expect(added).toBeGreaterThan(0);
    const atlas = atlasNow('id')!;
    const found = atlas.sets.flatMap((set) => atlas.cardsOf(set)).filter((card) => card.english === 'Mega Gengar ex');
    expect(found.length).toBeGreaterThanOrEqual(added);
    console.info(found.map((card) => `${card.id} ${card.number}/${card.total} ${card.name} ${card.hp}`).join('\n'));
  }, 120_000);
});
