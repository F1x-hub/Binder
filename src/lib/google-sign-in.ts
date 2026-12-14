import { AuthMessage } from '@/lib/auth-errors';

/**
 * Как получить токен Google для входа, без браузерных API: их подставляет src/lib/auth.ts.
 *
 * В Google Chrome токен даёт chrome.identity.getAuthToken из аккаунта профиля Chrome
 * (OAuth-клиент типа Chrome Extension, oauth2 в wxt.config.ts). В Edge, Brave, Яндекс Браузере
 * и других этого метода нет, а в Chrome без входа в профиль он требует войти в сам браузер.
 * Тогда открывается обычное окно входа Google: chrome.identity.launchWebAuthFlow
 * с Web-клиентом проекта binder-54fb1, токен приходит в адресе возврата
 * https://{ID расширения}.chromiumapp.org/. Этот адрес должен стоять в Authorized redirect URIs
 * Web-клиента в Google Cloud, иначе Google ответит redirect_uri_mismatch.
 */

/** Web-клиент OAuth проекта binder-54fb1 (его создал Firebase, им входит и обработчик Firebase). */
export const GOOGLE_WEB_CLIENT_ID = '934060415328-45ck80crmlp5gonftjj8anc088lb1d8c.apps.googleusercontent.com';

/** Те же разрешения, что в oauth2.scopes манифеста (wxt.config.ts): имя, фото и почта. */
export const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
];

const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';

/** Это Google Chrome, а не другой браузер на Chromium: getAuthToken есть только в нём. */
export function isGoogleChrome(brands: readonly { brand: string }[] | undefined): boolean {
  return Boolean(brands?.some((item) => item.brand === 'Google Chrome'));
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Аккаунт Chrome есть, но разрешения Binder ещё не дали: нужно окно согласия Chrome. */
export function needsChromeConsent(error: unknown): boolean {
  return /not granted|revoked/i.test(errorText(error));
}

/** Адрес окна входа Google: неявный поток, токен вернётся во фрагменте адреса возврата. */
export function webAuthUrl(redirectUri: string, state: string): string {
  const url = new URL(AUTH_ENDPOINT);
  url.search = new URLSearchParams({
    client_id: GOOGLE_WEB_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: 'token',
    scope: GOOGLE_SCOPES.join(' '),
    // Аккаунт выбирает человек: в браузере может быть вход в несколько аккаунтов Google
    prompt: 'select_account',
    state,
  }).toString();
  return url.toString();
}

/** Токен из адреса возврата; отказ Google и чужой state — понятная ошибка. */
export function tokenFromRedirect(responseUrl: string, state: string): string {
  const url = new URL(responseUrl);
  const params = new URLSearchParams(url.hash.replace(/^#/, '') || url.search.replace(/^\?/, ''));
  const error = params.get('error');
  if (error === 'access_denied') throw new AuthMessage('Вход отменён.');
  if (error) throw new AuthMessage(`Google не дал войти (${error}). Попробуй ещё раз.`);
  if (params.get('state') !== state) throw new AuthMessage('Google вернул чужой ответ. Попробуй войти ещё раз.');
  const token = params.get('access_token');
  if (!token) throw new AuthMessage('Google не вернул токен. Попробуй войти ещё раз.');
  return token;
}

/** Случайная строка для state: ответ окна входа должен прийти на этот самый запрос. */
export function randomState(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export type TokenSources = {
  /** Google Chrome с chrome.identity.getAuthToken */
  chromeAccount: boolean;
  chromeToken: (interactive: boolean) => Promise<string>;
  webToken: () => Promise<string>;
  /** Почему не вышло через аккаунт Chrome: для console, человеку это не показывается */
  onChromeFallback?: (error: unknown) => void;
};

/**
 * Интерактивный вход. В Chrome сначала аккаунт профиля без окна: так входит владелец, и если
 * разрешение уже дано, окна нет совсем. Аккаунт есть, а разрешения нет — окно согласия Chrome.
 * Нет входа в профиль, вход в браузер выключен, метод не работает — окно входа Google.
 * В остальных браузерах сразу окно входа Google.
 */
export async function interactiveToken(sources: TokenSources): Promise<string> {
  if (sources.chromeAccount) {
    try {
      return await sources.chromeToken(false);
    } catch (error) {
      if (needsChromeConsent(error)) return sources.chromeToken(true);
      sources.onChromeFallback?.(error);
    }
  }
  return sources.webToken();
}
