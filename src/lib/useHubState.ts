import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { readHubState, watchHubState, type HubState } from '@/lib/hub-client';
import { inExtension } from '@/lib/tabs';
import { ofThisVersion } from '@/lib/update-view';

/**
 * Состояние обновлений, которое клиент хаба держит в chrome.storage.local.
 * undefined — ещё читаем (или в хранилище состояние прошлой версии: клиент перепишет его через миг);
 * null — клиент ещё не работал (или страница открыта вне расширения).
 */
export function useHubState(): HubState | null | undefined {
  const [state, setState] = useState<HubState | null | undefined>(undefined);

  useEffect(() => {
    if (!inExtension()) {
      setState(null);
      return undefined;
    }
    let alive = true;
    const running = browser.runtime.getManifest().version;
    void readHubState().then(
      (stored) => {
        if (alive) setState((current) => current ?? ofThisVersion(stored, running));
      },
      () => {
        if (alive) setState((current) => current ?? null);
      },
    );
    const stop = watchHubState((next) => setState((current) => ofThisVersion(next, running) ?? current));
    return () => {
      alive = false;
      stop();
    };
  }, []);

  return state;
}
