import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/theme/fonts.css';
import '@/theme/tokens.css';
import '@/theme/base.css';
import { startUpdatePage } from '@/lib/update-page';
import { PopupApp } from '@/popup/PopupApp';

const root = document.getElementById('root');
if (!root) throw new Error('В popup/index.html нет #root');

// Открытый поп-ап тоже отвечает клиенту хаба, занят ли он (скан в поп-апе не прерывается обновлением)
startUpdatePage();

createRoot(root).render(
  <StrictMode>
    <PopupApp />
  </StrictMode>,
);
