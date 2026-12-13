import { BOUNDS_SIDE, refineBoxes } from '@/lib/card-bounds';
import type { Box } from '@/lib/matching';

/** Длинная сторона фото для модели: номер карты читается, а запрос остаётся лёгким. */
const MAX_SIDE = 1600;
/** Ширина обложки из фото: хватает сетке альбома на экране с двойной плотностью. */
const THUMB_WIDTH = 300;
/** Пропорции карты: 63 × 88 мм. */
const CARD_RATIO = 63 / 88;

export class PhotoError extends Error {
  constructor() {
    super('Не получилось открыть фото. Сохрани его как JPEG или PNG.');
    this.name = 'PhotoError';
  }
}

/** Фото, готовое к распознаванию: JPEG для модели и холст, из которого режутся обложки. */
export type PreparedPhoto = { dataUrl: string; canvas: HTMLCanvasElement };

/**
 * Готовит фото к отправке: уменьшает до 1600 px по длинной стороне и сжимает в JPEG.
 * Само фото нигде не сохраняется: оно нужно только сканеру.
 */
export async function preparePhoto(file: Blob): Promise<PreparedPhoto> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new PhotoError();
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new PhotoError();
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return { dataUrl: canvas.toDataURL('image/jpeg', 0.85), canvas };
}

/** Высота вырезки карты для второго прохода: мелкий номер и код сета становятся читаемыми. */
const READ_HEIGHT = 1000;
/** Больше этого вырезка не растягивается: из совсем мелкой карты пикселей не добавить. */
const READ_MAX_UPSCALE = 4;
/** Запас вокруг рамки модели для второго прохода: рамка бывает уже карты и срезает номер. */
const READ_MARGIN = 0.08;

/**
 * Где вырезать карту для второго прохода: по рамке с запасом 8 % на сторону, в пикселях исходного фото.
 * Слишком мелкая рамка (меньше 40 px) не годится.
 */
export function readRect(width: number, height: number, box: Box): Rect | null {
  const [left, top, w, h] = box;
  const x0 = Math.max(0, left - w * READ_MARGIN);
  const y0 = Math.max(0, top - h * READ_MARGIN);
  const x1 = Math.min(1, left + w * (1 + READ_MARGIN));
  const y1 = Math.min(1, top + h * (1 + READ_MARGIN));
  const rect = {
    x: Math.round(x0 * width),
    y: Math.round(y0 * height),
    width: Math.round((x1 - x0) * width),
    height: Math.round((y1 - y0) * height),
  };
  return rect.width >= 40 && rect.height >= 40 ? rect : null;
}

/**
 * Рамки модели, подогнанные к краям карт на фото (src/lib/card-bounds.ts): дальше по ним режутся вырезки
 * для чтения, обложка, «Моё фото» и просмотр. Фото не открылось — рамки как есть.
 */
export async function fitBoxes(file: Blob, boxes: Array<Box | null>): Promise<Array<Box | null>> {
  if (boxes.filter(Boolean).length < 2) return boxes;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return boxes;
  }
  try {
    const scale = Math.min(1, BOUNDS_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return boxes;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return refineBoxes(context.getImageData(0, 0, canvas.width, canvas.height), boxes);
  } finally {
    bitmap.close();
  }
}

/**
 * Вырезки карт для второго прохода распознавания: из исходного файла, а не из уменьшенного
 * до 1600 px холста, каждая — около 1000 px по высоте, JPEG. На странице биндера из 9 карт
 * у каждой на общем фото слишком мало пикселей, чтобы прочитать номер и код сета.
 * Карта без рамки или с крошечной рамкой получает null.
 */
export async function readingCrops(file: Blob, boxes: Array<Box | null>): Promise<Array<string | null>> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return boxes.map(() => null);
  }
  try {
    return boxes.map((box) => {
      const rect = box && readRect(bitmap.width, bitmap.height, box);
      if (!rect) return null;
      const scale = Math.min(READ_MAX_UPSCALE, READ_HEIGHT / rect.height);
      const out = document.createElement('canvas');
      out.width = Math.round(rect.width * scale);
      out.height = Math.round(rect.height * scale);
      const context = out.getContext('2d');
      if (!context) return null;
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, rect.x, rect.y, rect.width, rect.height, 0, 0, out.width, out.height);
      return out.toDataURL('image/jpeg', 0.9);
    });
  } finally {
    bitmap.close();
  }
}

/** Где у карт метка первого издания: у японских и корейских — в нижних углах, у западных — под картинкой слева. */
export type EditionStyle = 'asian' | 'western';

/** Части карты для поиска метки, в долях рамки: [слева, сверху, справа, снизу]. */
const EDITION_PARTS: Record<EditionStyle, readonly [Box, Box]> = {
  // Рамка подогнана к краям (fitBoxes), а у фото с одной картой — нет: вырезка заходит ниже неё с запасом
  asian: [
    [-0.04, 0.88, 0.28, 1.12],
    [0.5, 0.84, 1.06, 1.12],
  ],
  western: [
    [-0.06, 0.44, 0.45, 0.66],
    [-0.06, 0.84, 0.45, 1.12],
  ],
};

