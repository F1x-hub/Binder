import { Timestamp } from 'firebase/firestore';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { packDoc, unpackDoc } from '@/lib/stamps';
import { forgetStart, parseStart, patchStart, rememberUser, startRecord, type SessionUser } from '@/lib/start';

const me: SessionUser = { uid: 'me', email: 'me@example.com', displayName: 'Алекс', photoURL: null };
const other: SessionUser = { ...me, uid: 'other' };

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
    removeItem: (key: string) => kept.delete(key),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('запись старта', () => {
  it('помнит участника и языки его карт', () => {
    rememberUser(me);
    patchStart('me', { member: { displayName: 'Алекс' } });
    patchStart('me', { langs: ['ja', 'en'] });
    expect(startRecord()).toEqual({ user: me, member: { displayName: 'Алекс' }, langs: ['en', 'ja'] });
    // Тот же человек вошёл снова: запись остаётся, имя обновляется
    rememberUser({ ...me, displayName: 'Саша' });
    expect(startRecord()).toMatchObject({ user: { displayName: 'Саша' }, member: { displayName: 'Алекс' } });
  });

  it('вошёл другой человек — от прежнего ничего не остаётся', () => {
    rememberUser(me);
    patchStart('me', { member: { displayName: 'Алекс' }, langs: ['ja'] });
    rememberUser(other);
    expect(startRecord()).toEqual({ user: other });
    patchStart('me', { langs: ['ko'] });
    expect(startRecord()).toEqual({ user: other });
  });

  it('больше не участник — документа в записи нет', () => {
    rememberUser(me);
    patchStart('me', { member: { displayName: 'Алекс' } });
    patchStart('me', { member: undefined });
    expect(startRecord()).toEqual({ user: me });
  });

  it('вышел — записи нет', () => {
    rememberUser(me);
    forgetStart();
    expect(startRecord()).toBeNull();
  });

  it('мусор и чужой вид записи — как будто её нет', () => {
    for (const value of [null, 1, 'x', {}, { user: {} }, { user: { uid: '' } }, { user: { uid: 5 } }]) expect(parseStart(value)).toBeNull();
    expect(parseStart({ user: { uid: 'me', email: 5 }, member: 'нет', langs: ['ja', 'xx'] })).toEqual({
      user: { uid: 'me', email: null, displayName: null, photoURL: null },
      langs: ['ja'],
    });
    localStorage.setItem('binder:start', '{');
    expect(startRecord()).toBeNull();
  });

  it('хранилище закрыто — страница работает без записи', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('denied');
      },
    });
    expect(startRecord()).toBeNull();
    expect(() => rememberUser(me)).not.toThrow();
  });
});

describe('документы Firestore в хранилище браузера', () => {
  it('отметки времени переживают JSON и остаются настоящими', () => {
    const doc = { joinedAt: new Timestamp(1_700_000_000, 5), displayName: 'Алекс', showcase: ['sv03-125'], lastInvite: null };
    const back = unpackDoc(JSON.parse(JSON.stringify(packDoc(doc))) as Record<string, unknown>);
    expect(back).toEqual(doc);
    expect(back.joinedAt).toBeInstanceOf(Timestamp);
  });

  it('похожее на отметку, но не она, остаётся как было', () => {
    const doc = { printed: { at: 'x' }, cards: { at: [1] }, list: [1, 2] };
    expect(unpackDoc(packDoc(doc))).toEqual(doc);
  });
});
