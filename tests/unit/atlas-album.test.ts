import { describe, expect, it } from 'vitest';
import { albumCard, locate, recordsByCard, underKnownId } from '@/lib/atlas/album';
import { Atlas } from '@/lib/atlas/format';
import { customCard, type OwnedCard, type PrintedCard } from '@/lib/collection';
import { CATALOG_LANGUAGES, albumDocId, catalogIdOf, fromSafeId, safeId, type TcgdexLanguage } from '@/lib/languages';
import { readAtlas } from '../atlas';

/** Как карты списков ложатся в альбом: под каким ID и какая карта стоит за записью. */
const lists = new Map<TcgdexLanguage, Promise<Atlas>>();
const open = (lang: TcgdexLanguage) => {
  const known = lists.get(lang) ?? readAtlas(lang).then((data) => new Atlas(data));
  lists.set(lang, known);
  return known;
};
const record = (docId: string, atlas: Atlas, index: number, printed: PrintedCard | null, lang: OwnedCard['lang'] = atlas.lang): OwnedCard => ({
  docId,
  cardId: printed ? null : atlas.idOf(index),
  catalog: printed ? null : atlas.lang,
  setId: '',
  lang,
  count: 1,
  printed,
  addedAt: null,
  updatedAt: null,
});

describe.each(CATALOG_LANGUAGES)('карты списка %s в альбоме', (lang) => {
  it('у каждой свой ID, который пустят правила Firestore, и по нему она находится', { timeout: 60_000 }, async () => {
    const atlas = await open(lang);
    const docs = new Map<string, number>();
    const broken: string[] = [];
    for (let index = 0; index < atlas.size; index++) {
      const { docId, setId, printed } = albumCard(atlas, index, lang);
      if (!/^[A-Za-z0-9._-]{1,60}$/.test(docId) || !/^[A-Za-z0-9._-]{1,40}$/.test(setId)) broken.push(`${docId} в ${setId}`);
      if (docs.has(docId)) broken.push(`${docId}: ${atlas.idOf(index)} и ${atlas.idOf(docs.get(docId)!)}`);
      docs.set(docId, index);
      if (locate(atlas, record(docId, atlas, index, printed ?? null)) !== index) broken.push(`${docId} находит не ${atlas.idOf(index)}`);
    }
    expect(broken).toEqual([]);
  });
});

describe('записи альбома и карты списка', () => {
  it('карта, добавленная как напечатана до появления списка, узнаётся по надписям, и копия ложится к ней', async () => {
    const atlas = await open('ja');
    const index = atlas.find('tp:612915');
    // Так её добавил сканер в ноябре: номер и число карт с TCGplayer, кода сета у колоды нет
    const printed: PrintedCard = { name: 'フライゴン', englishName: 'Flygon', number: '011', total: '019', setCode: null };
    const { docId } = customCard('ja', printed);
    const old = record(docId, atlas, index, printed);
    expect(locate(atlas, old)).toBe(index);
    const fresh = { ...albumCard(atlas, index, 'ja') };
    expect(underKnownId(atlas, index, fresh, [old]).docId).toBe(docId);
    expect(underKnownId(atlas, index, fresh, []).docId).toBe(fresh.docId);
  });

  it('первое издание и Unlimited одной карты — записи одной карты списка', async () => {
    const atlas = await open('ja');
    const index = atlas.find('PCG5-065');
    const { docId } = albumCard(atlas, index, 'ja');
    const both = [record(docId, atlas, index, null), record(`${docId}__first`, atlas, index, null)];
    expect(recordsByCard(atlas, both).get(index)).toEqual(both);
  });

  it('чужое имя под тем же номером — не та карта', async () => {
    const atlas = await open('ja');
    const printed: PrintedCard = { name: 'ピカチュウ', englishName: 'Pikachu', number: '011', total: '019', setCode: null };
    expect(locate(atlas, record(customCard('ja', printed).docId, atlas, 0, printed))).toBe(-1);
  });

  it('французская карта лежит под английским ID с языком', async () => {
    const atlas = await open('en');
    expect(albumCard(atlas, atlas.find('sv03-125'), 'fr')).toEqual({ docId: 'sv03-125_fr', setId: 'sv03', lang: 'fr' });
  });
});

describe('ID со знаком, который не пускают правила', () => {
  it.each(['exu-!', 'exu-?', 'exu-%3F', 'g+k-001', 'sv03.5-006'])('%s', (id) => {
    expect(safeId(id)).toMatch(/^[A-Za-z0-9._-]+$/);
    expect(fromSafeId(safeId(id))).toBe(id);
    expect(catalogIdOf(albumDocId(id, 'ja'), 'ja')).toBe(id);
  });
  it('обычный ID не меняется', () => expect(safeId('sv03.5-006')).toBe('sv03.5-006'));
});
