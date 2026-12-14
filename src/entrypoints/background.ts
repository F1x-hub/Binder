import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { interactiveGoogleToken, signInWithGoogleToken } from '@/lib/auth';
import { authErrorMessage } from '@/lib/auth-errors';
import { driveErrorMessage } from '@/lib/drive';
import { startHubClient } from '@/lib/hub-worker';
import { isMessage, type Reply } from '@/lib/messages';
import { connectDrive } from '@/lib/drive-setup';
import { openApp } from '@/lib/tabs';
import { whileBlocking } from '@/lib/update-blockers';

/**
 * Интерактивный вход. Вкладке и открытому поп-апу отдаём токен: в Firebase они входят сами
 * и сразу видят результат. Если поп-ап закрылся, пока браузер показывал окно согласия
 * или входа Google, входим здесь и открываем главную вкладки.
 */
async function handleTokenRequest(fromTab: boolean): Promise<Reply> {
  const token = await interactiveGoogleToken();
  if (fromTab) return { ok: true, token };
  const popups = await browser.runtime.getContexts({ contextTypes: [browser.runtime.ContextType.POPUP] });
  if (popups.length > 0) return { ok: true, token };
  await signInWithGoogleToken(token);
  await openApp('/home');
  return { ok: true };
}

export default defineBackground(() => {
  // Клиент обновлений вешает свои обработчики синхронно, при каждом старте worker
  startHubClient();

  browser.runtime.onMessage.addListener((message, sender, sendResponse: (reply: Reply) => void) => {
    if (!isMessage(message)) return false;
    // drive/connect: окно согласия на Google Drive закрывает поп-ап, поэтому подключает service worker
    const task =
      message.type === 'app/open'
        ? openApp(message.path).then((): Reply => ({ ok: true }))
        : message.type === 'drive/connect'
          ? whileBlocking('sign-in', connectDrive).then((): Reply => ({ ok: true }))
          : // Пока открыто окно согласия Google, Binder не перезагружается на новую версию
            whileBlocking('sign-in', () => handleTokenRequest(Boolean(sender.tab)));
    task.then(sendResponse, (error: unknown) => {
      console.warn('[binder]', error);
      const text =
        message.type === 'auth/token' ? authErrorMessage(error) : message.type === 'drive/connect' ? driveErrorMessage(error) : String(error);
      sendResponse({ ok: false, error: text });
    });
    return true; // ответ придёт асинхронно
  });
});
