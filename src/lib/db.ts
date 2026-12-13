import { getFirestore, type Firestore } from 'firebase/firestore';
import { firebaseApp } from '@/lib/firebase';

/**
 * База Firestore `(default)`. Что кому можно, решают firestore.rules.
 * Отдельный модуль: Firestore регистрирует себя при импорте и не вырезается из сборки,
 * а service worker базу не использует и тянуть её не должен.
 */
let started = false;

export function binderDb(): Firestore {
  started = true;
  return getFirestore(firebaseApp());
}

/** База на этой странице уже открывалась: только тогда у неё могут быть незаписанные изменения. */
export function dbStarted(): boolean {
  return started;
}
