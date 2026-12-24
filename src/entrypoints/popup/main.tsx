import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/theme/fonts.css';
import '@/theme/tokens.css';
import '@/theme/base.css';
import { keepListsFresh } from '@/lib/atlas/refresh';
import { warmUp } from '@/lib/own';
import { startUpdatePage } from '@/lib/update-page';
import { PopupApp } from '@/popup/PopupApp';

const root = document.getElementById('root');
if (!root) throw new Error('В popup/index.html нет #root');

// Открытый поп-ап тоже отвечает клиенту хаба, занят ли он (скан в поп-апе не прерывается обновлением)
startUpdatePage();

// Копии альбома, колод и цен читаются, пока рисуется первый кадр
warmUp();

// Списки карт стареют: новые сеты и номера дочитываются в тихую минуту, раз в сутки
keepListsFresh();

createRoot(root).render(
  <StrictMode>
    <PopupApp />
  </StrictMode>,
);
