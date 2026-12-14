import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, type DocumentData, type Firestore } from 'firebase/firestore';
import type { RecognizeError } from '@/lib/deepseek';

/**
 * Ключ DeepSeek клуба: документ config/deepseek = {key, updatedAt, updatedBy}, один на всех.
 * Читают все участники (запросы к DeepSeek идут из их браузеров, поэтому ключ виден любому
 * участнику в DevTools), меняет и удаляет только админ на своей странице (src/app/pages/AdminPage.tsx).
 * Своего ключа у участника больше нет: прежний личный ключ из chrome.storage.local админ может
 * перенести сюда (loadLegacyDeepseekKey в src/lib/deepseek.ts).
 */

/** Тот же шаблон, что в firestore.rules: ключи DeepSeek вида sk-… */
export function validDeepseekKeyText(value: string): boolean {
  return /^[A-Za-z0-9_-]{8,200}$/.test(value);
}

export function deepseekConfigRef(db: Firestore) {
  return doc(db, 'config', 'deepseek');
}

/** Ключ из документа; нет документа или он битый — пустая строка. */
export function deepseekKeyFrom(data: DocumentData | undefined): string {
  const key: unknown = data?.key;
  return typeof key === 'string' && validDeepseekKeyText(key) ? key : '';
}

const TTL = 5 * 60_000;
let cached: { at: number; key: Promise<string> } | null = null;

/**
 * Ключ для запросов: одно чтение Firestore на страницу раз в пять минут. Ключа нет — пустая
 * строка (сканер и оценка состояния говорят, что ключ добавляет админ). Без связи или без
 * доступа — ошибка: это не «ключа нет», и в кэш она не идёт.
 */
export function clubDeepseekKey(db: Firestore, now = Date.now()): Promise<string> {
  if (cached && now - cached.at < TTL) return cached.key;
  const key = getDoc(deepseekConfigRef(db)).then((snapshot) => deepseekKeyFrom(snapshot.data()));
  key.catch(() => {
    if (cached?.key === key) cached = null;
  });
  cached = { at: now, key };
  return key;
}

/** Ключ не подошёл или его сменили: следующий запрос прочитает документ заново. */
export function forgetClubDeepseekKey(): void {
  cached = null;
}

export async function saveClubDeepseekKey(db: Firestore, uid: string, key: string): Promise<void> {
  const clean = key.trim();
  await setDoc(deepseekConfigRef(db), { key: clean, updatedAt: serverTimestamp(), updatedBy: uid });
  cached = { at: Date.now(), key: Promise.resolve(clean) };
}

export async function removeClubDeepseekKey(db: Firestore): Promise<void> {
  await deleteDoc(deepseekConfigRef(db));
  cached = { at: Date.now(), key: Promise.resolve('') };
}

/**
 * Ключ не подошёл: следующий запрос перечитает документ (админ мог уже заменить ключ).
 * По полю, а не instanceof: модуль не тянет за собой src/lib/deepseek.ts с подсказками модели.
 */
export function noteDeepseekFailure(failure: unknown): void {
  if ((failure as Partial<RecognizeError> | null)?.reason === 'invalid-key') forgetClubDeepseekKey();
}
