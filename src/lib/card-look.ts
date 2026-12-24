/**
 * Сходство карты на фото с обложками кандидатов: какая печать больше всего похожа на саму карту.
 *
 * Обе картинки сводятся к сетке 16 × 22 (пропорции карты), в каждой клетке — яркость и два
 * цветовых канала (красный–зелёный, жёлтый–синий). Каждый канал отдельно приводится к среднему 0
 * и разбросу 1: так свет, баланс белого и экспозиция фото почти не влияют, а сравнивается рисунок.
 * Сходство — корреляция каналов (яркость весит половину), от −1 до 1. Рамку карты модель даёт
 * неточно, а карта на фото бывает под углом, поэтому вырезка из фото берётся в нескольких
 * вариантах (чуть шире, уже, со сдвигом), и считается лучший.
 *
 * Проверено на фото владельца (две Pikachu ex 30th Celebration, рамки от модели): нужная печать
 * набрала 0.68 и 0.83, все остальные печати Pikachu ex — не больше 0.32.
 *
 * Без интерфейса; чистые функции (lookFromPixels, lookSimilarity, rankByLook, lookVerdict)
 * проверяются в тестах, холст и загрузка картинок — только в браузере.
 */

import { candidateArt, cardArt } from '@/lib/card-art';
import { limiter } from '@/lib/limiter';
import { candidateLimitless, limitlessImage } from '@/lib/limitless';
import type { Box, Candidate } from '@/lib/matching';
import { cropRect } from '@/lib/photo';
import { pictureUrls } from '@/lib/tcgdex';

export const LOOK_WIDTH = 16;
export const LOOK_HEIGHT = 22;
const CELLS = LOOK_WIDTH * LOOK_HEIGHT;

/** Отпечаток картинки: три канала по 16 × 22, каждый нормирован. */
export type Look = Float32Array;

/** Вес каналов: яркость, красный–зелёный, жёлтый–синий. */
const WEIGHTS = [0.5, 0.25, 0.25] as const;
/**
 * Нижняя граница разброса канала (в единицах 0–255): у почти серой картинки цветовые каналы —
 * шум, и без границы нормировка раздула бы его до рисунка.
 */
const MIN_SPREAD = 8;

/**
 * Отпечаток из пикселей RGBA (как у ImageData). Картинка любого размера не меньше сетки:
 * клетка — среднее пикселей, которые в неё попали.
 */
export function lookFromPixels(data: ArrayLike<number>, width: number, height: number): Look {
  const sums = new Float64Array(CELLS * 3);
  const counts = new Float64Array(CELLS);
  for (let y = 0; y < height; y++) {
    const row = Math.min(LOOK_HEIGHT - 1, Math.floor((y * LOOK_HEIGHT) / height));
    for (let x = 0; x < width; x++) {
      const cell = row * LOOK_WIDTH + Math.min(LOOK_WIDTH - 1, Math.floor((x * LOOK_WIDTH) / width));
      const at = (y * width + x) * 4;
      const r = data[at]!;
      const g = data[at + 1]!;
      const b = data[at + 2]!;
      sums[cell]! += 0.299 * r + 0.587 * g + 0.114 * b;
      sums[CELLS + cell]! += r - g;
      sums[2 * CELLS + cell]! += (r + g) / 2 - b;
      counts[cell]! += 1;
    }
  }
  return normalized((channel, cell) => (counts[cell] ? sums[channel * CELLS + cell]! / counts[cell]! : 0));
}

/** Отпечаток из средних по клеткам: каждый канал приводится к среднему 0 и разбросу 1. */
function normalized(average: (channel: number, cell: number) => number): Look {
  const look = new Float32Array(CELLS * 3);
  for (let channel = 0; channel < 3; channel++) {
    const offset = channel * CELLS;
    let mean = 0;
    for (let cell = 0; cell < CELLS; cell++) mean += look[offset + cell] = average(channel, cell);
    mean /= CELLS;
    let spread = 0;
    for (let cell = 0; cell < CELLS; cell++) spread += (look[offset + cell]! - mean) ** 2;
    const divisor = Math.max(Math.sqrt(spread / CELLS), MIN_SPREAD);
    for (let cell = 0; cell < CELLS; cell++) look[offset + cell] = (look[offset + cell]! - mean) / divisor;
  }
  return look;
}

/** Прямоугольник в долях картинки: [слева, сверху, справа, снизу]. */
type Rect = readonly [number, number, number, number];

/**
 * Отпечатки многих вырезок одной картинки. Каждый канал один раз складывается нарастающим итогом от левого
 * верхнего угла, и среднее любой клетки любой вырезки — четыре чтения, а не перебор её пикселей.
 */
