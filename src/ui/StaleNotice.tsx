import { useOwned } from '@/lib/collection-state';
import { Button } from '@/ui/Button';
import { cx } from '@/ui/cx';
import styles from './StaleNotice.module.css';

/**
 * Свежий альбом не пришёл, и на экране тот, что был в прошлый раз: почему и «Обновить».
 * Появится связь — Firestore пришлёт альбом сам, и полоса исчезнет.
 * В поп-апе это полоса под шапкой, и от причины остаётся первая фраза: места мало.
 */
export function StaleNotice({ popup = false }: { popup?: boolean }) {
  const { stale, retry } = useOwned();
  if (!stale) return null;
  const reason = popup ? stale.slice(0, stale.indexOf('.') + 1) : stale;
  return (
    <div className={cx(styles.notice, popup && styles.strip)} role="alert">
      <p className={styles.text}>{reason} Показан альбом с прошлого раза, менять его пока нельзя.</p>
      <Button variant="link" onClick={retry}>
        Обновить
      </Button>
    </div>
  );
}
