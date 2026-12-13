import type { Box } from '@/lib/matching';

/**
 * Подгонка рамок карт к настоящим краям на фото страницы биндера. Рамки даёт модель, и чем ниже ряд,
 * тем выше края карты они стоят: на странице владельца (23 ноября 2026) нижний ряд кончается на 98,5 %
 * высоты фото, а рамка — на 95,5 %, так во всех 27 записанных прогонах. Из-за этого у нижних карт
 * срезались номер и метка «1 EDITION» и в просмотре, и в «Моём фото», и в вырезке для чтения.
 *
 * Край карты — длинная прямая, вдоль которой цвет меняется в одну сторону (светлая рамка карты —
 * тёмный карман). Сначала верх и низ ищутся общие на весь ряд: у одной карты край может быть не
 * виден из-за блика. Потом каждая карта уточняется немного сама. Размер карты держат рамка модели и
 * пропорции 63 : 88 (не жёстко: фото снято под углом).
 */

/** Снимок RGBA, как из getImageData. */
export type Pixels = { data: Uint8ClampedArray; width: number; height: number };

/** Длинная сторона снимка для поиска краёв. */
export const BOUNDS_SIDE = 800;

const RATIO = 88 / 63;
/** На сколько отрезков делится край: каждый ищет свой перепад рядом, поэтому небольшой наклон не мешает. */
const SEGMENTS = 8;
const TILT = 2;
/** Перепад, после которого край считается явным. */
const STRONG = 60;
/** Край вне снимка или слишком короткий: ни за, ни против. */
const UNKNOWN = 0.35;
/** Слабее этого края не найдены: рамка модели остаётся. */
const MIN_SCORE = 0.5;

type Edges = { width: number; height: number; across: Float64Array; down: Float64Array };

/** Суммы перепадов цвета: `across` — вдоль вертикальных краёв, `down` — вдоль горизонтальных. */
function edgesOf({ data, width, height }: Pixels): Edges {
  // Лёгкое размытие: шум и печатный растр дают перепады сильнее края карты
  const soft = new Float32Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let channel = 0; channel < 3; channel++) {
        let sum = 0;
        let weight = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const px = x + dx;
            const py = y + dy;
            if (px < 0 || py < 0 || px >= width || py >= height) continue;
            const w = (dx === 0 ? 2 : 1) * (dy === 0 ? 2 : 1);
            sum += data[(py * width + px) * 4 + channel]! * w;
            weight += w;
          }
        }
        soft[(y * width + x) * 3 + channel] = sum / weight;
      }
    }
  }
  const step = 3;
  const across = new Float64Array((height + 1) * width * 3);
  const down = new Float64Array(height * (width + 1) * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let channel = 0; channel < 3; channel++) {
        const at = (px: number, py: number) => soft[(py * width + px) * 3 + channel]!;
        const dx = x >= step && x < width - step ? at(x + step, y) - at(x - step, y) : 0;
        const dy = y >= step && y < height - step ? at(x, y + step) - at(x, y - step) : 0;
        across[((y + 1) * width + x) * 3 + channel] = across[(y * width + x) * 3 + channel]! + dx;
        down[(y * (width + 1) + x + 1) * 3 + channel] = down[(y * (width + 1) + x) * 3 + channel]! + dy;
      }
    }
  }
  return { width, height, across, down };
}

/** Насколько похоже на край карты: от 0 до 1 по отрезкам линии. */
function lineScore(edges: Edges, vertical: boolean, position: number, from: number, to: number): number {
  const { width, height, across, down } = edges;
  const limit = vertical ? width : height;
  const length = vertical ? height : width;
  const at = Math.round(position);
  const start = Math.max(0, from);
  const end = Math.min(length, to);
  if (at < 0 || at >= limit || end - start < SEGMENTS * 2) return UNKNOWN;
  let total = 0;
  for (let segment = 0; segment < SEGMENTS; segment++) {
    const a = Math.floor(start + ((end - start) * segment) / SEGMENTS);
    const b = Math.floor(start + ((end - start) * (segment + 1)) / SEGMENTS);
    let best = 0;
    for (let shift = -TILT; shift <= TILT; shift++) {
      const line = at + shift;
      if (line < 0 || line >= limit) continue;
      for (let channel = 0; channel < 3; channel++) {
        const sum = vertical
          ? across[(b * width + line) * 3 + channel]! - across[(a * width + line) * 3 + channel]!
          : down[(line * (width + 1) + b) * 3 + channel]! - down[(line * (width + 1) + a) * 3 + channel]!;
        best = Math.max(best, Math.abs(sum) / (b - a));
      }
    }
    total += Math.min(best / STRONG, 1);
  }
  return total / SEGMENTS;
}

