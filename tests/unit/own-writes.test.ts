import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Atlas } from '@/lib/atlas/format';
import type { NewCard, OwnedCard } from '@/lib/collection';
import type { Deck } from '@/lib/decks';
import type { Member } from '@/lib/membership';
import { readAtlas } from '../atlas';

const db = vi.hoisted(() => ({
  album: null as null | ((cards: unknown[], cached: boolean) => void),
  decks: null as null | ((decks: unknown[], cached: boolean) => void),
  calls: [] as unknown[][],
}));
const call =
  (name: string, result: unknown = undefined) =>
  (_db: unknown, _uid: string, ...rest: unknown[]) => {
    db.calls.push([name, ...rest]);
    return Promise.resolve(result);
  };

vi.mock('@/lib/db', () => ({ binderDb: () => ({}) }));
vi.mock('@/lib/collection', async (original) => ({
  ...(await original<object>()),
  addToCollection: call('add'),
  addOne: call('addOne'),
  // Последняя копия уходит вместе с записью, как в настоящей removeOne
  removeOne: (_db: unknown, _uid: string, item: OwnedCard) => call('removeOne', item.count > 1 ? 'decremented' : 'deleted')(_db, _uid, item),
}));
vi.mock('@/lib/decks', async (original) => ({
  ...(await original<object>()),
  createDeck: call('createDeck', 'new-id'),
  setDeckCards: call('setDeckCards'),
}));
vi.mock('@/lib/showcase', () => ({ saveShowcase: call('saveShowcase') }));
vi.mock('@/lib/own', async () => {
  const { LiveStore } = await import('@/lib/live-store');
  return {
    ownAlbum: new LiveStore({ listen: (_key, next) => ((db.album = next as never), () => undefined) }),
    ownDecks: new LiveStore({ listen: (_key, next) => ((db.decks = next as never), () => undefined) }),
    byDocId: (cards: OwnedCard[]) => new Map(cards.map((card) => [card.docId, card])),
  };
});

const { addCards, addCopy, addDeck, addListed, addVersion, changeDeck, chooseShowcase, removeCopy, removeListed } = await import('@/lib/own-writes');
const { membershipOf } = await import('@/lib/membership-state');
const { decksOfLive } = await import('@/lib/useDecks');

const card = (docId: string, count = 1) => ({ docId, count }) as OwnedCard;
const deck = (id: string, name: string, cards: Record<string, number> = {}) => ({ id, name, cards }) as Deck;

/** Сервер ответил: подписка уже открыта первой же записью. */
async function serve(cards: OwnedCard[], decks: Deck[] = []) {
  const { ownAlbum, ownDecks } = await import('@/lib/own');
  ownAlbum.subscribe('me', () => undefined);
  ownDecks.subscribe('me', () => undefined);
  db.album!(cards, false);
  db.decks!(decks, false);
  db.calls.length = 0;
}

describe('изменения своего альбома и колод', () => {
  beforeEach(() => serve([]));

  it('новая ли карта, решает свежий альбом', async () => {
    await serve([card('sv03-125')]);
    const plan = vi.fn((album: ReadonlyMap<string, OwnedCard>): NewCard[] => [{ docId: album.has('sv03-125') ? 'sv03-125__first' : 'sv03-125' } as NewCard]);
    await expect(addCards('me', plan)).resolves.toEqual([{ docId: 'sv03-125__first' }]);
    expect(db.calls).toEqual([['add', [{ docId: 'sv03-125__first' }], new Map([['sv03-125', card('sv03-125')]])]]);
  });

  it('«−» берёт число копий из свежего альбома, а карту, которой уже нет, не трогает', async () => {
    await serve([card('sv03-125', 3)]);
    await expect(removeCopy('me', 'sv03-125')).resolves.toBe('decremented');
    expect(db.calls).toEqual([['removeOne', card('sv03-125', 3)]]);
    await serve([]);
    await expect(removeCopy('me', 'sv03-125')).resolves.toBe('deleted');
    expect(db.calls).toEqual([]);
  });

  it('состав колоды меняется от того, что в ней сейчас', async () => {
    await serve([], [deck('d1', 'Пика', { 'sv03-125': 2 })]);
    await changeDeck('me', 'd1', (cards) => ({ ...cards, 'sv03-125': cards['sv03-125']! + 1 }));
    expect(db.calls).toEqual([['setDeckCards', 'd1', { 'sv03-125': 3 }]]);
    await expect(changeDeck('me', 'd2', (cards) => cards)).rejects.toThrow('Колоды больше нет');
  });

  it('новая колода получает незанятое имя', async () => {
    await serve([], [deck('d1', 'Новая колода')]);
    const made = await addDeck('me', { 'sv03-125': 1 });
    expect(made.id).toBe('new-id');
    expect(made.name).not.toBe('Новая колода');
    expect(db.calls).toEqual([['createDeck', made.name, { 'sv03-125': 1 }]]);
  });

  it('витрину и копии без связи не пишем', async () => {
    const { ownAlbum } = await import('@/lib/own');
    ownAlbum.forget();
    ownAlbum.subscribe('me', () => undefined);
    db.album!([], true);
    await expect(addCopy('me', 'sv03-125')).rejects.toMatchObject({ code: 'unavailable' });
    await expect(chooseShowcase('me', ['sv03-125'])).rejects.toMatchObject({ code: 'unavailable' });
    expect(db.calls).toEqual([]);
  });
});

