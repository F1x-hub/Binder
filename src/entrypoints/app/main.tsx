import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/theme/fonts.css';
import '@/theme/tokens.css';
import '@/theme/base.css';
import { AppShell } from '@/app/AppShell';
import { startUpdatePage } from '@/lib/update-page';
import { restoreLibraryState } from '@/lib/update-restore';

const root = document.getElementById('root');
if (!root) throw new Error('В app/index.html нет #root');

// Вкладка участвует в обновлениях: говорит клиенту хаба, чем занята, и где она открыта
startUpdatePage({ appTab: true });

// После обновления вкладка открывается там же: фильтры альбома возвращаются до первой отрисовки
void restoreLibraryState().finally(() => {
  createRoot(root).render(
    <StrictMode>
      <AppShell />
    </StrictMode>,
  );
});
