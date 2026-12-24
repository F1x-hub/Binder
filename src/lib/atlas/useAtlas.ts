import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { Atlas } from '@/lib/atlas/format';
import { atlasNow, atlasVersion, openAtlas, subscribeAtlas } from '@/lib/atlas/load';
import { refreshAtlas } from '@/lib/atlas/refresh';
import { CATALOG_LANGUAGES, type TcgdexLanguage } from '@/lib/languages';

/** Список карт языка на экране: undefined — ещё открывается, null — не открылся (или языка нет). */
export function useAtlas(lang: TcgdexLanguage | null): Atlas | null | undefined {
  const atlas = useSyncExternalStore(subscribeAtlas, () => (lang ? atlasNow(lang) : null));
  useEffect(() => {
    if (lang) void openAtlas(lang);
  }, [lang]);
  return atlas;
}

const LOOKED = 10 * 60 * 1000;

/**
 * Сета или карты с таким адресом в списке нет: она может быть свежее его, и список сначала сверяется с источниками.
 * true — ещё сверяется, говорить «такой нет» рано.
 */
export function useLookup(lang: TcgdexLanguage | null, missing: boolean): boolean {
  const [looked, setLooked] = useState(false);
  useEffect(() => {
    if (lang && missing && !looked) void refreshAtlas(lang, LOOKED).then(() => setLooked(true));
  }, [lang, missing, looked]);
  return missing && !looked;
}

/** Списки всех языков, для поиска по всем картам. Открываются по одному, чтобы страница не замирала; null — ещё не все. */
export function useAtlases(): readonly Atlas[] | null {
  const version = useSyncExternalStore(subscribeAtlas, atlasVersion);
  useEffect(() => {
    let active = true;
    void (async () => {
      for (const lang of CATALOG_LANGUAGES) if (active) await openAtlas(lang);
    })();
    return () => {
      active = false;
    };
  }, []);
  return useMemo(() => {
    const lists = CATALOG_LANGUAGES.map(atlasNow);
    return lists.includes(undefined) ? null : lists.filter((list): list is Atlas => Boolean(list));
  }, [version]);
}
