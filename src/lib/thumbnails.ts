import { storeDelete, storeGetMany, storePut } from '@/lib/kv-cache';
import { photoUrl, readMyPhotos, removeMyPhoto, syncMyPhotos, watchMyPhotos } from '@/lib/my-photos';
import { Signal } from '@/lib/signal';

/**
 * Обложки карт из фото. Два вида:
 * - вырезка 300 px для карт, у которых в базе нет скана (японские стартовые наборы, карты вне базы):
 *   только в IndexedDB этого браузера, ключ — ID документа альбома;
 * - своё фото 720 px, если участник хранит фото в Google Drive (src/lib/my-photos.ts):
 *   оно главнее вырезки, а «Моё фото» показывает его и вместо официального скана.
 *
 * Прочитанные обложки живут в памяти вкладки: экраны берут их сразу (thumbNow) и рисуют заново по сигналу.
 */
const crops = new Map<string, string>();
/** Сколько копий было у карты, когда её обложка читалась: копию мог добавить поп-ап, вместе с новым фото */
const read = new Map<string, number>();
const signal = new Signal();
watchMyPhotos(signal.changed);

export const subscribeThumbs = signal.subscribe;
export const thumbsVersion = signal.now;

/** Обложка карты из фото, если она уже прочитана. */
export function thumbNow(docId: string): string | null {
  return photoUrl(docId) ?? crops.get(docId) ?? null;
}

/** Обложки этих карт: сначала из браузера, потом фото из Drive. */
export async function prepareThumbs(cards: ReadonlyArray<{ docId: string; count: number }>): Promise<void> {
  const wanted = cards.filter((card) => read.get(card.docId) !== card.count);
  if (wanted.length > 0) {
    for (const card of wanted) read.set(card.docId, card.count);
    const docIds = wanted.map((card) => card.docId);
    const [found] = await Promise.all([
      storeGetMany<string>('thumbs', docIds).catch(() => new Map<string, string>()),
      readMyPhotos(docIds),
    ]);
    for (const [docId, url] of found) crops.set(docId, url);
    if (found.size > 0) signal.changed();
  }
  await syncMyPhotos(cards.map((card) => card.docId));
}

export function saveThumb(docId: string, dataUrl: string): Promise<void> {
  crops.set(docId, dataUrl);
  signal.changed();
  return storePut('thumbs', docId, dataUrl);
}

/** Карта ушла из альбома: вырезка и своё фото удаляются (файл в Drive — в корзину). */
export async function removeThumb(docId: string): Promise<void> {
  if (crops.delete(docId)) signal.changed();
  await Promise.all([storeDelete('thumbs', docId), removeMyPhoto(docId).catch(() => undefined)]);
}
