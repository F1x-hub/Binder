import { lazy, Suspense, useMemo, useState } from 'react';
import { useLocation } from 'wouter';
import { usePageTitle } from '@/app/usePageTitle';
import { hasWebGL2 } from '@/battle/scene/webgl';
import { EmptyState } from '@/ui/EmptyState';
import styles from './Battle.module.css';

// Three.js (~500 КБ) грузится только на странице боя, а не со всей вкладкой.
const DemoBattle = lazy(() => import('@/battle/demo/DemoBattle').then((m) => ({ default: m.DemoBattle })));
const PlayPage = lazy(() => import('@/battle/play/PlayPage').then((m) => ({ default: m.PlayPage })));

/**
 * Бой: пробная партия на движке правил с двумя тестовыми колодами (против бота или за
 * обоих) и демо по сценарию (`app.html?demo#/battle`). В навигации раздела нет, страница
 * открывается по адресу `#/battle`.
 */
export function Battle() {
  usePageTitle('Бой');
  const [, navigate] = useLocation();
  const webgl = useMemo(() => hasWebGL2(), []);
  // Демо — по параметру ?demo в адресе (до #). Маршрут вкладки от него не меняется, поэтому
  // переключение хранится в состоянии, а адрес только обновляется (для перезагрузки).
  const [demo, setDemo] = useState(() => new URLSearchParams(window.location.search).has('demo'));
  const showDemo = (on: boolean) => {
    setDemo(on);
    navigate(on ? '/battle?demo' : '/battle?', { replace: true });
  };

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
        {demo ? (
          <DemoBattle onExit={() => showDemo(false)} />
        ) : (
          <PlayPage onDemo={() => showDemo(true)} onExit={() => navigate('/home?')} />
        )}
      </Suspense>
    </div>
  );
}