describe('карта списка: «+» и «−» без скана', () => {
  let en: Atlas;
  let ja: Atlas;
  beforeAll(async () => {
    [en, ja] = [new Atlas(await readAtlas('en')), new Atlas(await readAtlas('ja'))];
  });
  beforeEach(() => serve([]));

  const owned = (docId: string, cardId: string | null, more: Partial<OwnedCard> = {}) =>
    ({ docId, cardId, catalog: cardId && 'en', setId: 'sv08', lang: 'en', count: 1, printed: null, addedAt: null, updatedAt: null, ...more }) as OwnedCard;
  const calls = () => db.calls.map(([name, first]) => [name, first]);

  it('новой карте — новая запись, известной — ещё одна копия', async () => {
    const index = en.find('sv08-057');
    await expect(addListed('me', en, index, 'en')).resolves.toBe('sv08-057');
    expect(calls()).toEqual([['add', [{ docId: 'sv08-057', setId: 'sv08', lang: 'en', variant: 'holo' }]]]);
    await serve([owned('sv08-057', 'sv08-057', { count: 2 })]);
    await expect(addListed('me', en, index, 'en')).resolves.toBe('sv08-057');
    expect(calls()).toEqual([['addOne', 'sv08-057']]);
  });

  it('та же карта на другом языке — другая запись', async () => {
    await serve([owned('sv08-057', 'sv08-057')]);
    await expect(addListed('me', en, en.find('sv08-057'), 'fr')).resolves.toBe('sv08-057_fr');
    expect(calls()).toEqual([['add', [{ docId: 'sv08-057_fr', setId: 'sv08', lang: 'fr', variant: 'holo' }]]]);
  });

  it('выбранная печать не смешивается с другой: у версий свои цены', async () => {
    await serve([owned('PCG5-065_ja', 'PCG5-065', { catalog: 'ja', lang: 'ja', setId: 'PCG5', version: 'unlimited' })]);
    const index = ja.find('PCG5-065');
    await expect(addListed('me', ja, index, 'ja', { variant: 'normal', version: 'first' })).resolves.toBe('PCG5-065_ja__first');
    // Хвост ID дописывает сама addToCollection: она знает, какие записи заняты
    expect(calls()).toMatchObject([['add', [{ docId: 'PCG5-065_ja', version: 'first', exact: true }]]]);
    db.calls.length = 0;
    await expect(addListed('me', ja, index, 'ja', { variant: 'normal', version: 'unlimited' })).resolves.toBe('PCG5-065_ja');
  });

  it('карта, добавленная сканером «как есть» до появления списка, узнаётся: копия ложится к ней', async () => {
    const printed = { name: 'メガゲンガーex', englishName: 'Mega Gengar ex', number: '003', total: '021', setCode: 'MBG' };
    await serve([owned('x-ja-MBG-3', null, { catalog: null, lang: 'ja', setId: 'x-ja-MBG', printed })]);
    const index = ja.numbers.findIndex((number, at) => number.replace(/^0+/, '') === '3' && ja.sets[ja.setIndex[at]!]!.id.includes('MBG'));
    expect(ja.englishOf(index)).toBe('Mega Gengar ex');
    await expect(addListed('me', ja, index, 'ja')).resolves.toBe('x-ja-MBG-3');
    expect(calls()).toEqual([['addOne', 'x-ja-MBG-3']]);
  });

  it('«−» убирает копию на выбранном языке, а если такой нет — любую; карты нет — ничего не пишет', async () => {
    const index = en.find('sv08-057');
    const english = owned('sv08-057', 'sv08-057', { count: 2 });
    const french = owned('sv08-057_fr', 'sv08-057', { lang: 'fr' });
    await serve([english, french]);
    await expect(removeListed('me', en, index, 'fr')).resolves.toEqual({ gone: 'sv08-057_fr' });
    await expect(removeListed('me', en, index, 'de')).resolves.toEqual({ gone: null });
    expect(calls()).toEqual([['removeOne', french], ['removeOne', english]]);
    await serve([]);
    await expect(removeListed('me', en, index, 'en')).resolves.toEqual({ gone: null });
    expect(calls()).toEqual([]);
  });

  it('ещё одна версия карты альбома — отдельной записью', async () => {
    await serve([owned('sv08-001', 'sv08-001')]);
    await expect(addVersion('me', 'sv08-001', { variant: 'reverse', version: null })).resolves.toBe('sv08-001__reverse');
    expect(calls()).toMatchObject([['add', [{ docId: 'sv08-001', setId: 'sv08', lang: 'en', variant: 'reverse', exact: true }]]]);
    await expect(addVersion('me', 'sv08-002', { variant: 'reverse', version: null })).rejects.toThrow('Карты больше нет в альбоме');
  });
});

describe('состояния экранов', () => {
  const member = { displayName: 'Алекс' } as Member;
  const problem = { message: 'нет связи с базой', code: 'unavailable' };

  it('без связи участник остаётся участником, а незнакомый человек видит ошибку, а не «нужен код»', () => {
    expect(membershipOf({ status: 'ready', value: member, live: false, problem })).toEqual({ status: 'member', member });
    expect(membershipOf({ status: 'error', problem })).toEqual({ status: 'error', message: problem.message });
    expect(membershipOf({ status: 'ready', value: null, live: true, problem: null })).toEqual({ status: 'not-member' });
    expect(membershipOf({ status: 'loading' })).toEqual({ status: 'loading' });
  });

  it('колоды с прошлого раза видны, но свежими не считаются', () => {
    const decks = [deck('d1', 'Пика')];
    expect(decksOfLive({ status: 'ready', value: decks, live: false, problem })).toEqual({ status: 'ready', decks, live: false });
    expect(decksOfLive({ status: 'error', problem })).toEqual({ status: 'error', message: problem.message });
  });
});
