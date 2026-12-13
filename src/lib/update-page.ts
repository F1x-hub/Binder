import { waitForPendingWrites } from 'firebase/firestore';
import { binderDb, dbStarted } from '@/lib/db';
import { reportBusyReasons, type BusyReason } from '@/lib/hub-client';
import { inExtension } from '@/lib/tabs';
import { blockerReason, heldBlockers } from '@/lib/update-blockers';
import { answerSnapshots } from '@/lib/update-restore';

/** Сколько страница ждёт, пока Firestore допишет изменения, прежде чем сказать «занята». */
const WRITES_WAIT = 10_000;
/** Без сети запись не дойдёт: долго ждать незачем. */
const WRITES_WAIT_OFFLINE = 1_000;
/** Не чаще: страница не должна перезагружаться по кругу, если кусок не грузится по другой причине. */
const RELOAD_GAP = 30_000;
const RELOAD_KEY = 'binder:chunk-reload';

/**
 * Есть изменения, которые Firestore ещё не записал. Кэш у него в памяти (`getFirestore()`),
 * перезагрузка расширения их потеряет. Не дождались или нет сети — причина подождать.
 */
export async function hasUnsavedWrites(
  wait: () => Promise<void> = () => waitForPendingWrites(binderDb()),
  online: boolean = navigator.onLine,
  limit: number = online ? WRITES_WAIT : WRITES_WAIT_OFFLINE,
): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(true), limit);
  });
  try {
    // Отказ (например, сменился пользователь) — тоже «не знаем»: страница, которая не может сказать, занята
    return await Promise.race([wait().then(() => false, () => true), late]);
  } finally {
    clearTimeout(timer);
  }
}

async function pageReasons(): Promise<BusyReason[]> {
  const reasons = heldBlockers();
  if (dbStarted() && (await hasUnsavedWrites())) reasons.push(blockerReason('unsaved-writes'));
  return reasons;
}

/** Кусок кода не загрузился: файлы в папке уже от новой версии. Страница перезагружается сразу. */
function reloadOnStaleChunks(): void {
  window.addEventListener('vite:preloadError', (event) => {
    let last = 0;
    try {
      last = Number(sessionStorage.getItem(RELOAD_KEY)) || 0;
    } catch {
      // Без хранилища перезагрузимся один раз и не узнаем об этом: хуже не станет
    }
    if (Date.now() - last < RELOAD_GAP) return;
    event.preventDefault();
    try {
      sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    } catch {
      // см. выше
    }
    window.location.reload();
  });
}

/**
 * Страница расширения (поп-ап или вкладка) включается в обновления: отвечает клиенту хаба,
 * чем занята, и переживает замену файлов. `appTab` — вкладка приложения: она ещё отвечает,
 * где находится, чтобы после обновления открыться там же.
 */
export function startUpdatePage({ appTab = false }: { appTab?: boolean } = {}): void {
  reloadOnStaleChunks();
  // Вне расширения (статический предпросмотр сборки) клиента хаба нет
  if (!inExtension()) return;
  reportBusyReasons(pageReasons);
  if (appTab) answerSnapshots();
}
