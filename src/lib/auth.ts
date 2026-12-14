import { GoogleAuthProvider, signInWithCredential, signOut } from 'firebase/auth/web-extension';
import { browser } from 'wxt/browser';
import { AuthMessage } from '@/lib/auth-errors';
import { binderAuth } from '@/lib/firebase';
import { forgetDriveToken } from '@/lib/drive-setup';
import { interactiveToken, isGoogleChrome, randomState, tokenFromRedirect, webAuthUrl } from '@/lib/google-sign-in';
import { send } from '@/lib/messages';

type UserAgentData = { brands?: { brand: string }[] };

/** Google Chrome, где есть chrome.identity.getAuthToken (в других браузерах его нет или он не работает). */
function chromeAccountAvailable(): boolean {
  const data = (navigator as Navigator & { userAgentData?: UserAgentData }).userAgentData;
  return isGoogleChrome(data?.brands) && typeof browser.identity?.getAuthToken === 'function';
}

/** Токен из аккаунта профиля Chrome. С interactive: true Chrome может показать окно согласия. */
async function chromeToken(interactive: boolean): Promise<string> {
  const result = await browser.identity.getAuthToken({ interactive });
  if (!result.token) throw new Error('chrome.identity не вернул токен');
  return result.token;
}

/** Токен через обычное окно входа Google (src/lib/google-sign-in.ts): работает и не в Chrome. */
async function webToken(): Promise<string> {
  const identity = browser.identity;
  if (typeof identity?.launchWebAuthFlow !== 'function') {
    throw new AuthMessage('В этом браузере расширения не могут входить через Google. Открой Binder в Chrome или Edge.');
  }
  const state = randomState();
  const responseUrl = await identity.launchWebAuthFlow({ url: webAuthUrl(identity.getRedirectURL(), state), interactive: true });
  if (!responseUrl) throw new AuthMessage('Вход отменён.');
  return tokenFromRedirect(responseUrl, state);
}

/**
 * Интерактивный токен Google. Окна согласия и входа забирают фокус и закрывают поп-ап,
 * поэтому так вызывает только service worker.
 */
export function interactiveGoogleToken(): Promise<string> {
  return interactiveToken({
    chromeAccount: chromeAccountAvailable(),
    chromeToken,
    webToken,
    onChromeFallback: (error) => console.info('[binder] вход через окно Google, аккаунт Chrome не подошёл:', error),
  });
}

/** Вход в Firebase по токену Google. */
export async function signInWithGoogleToken(token: string): Promise<void> {
  await signInWithCredential(binderAuth(), GoogleAuthProvider.credential(null, token));
}

/**
 * Вход из поп-апа или вкладки. Токен получает service worker: окно согласия забирает фокус,
 * поп-ап от этого закрывается и сам дождаться ответа не может.
 */
export async function signInWithGoogle(): Promise<void> {
  const reply = await send({ type: 'auth/token' });
  if (!reply.ok) throw new AuthMessage(reply.error);
  // Без токена ответ приходит, когда service worker уже вошёл сам
  if (reply.token) await signInWithGoogleToken(reply.token);
}

/** Сбросить токен аккаунта Chrome в кэше: следующий вход пройдёт без окна согласия. Не в Chrome — нечего сбрасывать. */
async function forgetChromeToken(): Promise<void> {
  if (typeof browser.identity?.getAuthToken !== 'function') return;
  const cached = await browser.identity.getAuthToken({ interactive: false });
  if (cached.token) await browser.identity.removeCachedAuthToken({ token: cached.token });
}

/** Выход из Binder. Токен окна входа Google нигде не хранится: Firebase держит свою сессию. */
export async function signOutOfBinder(): Promise<void> {
  await forgetChromeToken().catch(() => undefined);
  await forgetDriveToken().catch(() => undefined);
  await signOut(binderAuth());
}