export function looksFromPixels(data: ArrayLike<number>, width: number, height: number, rects: readonly Rect[]): Look[] {
  const line = width + 1;
  const totals = [0, 1, 2].map(() => new Float64Array(line * (height + 1)));
  const [luma, redGreen, yellowBlue] = totals as [Float64Array, Float64Array, Float64Array];
  for (let y = 0; y < height; y++) {
    let [a, b, c] = [0, 0, 0];
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4;
      const [red, green, blue] = [data[at]!, data[at + 1]!, data[at + 2]!];
      const to = (y + 1) * line + x + 1;
      luma[to] = luma[to - line]! + (a += 0.299 * red + 0.587 * green + 0.114 * blue);
      redGreen[to] = redGreen[to - line]! + (b += red - green);
      yellowBlue[to] = yellowBlue[to - line]! + (c += (red + green) / 2 - blue);
    }
  }
  /** Сумма от угла до точки с дробными координатами: пиксель закрашен ровно, доли берутся по площади. */
  const upTo = (sums: Float64Array, x: number, y: number): number => {
    const [left, top] = [Math.min(Math.floor(x), width - 1), Math.min(Math.floor(y), height - 1)];
    const [dx, dy] = [x - left, y - top];
    const at = top * line + left;
    return (sums[at]! * (1 - dx) + sums[at + 1]! * dx) * (1 - dy) + (sums[at + line]! * (1 - dx) + sums[at + line + 1]! * dx) * dy;
  };
  const corners = new Float64Array((LOOK_WIDTH + 1) * (LOOK_HEIGHT + 1) * 3);
  return rects.map(([x0, y0, x1, y1]) => {
    const [cellWidth, cellHeight] = [((x1 - x0) * width) / LOOK_WIDTH, ((y1 - y0) * height) / LOOK_HEIGHT];
    let at = 0;
    for (const sums of totals) {
      for (let row = 0; row <= LOOK_HEIGHT; row++) {
        for (let col = 0; col <= LOOK_WIDTH; col++) corners[at++] = upTo(sums, x0 * width + col * cellWidth, y0 * height + row * cellHeight);
      }
    }
    const step = LOOK_WIDTH + 1;
    return normalized((channel, cell) => {
      const from = channel * step * (LOOK_HEIGHT + 1) + Math.floor(cell / LOOK_WIDTH) * step + (cell % LOOK_WIDTH);
      return (corners[from + step + 1]! - corners[from + step]! - corners[from + 1]! + corners[from]!) / (cellWidth * cellHeight);
    });
  });
}

/** Сходство двух отпечатков от −1 до 1: 1 — тот же рисунок, около 0 — ничего общего. */
export function lookSimilarity(a: Look, b: Look): number {
  let total = 0;
  for (let channel = 0; channel < 3; channel++) {
    const offset = channel * CELLS;
    let sum = 0;
    for (let cell = 0; cell < CELLS; cell++) sum += a[offset + cell]! * b[offset + cell]!;
    total += WEIGHTS[channel]! * (sum / CELLS);
  }
  return Math.round(total * 1000) / 1000;
}

/** Сходство карты на фото (несколько вариантов вырезки) с обложкой: лучший вариант. */
export function bestSimilarity(photo: readonly Look[], cover: Look): number {
  return photo.reduce((best, look) => Math.max(best, lookSimilarity(look, cover)), -1);
}

/** Ниже этого обложка на карту не похожа: такие варианты идут после вариантов без обложки. */
export const LOOK_FLOOR = 0.35;
/** С этого сходства и с отрывом LOOK_LEAD от второго вариант помечается «Похоже больше всего». */
export const LOOK_LIKELY = 0.45;
export const LOOK_LEAD = 0.12;
/**
 * С этого сходства и с отрывом LOOK_SURE_LEAD печать выбирается сама («Узнано по картинке»),
 * сменить её можно. На фото владельца нужная печать набрала 0.68 и 0.83 против 0.32 у остальных.
 */
export const LOOK_SURE = 0.55;
export const LOOK_SURE_LEAD = 0.2;

/**
 * Варианты по сходству с фото: сначала похожие (от LOOK_FLOOR) по убыванию, потом варианты,
 * которые не с чем сравнить (обложки нет или она не загрузилась), в прежнем порядке, в конце —
 * непохожие. Без сходств порядок не меняется.
 */
