import { describe, expect, it } from 'vitest';
import {
  Atlas, nextNumber, packAtlas, SCAN_LIMITLESS, SCAN_TCGDEX, VARIANT_HOLO, VARIANT_NORMAL, VARIANT_REVERSE, type AtlasCardInput, type AtlasSetInput,
} from '@/lib/atlas/format';

const card = (fields: Partial<AtlasCardInput> & Pick<AtlasCardInput, 'id' | 'source' | 'number' | 'name'>): AtlasCardInput => ({
  total: null, english: null, hp: null, types: [], dexIds: [], category: null, kind: null, rarity: null, illustrator: null, attacks: [], attacksEnglish: [],
  product: null, variants: 0, scans: 0, path: null, printed: null, ...fields,
});
const set = (fields: Partial<AtlasSetInput> & Pick<AtlasSetInput, 'id' | 'name' | 'cards'>): AtlasSetInput => ({
  english: null, total: null, code: null, date: null, serie: null, limitless: null, group: null, partial: null, ...fields,
});

/** По одному случаю на каждую ветку упаковки: сжатые номера, свои ID, разные переводы одного имени, товары, адреса. */
const SETS: AtlasSetInput[] = [
  set({
    id: 'SV2a', name: 'ポケモンカード151', english: '151', total: '165', date: '2023-06-16', serie: 'SV', group: 23599, limitless: 'SV2a',
    cards: [
      card({
        id: 'SV2a-009', source: 'catalog', number: '009', name: 'カメックスex', english: 'Blastoise ex', total: '165', hp: 330, types: ['Water'], dexIds: [9], category: 'Pokemon', kind: 'Stage2',
        rarity: 'Double rare', illustrator: 'PLANETA Tsuji', attacks: ['ツインキャノン'], attacksEnglish: ['Twin Cannons'], product: 565655, variants: VARIANT_HOLO, scans: SCAN_LIMITLESS,
      }),
      card({ id: 'SV2a-010', source: 'catalog', number: '010', name: 'キャタピー', english: 'Caterpie', total: '165', hp: 50, types: ['Grass'], dexIds: [10], category: 'Pokemon', kind: 'Basic', variants: VARIANT_NORMAL | VARIANT_REVERSE, scans: SCAN_TCGDEX }),
      card({ id: 'SV2a-010.7', source: 'catalog', number: '010', name: 'キャタピー', total: '165', hp: 50, dexIds: [10], product: 565655 }),
    ],
  }),
  set({
    id: 'tp24091', name: 'Gardevoir ex Deck', total: '024',
    cards: [
      card({ id: 'tp:611292', source: 'tcgplayer', number: '010', name: 'ビブラーバ δ', english: 'Vibrava δ', total: '024', hp: 70, types: ['Psychic'], dexIds: [329], product: 611292 }),
      card({ id: 'tp:611291', source: 'tcgplayer', number: '009', name: 'ナックラー δ', english: 'Trapinch δ', hp: 50, product: 611291 }),
      card({ id: 'lt:tp24091-3', source: 'limitless', number: '003', name: 'キャタピー', english: 'Caterpie ☆', total: 'ADV-P', dexIds: [10] }),
    ],
  }),
  set({
    id: 'DP1', name: '時空の創造',
    cards: [
      card({ id: 'al:DP1-DPBP#269', source: 'list', number: 'DPBP#269', name: 'タッグチーム', dexIds: [25, 145], path: 'https://www.pokemon-card.com/assets/images/card_images/large/DP1/1.jpg', printed: '4/102' }),
      card({ id: 'al:DP1-.77', source: 'list', number: '', name: '基本草エネルギー', category: 'Energy', kind: 'Normal', path: 'https://www.pokemon-card.com/assets/images/card_images/large/DP1/2.jpg' }),
    ],
  }),
];

describe('список карт: упаковка и чтение', () => {
  const atlas = new Atlas(JSON.parse(JSON.stringify(packAtlas('ja', SETS, '2026-12-22'))));

  it('возвращает каждую карту и каждый сет без потерь', () => {
    expect(atlas.size).toBe(8);
    for (const [index, input] of SETS.entries()) {
      const { cards, ...fields } = input;
      const { index: at, from, to, ...read } = atlas.sets[index]!;
      expect(at).toBe(index);
      expect(to - from).toBe(cards.length);
      expect(read).toEqual({ ...fields, partial: fields.partial ?? cards.length === 0 });
      expect(atlas.cardsOf(atlas.sets[index]!).map(({ index: _, set: __, ...rest }) => rest)).toEqual(cards);
    }
  });

  it('вид покемона, который знает только вторая карта с этим именем, есть у обеих', () => {
    const cards = [card({ id: 'a-1', source: 'catalog', number: '1', name: 'ゾロア' }), card({ id: 'a-2', source: 'catalog', number: '2', name: 'ゾロア', dexIds: [570] })];
    const read = new Atlas(packAtlas('ja', [set({ id: 'a', name: 'a', cards })], ''));
    expect([read.dexOf(0), read.dexOf(1)]).toEqual([[570], [570]]);
  });

  it('находит карту по ID любого вида', () => {
    for (const { cards } of SETS) for (const input of cards) expect(atlas.card(atlas.find(input.id)).name).toBe(input.name);
    expect(atlas.find('SV2a-999')).toBe(-1);
    expect(atlas.set('DP1')?.name).toBe('時空の創造');
    expect(atlas.set('нет такого')).toBeNull();
  });

  it('следующий номер держит ширину, а у нецифровых его нет', () => {
    expect([nextNumber('009'), nextNumber('99'), nextNumber('TG05'), nextNumber('')]).toEqual(['010', '100', null, null]);
  });
});
