import { describe, expect, it } from 'vitest';
import { AuthMessage, authErrorMessage } from '@/lib/auth-errors';

const firebaseError = (code: string) => Object.assign(new Error(`Firebase: Error (${code}).`), { code });

describe('authErrorMessage', () => {
  it('пропускает готовый текст без изменений', () => {
    expect(authErrorMessage(new AuthMessage('Вход отменён.'))).toBe('Вход отменён.');
  });

  it('узнаёт отказ в окне согласия Chrome', () => {
    expect(authErrorMessage(new Error('The user did not approve access.'))).toBe('Вход отменён.');
  });

  it('узнаёт браузер без chrome.identity', () => {
    expect(authErrorMessage(new Error('This API is not supported on Microsoft Edge.'))).toBe(
      'В этом браузере вход через Google не работает. Открой Binder в Chrome или Edge.',
    );
  });

  it('узнаёт окно входа Google, которое не загрузилось', () => {
    expect(authErrorMessage(new Error('Authorization page could not be loaded.'))).toContain(
      'Не открылась страница входа Google',
    );
  });

  it('узнаёт Chrome без аккаунта Google', () => {
    expect(authErrorMessage(new Error('The user is not signed in.'))).toBe(
      'Войди в Chrome своим Google-аккаунтом и попробуй ещё раз.',
    );
  });

  it('узнаёт выключенный вход через Google в Firebase', () => {
    expect(authErrorMessage(firebaseError('auth/operation-not-allowed'))).toBe(
      'Вход через Google не включён в проекте Firebase.',
    );
  });

  it('узнаёт обрыв сети', () => {
    expect(authErrorMessage(firebaseError('auth/network-request-failed'))).toContain('Нет связи');
  });

  it('для остального даёт общий текст с исходной причиной: по ней друг расскажет, что случилось', () => {
    expect(authErrorMessage(new Error('The user turned off browser signin'))).toBe(
      'Не получилось войти (The user turned off browser signin). Попробуй ещё раз.',
    );
    expect(authErrorMessage(firebaseError('auth/internal-error'))).toBe(
      'Не получилось войти (auth/internal-error). Попробуй ещё раз.',
    );
    expect(authErrorMessage(new Error(''))).toBe('Не получилось войти. Попробуй ещё раз.');
    expect(authErrorMessage(new Error('x'.repeat(500))).length).toBeLessThan(220);
  });
});
