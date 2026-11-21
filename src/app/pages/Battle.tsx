import { lazy, Suspense, useMemo } from 'react';
import { useLocation } from 'wouter';
import { usePageTitle } from '@/app/usePageTitle';
import { hasWebGL2 } from '@/battle/scene/webgl';
import { EmptyState } from '@/ui/EmptyState';
import styles from './Battle.module.css';

// Three.js (~500 КБ) грузится только на странице боя, а не со всей вкладкой.
const DemoBattle = lazy(() => import('@/battle/demo/DemoBattle').then((m) => ({ default: m.DemoBattle })));

/**
 * Бой (шаг 6.0 — прототип сцены): демо-партия на подменённых данных, без движка правил
 * и без сети. В навигации раздела нет, страница открывается по адресу `#/battle`.
 */
export function Battle() {
  usePageTitle('Бой');
  const [, navigate] = useLocation();
  const webgl = useMemo(() => hasWebGL2(), []);

  if (!webgl) {
    return (
      <EmptyState
        variant="page"
        tone="error"
        title="Бой не запустится в этом браузере"
        action={
          <button type="button" onClick={() => navigate('/home')}>
            На главную
          </button>
        }
      >
        Стол боя рисуется через WebGL 2, а браузер его не дал. Проверьте, что в настройках Chrome включено «Использовать аппаратное
        ускорение» (chrome://settings/system), и перезапустите браузер.
      </EmptyState>
    );
  }

  return (
    <div className={styles.screen}>
      <Suspense fallback={null}>
        <DemoBattle onExit={() => navigate('/home')} />
      </Suspense>
    </div>
  );
}