export function rankByLook<T extends { cardId: string }>(options: readonly T[], likeness: Readonly<Record<string, number>>): T[] {
  const indexed = options.map((option, index) => ({
    option,
    index,
    look: likeness[option.cardId],
  }));
  const group = (look: number | undefined) => (look === undefined ? 1 : look >= LOOK_FLOOR ? 0 : 2);
  return indexed
    .sort((a, b) => group(a.look) - group(b.look) || (b.look ?? 0) - (a.look ?? 0) || a.index - b.index)
    .map(({ option }) => option);
}

export type LookVerdict = {
  /** Вариант, больше всего похожий на фото, если он заметно лучше остальных */
  best: string | null;
  /** Он настолько лучше, что можно выбрать его без вопроса */
  sure: boolean;
};

/** Есть ли среди вариантов явно самый похожий на фото. */
export function lookVerdict(likeness: Readonly<Record<string, number>>): LookVerdict {
  const sorted = Object.entries(likeness).sort((a, b) => b[1] - a[1]);
  const [first, second] = sorted;
  if (!first) return { best: null, sure: false };
  const lead = first[1] - (second?.[1] ?? 0);
  if (first[1] < LOOK_LIKELY || lead < LOOK_LEAD) return { best: null, sure: false };
  return {
    best: first[0],
    sure: first[1] >= LOOK_SURE && lead >= LOOK_SURE_LEAD,
  };
}

/**
 * Во сколько раз такое сходство чаще у той самой печати, чем у чужой: 17 карт «золотого» набора в 36 прогонах
 * стенда против 364 чужих пар. У своей печати бывает и 0.43 (блик на голо), у чужой с другим рисунком — до 0.55.
 */
const ODDS: ReadonlyArray<readonly [look: number, odds: number]> = [
  [0.2, 0.04],
  [0.25, 0.06],
  [0.3, 0.11],
  [0.35, 0.27],
  [0.4, 0.8],
  [0.45, 2.4],
  [0.5, 5.6],
  [0.55, 19],
  [0.6, 60],
  [0.65, 130],
  [0.7, 300],
];

/** На сколько умножить вероятность печати, если её обложка похожа на фото на look. */
export function lookOdds(look: number): number {
  const at = ODDS.findIndex(([known]) => look < known);
  if (at === 0) return ODDS[0]![1];
  if (at === -1) return ODDS[ODDS.length - 1]![1];
  const [low, below] = ODDS[at - 1]!;
  const [high, above] = ODDS[at]!;
  return below * (above / below) ** ((look - low) / (high - low));
}

// ---- Браузер: холст и загрузка картинок ----

/** Размер, до которого картинка уменьшается перед отпечатком: четыре пикселя на клетку. */
const SAMPLE_WIDTH = LOOK_WIDTH * 4;
const SAMPLE_HEIGHT = LOOK_HEIGHT * 4;

function sample(source: CanvasImageSource, sx: number, sy: number, sw: number, sh: number): Look | null {
  const canvas = document.createElement('canvas');
  canvas.width = SAMPLE_WIDTH;
  canvas.height = SAMPLE_HEIGHT;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, sx, sy, sw, sh, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
  try {
    return lookFromPixels(context.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT).data, SAMPLE_WIDTH, SAMPLE_HEIGHT);
  } catch {
    return null; // холст «грязный» (картинка без CORS): сравнить нельзя
  }
}

/** Насколько шире или уже рамки модели взять вырезку и на сколько сдвинуть, в долях рамки. */
const GROW = [-0.08, -0.04, 0, 0.04];
const SHIFT = [-0.05, 0, 0.05];

/**
 * Отпечатки карты на фото: по рамке модели в 36 вариантах (рамка неточна, карта бывает под углом).
 * Без рамки и с одной картой на фото — середина фото в пропорциях карты. Иначе — null.
 */
