import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Кэш поиска по полям TCGdex в браузере участника. До 22 ноября 2026 `dexId` и `hp` искались
 * вхождением (dexId=1&hp=80 — 638 случайных карт с HP 80), и такие ответы лежат в IndexedDB
 * у владельца под ключом «…:query:…» до 7 дней. Исправленный код читать их не должен: в Chrome
 * сканер показывал Cherrim и Illumise вместо Bulbasaur, а стенд с чистым кэшем — нет.
 */
const store = new Map<string, unknown>();

vi.mock('@/lib/kv-cache', () => ({
  cached: async (key: string, _ttl: number, load: () => Promise<unknown>) => {
    if (store.has(key)) return store.get(key);
    const value = await load();
    store.set(key, value);
    return value;
  },
  cacheGet: async (key: string) => store.get(key) ?? null,
  cachePut: async (key: string, value: unknown) => void store.set(key, value),
}));

import { catalog } from '@/lib/catalog';

const BULBASAUR = [{ id: 'mep-037', localId: '037', name: 'Bulbasaur' }];
const POISON = [{ id: '30th-007', localId: '007', name: 'Cherrim' }];

beforeEach(() => {
  store.clear();
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const url = new URL(String(input));
    // Числа — только как «eq:…»
    expect(url.searchParams.get('dexId')).toBe('eq:1');
    expect(url.searchParams.get('hp')).toBe('eq:80');
    return new Response(JSON.stringify(BULBASAUR), { status: 200 });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('кэш поиска по полям', () => {
  it('ответ старой сборки под прежним ключом «query» не читается', async () => {
    store.set('tcgdex:query:dexId=1&hp=80', POISON);
    expect(await catalog.query({ dexId: '1', hp: '80' }, 'en')).toEqual(BULBASAUR);
  });

  it('новый ответ кэшируется под «query-eq»', async () => {
    await catalog.query({ dexId: '1', hp: '80' }, 'en');
    expect([...store.keys()]).toContain('tcgdex:query-eq:dexId=1&hp=80');
  });
});
