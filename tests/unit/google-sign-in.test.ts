import { describe, expect, it, vi } from 'vitest';
import { AuthMessage } from '@/lib/auth-errors';
import {
  GOOGLE_SCOPES,
  GOOGLE_WEB_CLIENT_ID,
  interactiveToken,
  isGoogleChrome,
  needsChromeConsent,
  randomState,
  tokenFromRedirect,
  webAuthUrl,
} from '@/lib/google-sign-in';

const REDIRECT = 'https://gjbcclblodnhenbfjgfbbjhdmmmpenfh.chromiumapp.org/';

describe('isGoogleChrome', () => {
  it('узнаёт Google Chrome по брендам', () => {
    expect(isGoogleChrome([{ brand: 'Chromium' }, { brand: 'Google Chrome' }, { brand: 'Not_A Brand' }])).toBe(true);
  });

  it('Edge, Яндекс Браузер, Opera и Brave — не Chrome', () => {
    expect(isGoogleChrome([{ brand: 'Chromium' }, { brand: 'Microsoft Edge' }])).toBe(false);
    expect(isGoogleChrome([{ brand: 'Chromium' }, { brand: 'YaBrowser' }])).toBe(false);
    expect(isGoogleChrome([{ brand: 'Chromium' }, { brand: 'Opera' }])).toBe(false);
    expect(isGoogleChrome([{ brand: 'Chromium' }, { brand: 'Brave' }])).toBe(false);
    expect(isGoogleChrome(undefined)).toBe(false);
  });
});

describe('needsChromeConsent', () => {
  it('аккаунт Chrome есть, разрешения нет', () => {
    expect(needsChromeConsent(new Error('OAuth2 not granted or revoked.'))).toBe(true);
  });

  it('нет входа в профиль или вход выключен — это не про согласие', () => {
    expect(needsChromeConsent(new Error('The user is not signed in.'))).toBe(false);
    expect(needsChromeConsent(new Error('The user turned off browser signin'))).toBe(false);
  });
});

describe('webAuthUrl', () => {
  it('просит токен Web-клиента с выбором аккаунта и возвратом в расширение', () => {
    const url = new URL(webAuthUrl(REDIRECT, 'abc'));
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('client_id')).toBe(GOOGLE_WEB_CLIENT_ID);
    expect(url.searchParams.get('redirect_uri')).toBe(REDIRECT);
    expect(url.searchParams.get('response_type')).toBe('token');
    expect(url.searchParams.get('scope')).toBe(GOOGLE_SCOPES.join(' '));
    expect(url.searchParams.get('prompt')).toBe('select_account');
    expect(url.searchParams.get('state')).toBe('abc');
  });
});

describe('tokenFromRedirect', () => {
  it('берёт токен из фрагмента адреса возврата', () => {
    const url = `${REDIRECT}#state=abc&access_token=ya29.token&token_type=Bearer&expires_in=3599`;
    expect(tokenFromRedirect(url, 'abc')).toBe('ya29.token');
  });

  it('отказ в окне Google — «Вход отменён.»', () => {
    expect(() => tokenFromRedirect(`${REDIRECT}#error=access_denied&state=abc`, 'abc')).toThrow(
      new AuthMessage('Вход отменён.'),
    );
  });

  it('другая ошибка Google называет её код', () => {
    expect(() => tokenFromRedirect(`${REDIRECT}?error=invalid_scope&state=abc`, 'abc')).toThrow(/invalid_scope/);
  });

  it('чужой state не принимается', () => {
    expect(() => tokenFromRedirect(`${REDIRECT}#state=xyz&access_token=t`, 'abc')).toThrow(/чужой ответ/);
  });

  it('без токена — понятная ошибка', () => {
    expect(() => tokenFromRedirect(`${REDIRECT}#state=abc`, 'abc')).toThrow(/не вернул токен/);
  });
});

describe('randomState', () => {
  it('32 шестнадцатеричных символа, каждый раз новый', () => {
    const a = randomState();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(randomState()).not.toBe(a);
  });
});

describe('interactiveToken', () => {
  const sources = (overrides: Partial<Parameters<typeof interactiveToken>[0]> = {}) => ({
    chromeAccount: true,
    chromeToken: vi.fn(async () => 'chrome-token'),
    webToken: vi.fn(async () => 'web-token'),
    ...overrides,
  });

  it('в Chrome с разрешением — токен аккаунта без окна', async () => {
    const s = sources();
    await expect(interactiveToken(s)).resolves.toBe('chrome-token');
    expect(s.chromeToken).toHaveBeenCalledExactlyOnceWith(false);
    expect(s.webToken).not.toHaveBeenCalled();
  });

  it('в Chrome без разрешения — окно согласия Chrome', async () => {
    const chromeToken = vi.fn(async (interactive: boolean) => {
      if (!interactive) throw new Error('OAuth2 not granted or revoked.');
      return 'consented';
    });
    const s = sources({ chromeToken });
    await expect(interactiveToken(s)).resolves.toBe('consented');
    expect(chromeToken.mock.calls).toEqual([[false], [true]]);
    expect(s.webToken).not.toHaveBeenCalled();
  });

  it('отказ в окне согласия Chrome не открывает второе окно', async () => {
    const chromeToken = vi.fn(async (interactive: boolean) => {
      throw new Error(interactive ? 'The user did not approve access.' : 'OAuth2 not granted or revoked.');
    });
    const s = sources({ chromeToken });
    await expect(interactiveToken(s)).rejects.toThrow('did not approve');
    expect(s.webToken).not.toHaveBeenCalled();
  });

  it('Chrome без входа в профиль — окно входа Google, а не просьба войти в браузер', async () => {
    const onChromeFallback = vi.fn();
    const s = sources({
      chromeToken: vi.fn(async () => {
        throw new Error('The user is not signed in.');
      }),
      onChromeFallback,
    });
    await expect(interactiveToken(s)).resolves.toBe('web-token');
    expect(s.chromeToken).toHaveBeenCalledExactlyOnceWith(false);
    expect(onChromeFallback).toHaveBeenCalledOnce();
  });

  it('другой браузер — сразу окно входа Google', async () => {
    const s = sources({ chromeAccount: false });
    await expect(interactiveToken(s)).resolves.toBe('web-token');
    expect(s.chromeToken).not.toHaveBeenCalled();
  });
});