export function photoLooks(canvas: HTMLCanvasElement, box: Box | null, single: boolean): Look[] | null {
  const { width, height } = canvas;
  if (!box) {
    const rect = cropRect(width, height, null, single);
    const look = rect && sample(canvas, rect.x, rect.y, rect.width, rect.height);
    return look ? [look] : null;
  }
  const [left, top, w, h] = box;
  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  const rects: Rect[] = GROW.flatMap((grow) =>
    SHIFT.flatMap((dx) =>
      SHIFT.map(
        (dy) => [clamp(left - w * grow + w * dx), clamp(top - h * grow + h * dy), clamp(left + w * (1 + grow) + w * dx), clamp(top + h * (1 + grow) + h * dy)] as const,
      ),
    ),
  ).filter(([x0, y0, x1, y1]) => (x1 - x0) * width >= 16 && (y1 - y0) * height >= 16);
  if (rects.length === 0) return null;
  // Карта с запасом читается с холста один раз, уменьшенной: восемь пикселей на клетку
  const area = [Math.min(...rects.map((rect) => rect[0])), Math.min(...rects.map((rect) => rect[1])), Math.max(...rects.map((rect) => rect[2])), Math.max(...rects.map((rect) => rect[3]))] as const;
  const [areaWidth, areaHeight] = [area[2] - area[0], area[3] - area[1]];
  const small = document.createElement('canvas');
  small.width = Math.max(1, Math.round((LOOK_WIDTH * 8 * areaWidth) / w));
  small.height = Math.max(1, Math.round((LOOK_HEIGHT * 8 * areaHeight) / h));
  const context = small.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.imageSmoothingQuality = 'high';
  context.drawImage(canvas, area[0] * width, area[1] * height, areaWidth * width, areaHeight * height, 0, 0, small.width, small.height);
  const { data } = context.getImageData(0, 0, small.width, small.height);
  return looksFromPixels(
    data,
    small.width,
    small.height,
    rects.map(([x0, y0, x1, y1]) => [(x0 - area[0]) / areaWidth, (y0 - area[1]) / areaHeight, (x1 - area[0]) / areaWidth, (y1 - area[1]) / areaHeight] as const),
  );
}

/** Обложка варианта из src/lib/card-art.ts (официальная база, TCGplayer, сайты Pokémon Asia). */
async function artCover(candidate: Candidate): Promise<string | null> {
  const card = candidateArt(candidate);
  if (!card) return null;
  const found = await cardArt.find(card);
  return found?.low ?? null;
}

/**
 * Адреса обложки кандидата, быстрые первыми (pictureUrls). Скан Limitless — самый лёгкий, 136 × 189: отпечатку
 * хватает и его, а сравнивать бывает нужно больше сотни печатей.
 */
export function coverUrls(candidate: Candidate): string[] {
  const limitless = candidateLimitless(candidate);
  const known = pictureUrls([candidate.image, ...(candidate.pictures ?? [])], 'low').map((url) => url.replace(/(_R_(?:JP|EN))_SM\.png$/, '$1_XS.png'));
  return [...new Set([...known, limitless ? limitlessImage(limitless, 'XS') : null])].filter((url): url is string => Boolean(url));
}

/**
 * Сходство карты на фото с каждым вариантом: ID карты → сходство. Вариант без обложки или с
 * обложкой, которая не загрузилась, в ответ не попадает. findArt ищет обложку, которой нет среди известных
 * адресов (старые японские карты, промо MEP), — ту же, что сканер показывает в варианте; null — не искать.
 */
export async function likenessOf(
  photo: readonly Look[],
  options: readonly Candidate[],
  findArt: ((candidate: Candidate) => Promise<string | null>) | null = artCover,
): Promise<Record<string, number>> {
  const result: Record<string, number> = {};
  await Promise.all(
    options.map(async (option) => {
      let look: Look | null = null;
      for (const url of coverUrls(option)) {
        look = await coverLook(url);
        if (look) break;
      }
      if (!look && findArt) {
        const url = await findArt(option).catch(() => null);
        if (url) look = await coverLook(url);
      }
      if (look) result[option.cardId] = Math.round(bestSimilarity(photo, look) * 1000) / 1000;
    }),
  );
  return result;
}

/** Отпечатки обложек на время жизни вкладки: обложка одна и та же у всех сканов. */
const covers = new Map<string, Promise<Look | null>>();
/** Сколько обложек грузится сразу у всех карт фото вместе. */
const inTurn = limiter(24);
const COVER_TIMEOUT = 8_000;

/**
 * Отпечаток обложки по адресу. Картинка берётся через fetch, а не через img: у CDN Limitless нет
 * CORS, и холст с такой картинкой нельзя прочитать; расширению fetch разрешён host_permissions.
 * Ошибка — null (обложку не с чем сравнить), она не запоминается; сервер, который молчит, не держит остальных.
 */
export function coverLook(url: string): Promise<Look | null> {
  const known = covers.get(url);
  if (known) return known;
  const pending = inTurn(async () => {
    const response = await fetch(url, { signal: AbortSignal.timeout(COVER_TIMEOUT) });
    if (!response.ok) throw new Error(String(response.status));
    const bitmap = await createImageBitmap(await response.blob());
    try {
      return sample(bitmap, 0, 0, bitmap.width, bitmap.height);
    } finally {
      bitmap.close();
    }
  }).catch(() => {
    covers.delete(url);
    return null;
  });
  covers.set(url, pending);
  return pending;
}