/** Ширина вырезки для метки: «1» на странице биндера — около 12 px, на вырезке — около 60. */
const EDITION_WIDTH = 800;

/** Растягивает контраст каждого канала, отбрасывая по 1 % самых тёмных и светлых точек: тёмная «1» на фиолетовой карте иначе не видна. */
export function stretchContrast(data: Uint8ClampedArray): void {
  for (let channel = 0; channel < 3; channel++) {
    const histogram = new Uint32Array(256);
    for (let i = channel; i < data.length; i += 4) histogram[data[i]!]!++;
    const cut = data.length / 400;
    let low = 0;
    for (let sum = 0; low < 255 && (sum += histogram[low]!) <= cut; low++);
    let high = 255;
    for (let sum = 0; high > 0 && (sum += histogram[high]!) <= cut; high--);
    if (high <= low) continue;
    const scale = 255 / (high - low);
    for (let i = channel; i < data.length; i += 4) data[i] = (data[i]! - low) * scale;
  }
}

/**
 * Две вырезки, на которых бывает метка первого издания, из исходного файла, крупно и с усиленным
 * контрастом. Проверено на странице биндера владельца 23 ноября 2026: на общей полосе низа карты
 * модель пропускала «1» на фиолетовых картах, на таком углу — 3 из 3. null — вырезать нечего.
 */
export async function editionCrops(file: Blob, box: Box | null, style: EditionStyle): Promise<[string, string] | null> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
  if (!bitmap) return null;
  try {
    const single = box ? null : cropRect(bitmap.width, bitmap.height, null, true);
    const [left, top, w, h] = single
      ? [single.x / bitmap.width, single.y / bitmap.height, single.width / bitmap.width, single.height / bitmap.height]
      : box!;
    const crops = EDITION_PARTS[style].map(([x0, y0, x1, y1]) => {
      const x = Math.max(0, left + w * x0) * bitmap.width;
      const y = Math.max(0, top + h * y0) * bitmap.height;
      const width = Math.min(1, left + w * x1) * bitmap.width - x;
      const height = Math.min(1, top + h * y1) * bitmap.height - y;
      if (width < 16 || height < 8) return null;
      const out = document.createElement('canvas');
      out.width = EDITION_WIDTH;
      out.height = Math.round((height * EDITION_WIDTH) / width);
      const context = out.getContext('2d');
      if (!context) return null;
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, x, y, width, height, 0, 0, out.width, out.height);
      const pixels = context.getImageData(0, 0, out.width, out.height);
      stretchContrast(pixels.data);
      context.putImageData(pixels, 0, 0);
      return out.toDataURL('image/jpeg', 0.9);
    });
    return crops[0] && crops[1] ? [crops[0], crops[1]] : null;
  } finally {
    bitmap.close();
  }
}

export type Rect = { x: number; y: number; width: number; height: number };

/**
 * Где на фото вырезать карту: по рамке от модели с запасом в 4 % на сторону.
 * Если рамки нет, а карта на фото одна, берётся середина фото в пропорциях карты.
 */
export function cropRect(width: number, height: number, box: Box | null, single: boolean): Rect | null {
  if (box) {
    const [left, top, w, h] = box;
    const x0 = Math.max(0, left - w * 0.04);
    const y0 = Math.max(0, top - h * 0.04);
    const x1 = Math.min(1, left + w * 1.04);
    const y1 = Math.min(1, top + h * 1.04);
    return {
      x: Math.round(x0 * width),
      y: Math.round(y0 * height),
      width: Math.round((x1 - x0) * width),
      height: Math.round((y1 - y0) * height),
    };
  }
  if (!single) return null;
  let w = width;
  let h = Math.round(width / CARD_RATIO);
  if (h > height) {
    h = height;
    w = Math.round(height * CARD_RATIO);
  }
  return { x: Math.round((width - w) / 2), y: Math.round((height - h) / 2), width: w, height: h };
}

/**
 * Обложка из фото для карты, у которой в базе нет скана: WebP шириной до 300 px, 20–40 КБ.
 * Хранится только в этом браузере (src/lib/thumbnails.ts).
 */
export function cropCard(canvas: HTMLCanvasElement, box: Box | null, single: boolean): string | null {
  const rect = cropRect(canvas.width, canvas.height, box, single);
  if (!rect || rect.width < 24 || rect.height < 24) return null;
  const scale = Math.min(1, THUMB_WIDTH / rect.width);
  const out = document.createElement('canvas');
  out.width = Math.round(rect.width * scale);
  out.height = Math.round(rect.height * scale);
  const context = out.getContext('2d');
  if (!context) return null;
  context.imageSmoothingQuality = 'high';
  context.drawImage(canvas, rect.x, rect.y, rect.width, rect.height, 0, 0, out.width, out.height);
  return out.toDataURL('image/webp', 0.82);
}

/** Только картинки из перетащенных или выбранных файлов. */
export function imageFiles(files: FileList | File[] | null | undefined): File[] {
  return Array.from(files ?? []).filter((file) => file.type.startsWith('image/'));
}
