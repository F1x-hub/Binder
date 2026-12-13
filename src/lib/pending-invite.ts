import { browser } from 'wxt/browser';

const KEY = 'pendingInvite';
/** Дольше вход не идёт: брошенный код не должен держать обновление Binder до перезапуска браузера. */
const SIGN_IN_WINDOW = 15 * 60_000;

type Pending = { code: string; at: number };

function pendingOf(stored: unknown): Pending | null {
  // До 0.2.0 код лежал строкой, без времени
  if (typeof stored === 'string') return stored ? { code: stored, at: 0 } : null;
  if (typeof stored !== 'object' || stored === null) return null;
  const { code, at } = stored as Record<string, unknown>;
  return typeof code === 'string' && code ? { code, at: typeof at === 'number' ? at : 0 } : null;
}

/**
 * Код с экрана входа ждёт конца входа через Google. Лежит в chrome.storage.session:
 * если поп-ап закроется из-за окна согласия, код подхватит вкладка приложения.
 */
export async function rememberInvite(code: string): Promise<void> {
  await browser.storage.session.set({ [KEY]: { code, at: Date.now() } satisfies Pending });
}

/** Забирает отложенный код (один раз). */
export async function takeInvite(): Promise<string | null> {
  const stored: unknown = (await browser.storage.session.get(KEY))[KEY];
  await browser.storage.session.remove(KEY);
  return pendingOf(stored)?.code ?? null;
}

export async function forgetInvite(): Promise<void> {
  await browser.storage.session.remove(KEY);
}

/**
 * Код ждёт входа прямо сейчас. Перезагрузка расширения чистит chrome.storage.session,
 * поэтому, пока вход идёт, Binder не обновляется (src/lib/hub-worker.ts).
 */
export async function inviteIsWaiting(now = Date.now()): Promise<boolean> {
  const pending = pendingOf((await browser.storage.session.get(KEY))[KEY]);
  return pending !== null && now - pending.at < SIGN_IN_WINDOW;
}
