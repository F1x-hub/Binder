import { useSyncExternalStore } from 'react';
import { CATALOG_LANGUAGES, type TcgdexLanguage } from '@/lib/languages';
import { Signal } from '@/lib/signal';

/** Что выбрано в каталоге. Живёт, пока открыта вкладка: возврат со страницы сета или карты этого не сбрасывает. */
export type CatalogState = {
  query: string;
  /** Чьи сеты показаны; null — язык, карт на котором в альбоме больше всего */
  lang: TcgdexLanguage | null;
  /** Только сеты, из которых в альбоме есть карты */
  mine: boolean;
  /** Найденные карты только на этом языке; null — на всех */
  only: TcgdexLanguage | null;
};

const KEY = 'binder:catalog';
const EMPTY: CatalogState = { query: '', lang: null, mine: false, only: null };

export function parseCatalogState(saved: unknown): CatalogState {
  if (typeof saved !== 'object' || saved === null) return EMPTY;
  const { query, lang, mine, only } = saved as Record<string, unknown>;
  const language = (value: unknown) => CATALOG_LANGUAGES.find((item) => item === value) ?? null;
  return { query: typeof query === 'string' ? query.slice(0, 80) : '', lang: language(lang), mine: mine === true, only: language(only) };
}

function load(): CatalogState {
  try {
    return parseCatalogState(JSON.parse(sessionStorage.getItem(KEY) ?? 'null'));
  } catch {
    return EMPTY;
  }
}

const changes = new Signal();
let state: CatalogState | null = null;
const now = () => (state ??= load());

export function setCatalog(patch: Partial<CatalogState>): void {
  const next = { ...now(), ...patch };
  // Язык найденных карт выбирают для одного поиска
  state = next.query.trim() ? next : { ...next, only: null };
  try {
    sessionStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Без хранилища каталог работает, только не помнит выбор после обновления страницы
  }
  changes.changed();
}

/** Поиск по всем картам из другого места: из шапки, из альбома, где такой карты нет. */
export const searchInCatalog = (query: string) => setCatalog({ query, only: null });

export const useCatalogState = (): CatalogState => useSyncExternalStore(changes.subscribe, now);
