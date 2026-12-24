import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/theme/fonts.css';
import '@/theme/tokens.css';
import '@/theme/base.css';
import { AppShell } from '@/app/AppShell';
import { keepScroll } from '@/app/scroll';
import { keepListsFresh } from '@/lib/atlas/refresh';
import { sweepCache } from '@/lib/kv-cache';
import { warmUp } from '@/lib/own';
import { startUpdatePage } from '@/lib/update-page';
import { restoreLibraryState } from '@/lib/update-restore';

const root = document.getElementById('root');
if (!root) throw new Error('В app/index.html нет #root');

// Вкладка участвует в обновлениях: говорит клиенту хаба, чем занята, и где она открыта
startUpdatePage({ appTab: true });

// Копии альбома, колод и цен читаются, пока рисуется первый кадр
warmUp();

keepScroll();

// Списки карт стареют: новые сеты и номера дочитываются в тихую минуту, раз в сутки
keepListsFresh();

// Старые записи кэша убираются потом, когда страница уже открылась
setTimeout(() => void sweepCache().catch(() => undefined), 15_000);

// После обновления вкладка открывается там же: фильтры альбома возвращаются до первой отрисовки
void restoreLibraryState().finally(() => {
  createRoot(root).render(
    <StrictMode>
      <AppShell />
    </StrictMode>,
  );
});