const median = (values: readonly number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

/** Числа от `from` до `to` с шагом, включая края. */
function range(from: number, to: number, step: number): number[] {
  return Array.from({ length: Math.round((to - from) / step) + 1 }, (_, index) => from + index * step);
}

/** Ряды: карты, чьи центры по высоте ближе половины карты. */
function rowsOf(centers: readonly number[], gap: number): number[][] {
  const order = centers.map((_, index) => index).sort((a, b) => centers[a]! - centers[b]!);
  const rows: number[][] = [];
  let last = Number.NEGATIVE_INFINITY;
  for (const index of order) {
    if (centers[index]! - last > gap) rows.push([]);
    rows.at(-1)!.push(index);
    last = centers[index]!;
  }
  return rows;
}

type Side = { left: number; top: number; right: number; bottom: number };

/**
 * Рамки, подогнанные к краям карт. Меньше двух карт — рамки как есть: по одной карте ряд не сверить,
 * а фон у одиночного фото бывает любой. Там, где края не видны, остаётся рамка модели.
 */
export function refineBoxes(pixels: Pixels, boxes: ReadonlyArray<Box | null>): Array<Box | null> {
  const known = boxes.flatMap((box, index) => (box ? [{ box, index }] : []));
  if (known.length < 2) return [...boxes];
  const { width, height } = pixels;
  const edges = edgesOf(pixels);
  const cards: Side[] = known.map(({ box: [left, top, w, h] }) => ({
    left: left * width,
    top: top * height,
    right: (left + w) * width,
    bottom: (top + h) * height,
  }));
  const widthOf = (card: Side) => card.right - card.left;
  const heightOf = (card: Side) => card.bottom - card.top;
  const middle = (card: Side) => (card.left + card.right) / 2;
  const cardWidth = median(cards.map(widthOf));
  const cardHeight = median(cards.map(heightOf));
  const horizontal = (card: Side, y: number) => lineScore(edges, false, y, middle(card) - widthOf(card) * 0.4, middle(card) + widthOf(card) * 0.4);

  const result: Array<Box | null> = [...boxes];
  for (const row of rowsOf(
    cards.map((card) => (card.top + card.bottom) / 2),
    cardHeight * 0.5,
  )) {
    const list = row.map((index) => cards[index]!);
    const rowWidth = median(list.map(widthOf));
    const rowHeight = median(list.map(heightOf));
    // Верх и низ ряда: сумма по картам, с поправкой на размер и пропорции
    const steps = range(-0.08, 0.28, 0.01);
    // Рамка бывает и намного короче карты: тогда ожидаемая высота — по ширине, с запасом на угол съёмки
    const expected = Math.max(rowHeight * 1.02, rowWidth * RATIO * 0.92);
    const tops = steps.map((step) => list.reduce((sum, card) => sum + horizontal(card, card.top + step * rowHeight), 0) / list.length);
    const bottoms = steps.map((step) => list.reduce((sum, card) => sum + horizontal(card, card.bottom + step * rowHeight), 0) / list.length);
    let best = { score: Number.NEGATIVE_INFINITY, top: 0, bottom: 0 };
    steps.forEach((top, a) =>
      steps.forEach((bottom, b) => {
        const tall = rowHeight * (1 + bottom - top);
        const score =
          (tops[a]! + bottoms[b]!) / 2 -
          Math.abs(tall / rowWidth / RATIO - 1) * 0.5 -
          Math.abs(tall / expected - 1) * 0.5 -
          Math.abs(top - 0.01) * 0.1 -
          Math.abs(bottom - (expected / rowHeight - 1) - 0.03) * 0.1;
        if (score > best.score) best = { score, top, bottom };
      }),
    );
    for (const index of row) {
      const card = cards[index]!;
      // Своё небольшое уточнение карты: страница бывает наклонена
      const baseTop = card.top + best.top * cardHeight;
      const baseBottom = card.bottom + best.bottom * cardHeight;
      const fine = range(-0.04, 0.04, 0.005);
      const ownTops = fine.map((step) => horizontal(card, baseTop + step * cardHeight));
      const ownBottoms = fine.map((step) => horizontal(card, baseBottom + step * cardHeight));
      let vertical = { score: Number.NEGATIVE_INFINITY, top: baseTop, bottom: baseBottom };
      fine.forEach((top, a) =>
        fine.forEach((bottom, b) => {
          const score = (ownTops[a]! + ownBottoms[b]!) / 2 - Math.abs(bottom - top) * 1.5 - (Math.abs(top) + Math.abs(bottom)) * 0.6;
          if (score > vertical.score) vertical = { score, top: baseTop + top * cardHeight, bottom: baseBottom + bottom * cardHeight };
        }),
      );
      const tall = vertical.bottom - vertical.top;
      const side = (x: number) => lineScore(edges, true, x, vertical.top + tall * 0.1, vertical.top + tall * 0.9);
      const shifts = range(-0.08, 0.08, 0.005);
      const lefts = shifts.map((step) => side(card.left + step * cardWidth));
      const rights = shifts.map((step) => side(card.right + step * cardWidth));
      let sides = { score: Number.NEGATIVE_INFINITY, left: card.left, right: card.right };
      shifts.forEach((left, a) =>
        shifts.forEach((right, b) => {
          const wide = widthOf(card) + (right - left) * cardWidth;
          const score =
            (lefts[a]! + rights[b]!) / 2 -
            Math.abs(wide / widthOf(card) - 1) -
            Math.abs(tall / wide / RATIO - 1) * 0.3 -
            Math.abs(left + right) * 0.25;
          if (score > sides.score) sides = { score, left: card.left + left * cardWidth, right: card.right + right * cardWidth };
        }),
      );
      if (vertical.score < MIN_SCORE || sides.score < MIN_SCORE) continue;
      const clamp = (value: number) => Math.min(1, Math.max(0, value));
      const round = (value: number) => Math.round(value * 10000) / 10000;
      const x0 = clamp(sides.left / width);
      const y0 = clamp(vertical.top / height);
      const x1 = clamp(sides.right / width);
      const y1 = clamp(vertical.bottom / height);
      result[known[index]!.index] = [round(x0), round(y0), round(x1 - x0), round(y1 - y0)];
    }
  }
  return result;
}
