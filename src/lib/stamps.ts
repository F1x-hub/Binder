import { Timestamp } from 'firebase/firestore';

type StampLike = { seconds: number; nanoseconds: number };
type Packed = { at: [seconds: number, nanoseconds: number] };

const isStamp = (value: unknown): value is StampLike =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Partial<StampLike>).seconds === 'number' &&
  typeof (value as Partial<StampLike>).nanoseconds === 'number';

const isPacked = (value: unknown): value is Packed => {
  const at = typeof value === 'object' && value !== null ? (value as Partial<Packed>).at : null;
  return Array.isArray(at) && at.length === 2 && at.every((part) => Number.isInteger(part) && part >= 0);
};

/** Документ для хранения в браузере: отметки времени Firestore ни IndexedDB, ни JSON не переживают. */
export function packDoc(doc: object): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(doc).map(([key, value]) => [key, isStamp(value) ? { at: [value.seconds, value.nanoseconds] } : value]),
  );
}

/** Обратно: документ, как будто его только что прочитали из Firestore. */
export function unpackDoc(doc: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(doc).map(([key, value]) => [key, isPacked(value) ? new Timestamp(...value.at) : value]));
}
