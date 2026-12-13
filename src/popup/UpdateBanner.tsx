import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { sendHubCommand } from '@/lib/hub-client';
import { inExtension } from '@/lib/tabs';
import { HUB_BANNER_PAUSE, updateBanner, type UpdateBanner as Banner } from '@/lib/update-view';
import { useHubState } from '@/lib/useHubState';
import { CloseIcon } from '@/ui/Icons';
import styles from './UpdateBanner.module.css';

/** До какого времени закрыт баннер «хаба нет» (chrome.storage.local). */
const HIDDEN_KEY = 'hubBannerHiddenUntil';

async function loadHiddenUntil(): Promise<number> {
  if (!inExtension()) return 0;
  const stored: unknown = (await browser.storage.local.get(HIDDEN_KEY))[HIDDEN_KEY];
  return typeof stored === 'number' ? stored : 0;
}

/**
 * Полоса под шапкой главной поп-апа. Видна, только когда нужно действие человека (хаба нет,
 * Chrome грузит другую папку, обновление прервалось), и один раз после обновления.
 * Нажатие ведёт в настройки, к разделу «Обновления».
 */
export function UpdateBanner({ onOpenSettings }: { onOpenSettings: () => void }) {
  const state = useHubState();
  const [hiddenUntil, setHiddenUntil] = useState<number | null>(null);
  /** «Binder обновлён до …» живёт, пока открыт этот поп-ап: клиенту сразу говорим, что показали */
  const [updated, setUpdated] = useState<Banner | null>(null);

  useEffect(() => {
    let alive = true;
    void loadHiddenUntil().then(
      (until) => alive && setHiddenUntil(until),
      () => alive && setHiddenUntil(0),
    );
    return () => {
      alive = false;
    };
  }, []);

  const current = hiddenUntil === null ? null : updateBanner(state ?? null, hiddenUntil);

  useEffect(() => {
    if (current?.kind !== 'updated' || updated) return;
    setUpdated(current);
    void sendHubCommand({ command: 'dismissLastUpdate' }).catch(() => undefined);
  }, [current, updated]);

  const banner = updated ?? current;
  if (!banner) return null;

  const dismiss = () => {
    if (banner.dismiss === 'last-update') {
      setUpdated(null);
      return;
    }
    const until = Date.now() + HUB_BANNER_PAUSE;
    setHiddenUntil(until);
    if (inExtension()) void browser.storage.local.set({ [HIDDEN_KEY]: until }).catch(() => undefined);
  };

  return (
    <div className={styles.banner} data-kind={banner.kind} role="status">
      {banner.kind === 'updated' ? (
        <span className={styles.text}>{banner.text}</span>
      ) : (
        <button type="button" className={styles.open} onClick={onOpenSettings}>
          <span className={styles.text}>{banner.text}</span>
          <span className={styles.more}>Открыть настройки</span>
        </button>
      )}
      {banner.dismiss && (
        <button type="button" className={styles.close} aria-label="Закрыть" onClick={dismiss}>
          <CloseIcon size={18} />
        </button>
      )}
    </div>
  );
}
