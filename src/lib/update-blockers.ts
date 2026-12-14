import type { BusyReason } from '@/lib/hub-client';

/**
 * Что нельзя прерывать перезагрузкой расширения. Автообновление ждёт, пока причин нет;
 * ручное «Обновить» показывает их и спрашивает. Страницы и service worker держат причины
 * здесь (`holdUpdates`, в React — `useUpdateBlocker`), клиент хаба спрашивает их дважды:
 * перед заменой папки и прямо перед перезагрузкой.
 */
export type BlockerId =
  | 'scan'
  | 'grading'
  | 'profile'
  | 'showcase'
  | 'battle'
  | 'admin-key'
  | 'sign-in'
  | 'drive-upload'
  | 'unsaved-writes';

/** Подписи причин: ими заканчивается фраза «Обновление подождёт: …». */
const LABELS: Record<BlockerId, string> = {
  scan: 'в сканере есть карты, которые ещё не добавлены в альбом',
  grading: 'открыта оценка состояния карты',
  profile: 'профиль изменён и не сохранён',
  showcase: 'витрина изменена и не сохранена',
  battle: 'идёт партия',
  'admin-key': 'в форме ключа на странице «Админ» есть несохранённый текст',
  'sign-in': 'идёт вход через Google',
  'drive-upload': 'фото загружаются в Google Drive',
  'unsaved-writes': 'изменения ещё не записаны в облако',
};

/** Причины самого клиента: открытая страница не ответила или не смогла ответить. */
const CLIENT_LABELS: Record<string, string> = {
  'page-silent': 'открытая страница Binder не отвечает',
  'busy-check-failed': 'страница Binder не смогла сказать, занята ли она',
};

let nextHold = 0;
const held = new Map<number, BlockerId>();

/** Держит причину, пока не вызвана возвращённая функция. */
export function holdUpdates(id: BlockerId): () => void {
  nextHold += 1;
  const key = nextHold;
  held.set(key, id);
  return () => {
    held.delete(key);
  };
}

export function blockerReason(id: BlockerId): BusyReason {
  return { id, label: LABELS[id] };
}

/** Причины этого контекста (страницы или service worker), без повторов. */
export function heldBlockers(): BusyReason[] {
  return [...new Set(held.values())].map(blockerReason);
}

/** Держит причину, пока идёт задача. */
export async function whileBlocking<T>(id: BlockerId, task: () => Promise<T>): Promise<T> {
  const release = holdUpdates(id);
  try {
    return await task();
  } finally {
    release();
  }
}

/** Текст причины для человека: свои подписи, подпись от клиента или сам идентификатор. */
export function blockerLabel(reason: BusyReason): string {
  return LABELS[reason.id as BlockerId] ?? CLIENT_LABELS[reason.id] ?? reason.label ?? reason.id;
}

/** «в сканере есть карты…; идёт партия» */
export function blockersText(reasons: readonly BusyReason[]): string {
  return [...new Set(reasons.map(blockerLabel))].join('; ');
}
