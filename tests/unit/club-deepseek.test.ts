import type { Firestore } from 'firebase/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getDoc = vi.fn();

vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...path: string[]) => ({ path: path.join('/') }),
  getDoc: (ref: unknown) => getDoc(ref),
  setDoc: vi.fn(async () => undefined),
  deleteDoc: vi.fn(async () => undefined),
  serverTimestamp: () => 'now',
}));

const { clubDeepseekKey, deepseekKeyFrom, forgetClubDeepseekKey, noteDeepseekFailure, validDeepseekKeyText } = await import('@/lib/club-deepseek');
const { RecognizeError } = await import('@/lib/deepseek');

const db = {} as Firestore;
const snapshot = (data: Record<string, unknown> | undefined) => ({ data: () => data });

beforeEach(() => {
  getDoc.mockReset();
  forgetClubDeepseekKey();
});

describe('ключ DeepSeek клуба', () => {
  it('ключ из документа: нет документа или он битый — пустая строка', () => {
    expect(deepseekKeyFrom({ key: 'sk-abc123def456' })).toBe('sk-abc123def456');
    expect(deepseekKeyFrom(undefined)).toBe('');
    expect(deepseekKeyFrom({ key: 'sk abc' })).toBe('');
    expect(deepseekKeyFrom({ key: 42 })).toBe('');
    expect(validDeepseekKeyText('sk-abc123def456')).toBe(true);
    expect(validDeepseekKeyText('sk-1')).toBe(false);
  });

  it('документ читается раз в пять минут на страницу', async () => {
    getDoc.mockResolvedValue(snapshot({ key: 'sk-abc123def456' }));
    expect(await clubDeepseekKey(db, 0)).toBe('sk-abc123def456');
    expect(await clubDeepseekKey(db, 4 * 60_000)).toBe('sk-abc123def456');
    expect(getDoc).toHaveBeenCalledTimes(1);
    getDoc.mockResolvedValue(snapshot({ key: 'sk-new12345678' }));
    expect(await clubDeepseekKey(db, 5 * 60_000 + 1)).toBe('sk-new12345678');
    expect(getDoc).toHaveBeenCalledTimes(2);
  });

  it('нет связи — ошибка, а не «ключа нет», и в кэш она не идёт', async () => {
    getDoc.mockRejectedValueOnce(new Error('offline'));
    await expect(clubDeepseekKey(db, 0)).rejects.toThrow('offline');
    getDoc.mockResolvedValue(snapshot({ key: 'sk-abc123def456' }));
    expect(await clubDeepseekKey(db, 1000)).toBe('sk-abc123def456');
  });

  it('ключ не подошёл — следующий запрос перечитывает документ; другие сбои кэш не трогают', async () => {
    getDoc.mockResolvedValue(snapshot({ key: 'sk-old12345678' }));
    await clubDeepseekKey(db, 0);
    noteDeepseekFailure(new RecognizeError('rate-limit'));
    noteDeepseekFailure(new Error('x'));
    noteDeepseekFailure(null);
    await clubDeepseekKey(db, 1000);
    expect(getDoc).toHaveBeenCalledTimes(1);
    getDoc.mockResolvedValue(snapshot({ key: 'sk-new12345678' }));
    noteDeepseekFailure(new RecognizeError('invalid-key'));
    expect(await clubDeepseekKey(db, 2000)).toBe('sk-new12345678');
  });
});
