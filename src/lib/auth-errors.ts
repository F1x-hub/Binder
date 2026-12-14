/** Ошибка, текст которой уже можно показать человеку. */
export class AuthMessage extends Error {
  override name = 'AuthMessage';
}

/** Сколько символов исходной ошибки показывать в общем тексте: по нему участник расскажет, что случилось. */
const DETAIL_LIMIT = 160;

/** Понятный текст для ошибок chrome.identity, окна входа Google и Firebase Auth. */
export function authErrorMessage(error: unknown): string {
  if (error instanceof AuthMessage) return error.message;
  const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
  const text = error instanceof Error ? error.message : String(error);

  if (/not supported|unsupported/i.test(text)) return 'В этом браузере вход через Google не работает. Открой Binder в Chrome или Edge.';
  // Окно согласия Chrome или окно входа Google закрыли (Chrome и Edge отвечают одинаково)
  if (/did not approve|cancel|denied/i.test(text)) return 'Вход отменён.';
  if (/authorization page could not be loaded/i.test(text)) {
    return 'Не открылась страница входа Google. Проверь интернет и попробуй ещё раз.';
  }
  if (/not signed in/i.test(text)) return 'Войди в Chrome своим Google-аккаунтом и попробуй ещё раз.';
  if (code === 'auth/operation-not-allowed') return 'Вход через Google не включён в проекте Firebase.';
  if (code === 'auth/network-request-failed' || /network|failed to fetch/i.test(text)) {
    return 'Нет связи с сервером. Проверь интернет и попробуй ещё раз.';
  }
  if (code === 'auth/invalid-credential') return 'Google не подтвердил вход. Попробуй ещё раз.';
  const detail = (code || text).trim().slice(0, DETAIL_LIMIT);
  return detail ? `Не получилось войти (${detail}). Попробуй ещё раз.` : 'Не получилось войти. Попробуй ещё раз.';
}
