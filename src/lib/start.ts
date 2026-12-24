import { CATALOG_LANGUAGES, type TcgdexLanguage } from '@/lib/languages';

/** Вошедший человек: всё, что нужно экранам. */
export type SessionUser = { uid: string; email: string | null; displayName: string | null; photoURL: string | null };

/**
 * Что было известно в прошлый раз: кто вошёл, его документ участника и языки карт альбома. По этой записи
 * поп-ап и вкладка рисуют клуб с первого кадра, а Firebase тем временем восстанавливает вход и сверяет.
 * Это не пропуск: данные других участников отдаёт только сервер, а свой альбом и так лежит в этом браузере.
 */
export type StartRecord = { user: SessionUser; member?: Record<string, unknown>; langs?: TcgdexLanguage[] };

/** localStorage: он читается сразу, до первого кадра, и общий у поп-апа и вкладки. */
const KEY = 'binder:start';

const textOrNull = (value: unknown) => (typeof value === 'string' ? value : null);

export function parseStart(value: unknown): StartRecord | null {
  const { user, member, langs } = (value ?? {}) as { user?: Partial<SessionUser>; member?: unknown; langs?: unknown };
  if (typeof user?.uid !== 'string' || !user.uid) return null;
  return {
    user: { uid: user.uid, email: textOrNull(user.email), displayName: textOrNull(user.displayName), photoURL: textOrNull(user.photoURL) },
    ...(typeof member === 'object' && member !== null ? { member: member as Record<string, unknown> } : {}),
    ...(Array.isArray(langs) ? { langs: CATALOG_LANGUAGES.filter((lang) => langs.includes(lang)) } : {}),
  };
}

export function startRecord(): StartRecord | null {
  try {
    return parseStart(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return null;
  }
}

function write(record: StartRecord): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(record));
  } catch {
    // Без записи страница просто дождётся Firebase, как в первый раз
  }
}

/** Вошёл человек. Вошёл другой — сведения о прежнем не остаются. */
export function rememberUser(user: SessionUser): void {
  const before = startRecord();
  write({ ...(before?.user.uid === user.uid ? before : {}), user });
}

/** Дополняет запись того же человека; undefined убирает поле. */
export function patchStart(uid: string, part: Partial<Omit<StartRecord, 'user'>>): void {
  const before = startRecord();
  if (before?.user.uid === uid) write({ ...before, ...part });
}

export function forgetStart(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Нет хранилища — нечего и стирать
  }
}
