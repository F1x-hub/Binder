import { describe, expect, it } from 'vitest';
import { refineBoxes, type Pixels } from '@/lib/card-bounds';
import type { Box } from '@/lib/matching';

const WIDTH = 600;
const HEIGHT = 800;

/** Детерминированный шум: фото не бывает ровным. */
const noise = (x: number, y: number) => ((x * 73 + y * 151 + ((x * y) % 17) * 29) % 13) - 6;

/**
 * Страница биндера: тёмный фон, светлые карты с рамкой, картинкой и строками текста. seams — швы карманов
 * посередине между картами, ярче самих карт.
 */
function page(
  cards: ReadonlyArray<readonly [number, number, number, number]>,
  { tilt = 0, seams = { x: [], y: [] }, back = 55, border = 205 }: { tilt?: number; seams?: { x: number[]; y: number[] }; back?: number; border?: number } = {},
): Pixels {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      let value = back;
      if (seams.x.some((line) => Math.abs(x - line) < 2) || seams.y.some((line) => Math.abs(y - line) < 2)) value = 250;
      for (const [left, top, right, bottom] of cards) {
        const shift = ((x - left) / (right - left)) * tilt;
        const cy = y - shift;
        if (x < left || x >= right || cy < top || cy >= bottom) continue;
        const u = (x - left) / (right - left);
        const v = (cy - top) / (bottom - top);
        value = border;
        if (u > 0.06 && u < 0.94 && v > 0.04 && v < 0.96) value = 160;
        if (u > 0.1 && u < 0.9 && v > 0.1 && v < 0.48) value = 110 + ((x * 7 + y * 5) % 60);
        if (u > 0.1 && u < 0.9 && v > 0.55 && v < 0.92 && Math.floor(v * 60) % 3 === 0 && (x >> 2) % 3 !== 0) value = 70;
      }
      const at = (y * WIDTH + x) * 4;
      data.fill(value + noise(x, y), at, at + 3);
      data[at + 3] = 255;
    }
  }
  return { data, width: WIDTH, height: HEIGHT };
}

const CARDS = [0, 1, 2].flatMap((row) =>
  [0, 1, 2].map((col) => [20 + col * 190, 15 + row * 262, 20 + col * 190 + 172, 15 + row * 262 + 240] as const),
);
const box = ([left, top, right, bottom]: readonly number[]): Box => [
  left! / WIDTH,
  top! / HEIGHT,
  (right! - left!) / WIDTH,
  (bottom! - top!) / HEIGHT,
];

/** Насколько рамка расходится с картой, в долях её высоты. */
function error(found: Box | null, card: readonly number[]): number {
  const [left, top, w, h] = found!;
  const sides = [left * WIDTH, top * HEIGHT, (left + w) * WIDTH, (top + h) * HEIGHT];
  return Math.max(...sides.map((side, index) => Math.abs(side - card[index]!))) / (card[3]! - card[1]!);
}

describe('рамки карт на странице биндера', () => {
  // Как у DeepSeek: чем ниже ряд, тем выше стоит рамка, и она короче карты
  const model = CARDS.map(([left, top, right, bottom], index) => {
    const row = Math.floor(index / 3);
    return box([left - 4, top - 4 - row * 8, right + 3, bottom - row * 14]);
  });

  it('рамки нижнего ряда встают на карты', () => {
    const refined = refineBoxes(page(CARDS), model);
    CARDS.forEach((card, index) => expect(error(refined[index]!, card), `карта ${index + 1}`).toBeLessThan(0.03));
    expect(Math.max(...CARDS.map((card, index) => error(model[index]!, card)))).toBeGreaterThan(0.1);
  });

  it('наклон страницы не мешает', () => {
    const refined = refineBoxes(page(CARDS, { tilt: 6 }), model);
    CARDS.forEach((card, index) => expect(error(refined[index]!, card), `карта ${index + 1}`).toBeLessThan(0.05));
  });

  // Свежие прогоны 23 декабря 2026: рамки шириной с карман. Низ верхнего ряда уезжал на верх следующего, и на вырезке
  // угла не было метки «1 EDITION»
  it('рамки по карману не уводят на швы и на соседний ряд', () => {
    const pocket = CARDS.map(([left, top, right, bottom], index) => box([left - 9, top - 2, right + 9, bottom + 8 - Math.floor(index / 3) * 14]));
    const seams = { x: [11, 201, 391, 581], y: [4, 266, 528, 790] };
    for (const photo of [page(CARDS), page(CARDS, { seams })]) {
      const refined = refineBoxes(photo, pocket);
      CARDS.forEach((card, index) => expect(error(refined[index]!, card), `карта ${index + 1}`).toBeLessThan(0.03));
    }
  });

  it('снимок под углом: нижние карты крупнее, а рамки модели одинаковые', () => {
    const rows = [
      [20, 158, 200],
      [240, 172, 232],
      [496, 186, 264],
    ] as const;
    const cards = rows.flatMap(([top, width, height]) => [-1, 0, 1].map((col) => [Math.round(300 + col * width * 1.1 - width / 2), top, Math.round(300 + col * width * 1.1 + width / 2), top + height] as const));
    const flat = cards.map(([left, top, right], index) => box([(left + right) / 2 - 86, top - 4 - Math.floor(index / 3) * 10, (left + right) / 2 + 86, top + 222 - Math.floor(index / 3) * 10]));
    const refined = refineBoxes(page(cards), flat);
    cards.forEach((card, index) => expect(error(refined[index]!, card), `карта ${index + 1}`).toBeLessThan(0.04));
  });

  it('страница повёрнута: рамка накрывает углы карт', () => {
    const angle = 0.07;
    const turn = (x: number, y: number, by: number) => {
      const [dx, dy] = [x - WIDTH / 2, y - HEIGHT / 2];
      return [WIDTH / 2 + dx * Math.cos(by) - dy * Math.sin(by), HEIGHT / 2 + dx * Math.sin(by) + dy * Math.cos(by)] as const;
    };
    const cards = [0, 1, 2].flatMap((row) => [0, 1, 2].map((col) => [58 + col * 168, 45 + row * 245, 58 + col * 168 + 148, 45 + row * 245 + 207] as const));
    const flat = page(cards);
    const data = new Uint8ClampedArray(flat.data.length).fill(55);
    for (let y = 0; y < HEIGHT; y++)
      for (let x = 0; x < WIDTH; x++) {
        const [fromX, fromY] = turn(x, y, -angle).map(Math.round) as [number, number];
        if (fromX < 0 || fromY < 0 || fromX >= WIDTH || fromY >= HEIGHT) continue;
        const from = (fromY * WIDTH + fromX) * 4;
        data.set(flat.data.subarray(from, from + 4), (y * WIDTH + x) * 4);
      }
    const outer = cards.map(([left, top, right, bottom]) => {
      const corners = [turn(left, top, angle), turn(right, top, angle), turn(right, bottom, angle), turn(left, bottom, angle)];
      const [xs, ys] = [corners.map(([x]) => x), corners.map(([, y]) => y)];
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    });
    const off = outer.map(([left, top, right, bottom], index) => box([left! + 3, top! - 3 - Math.floor(index / 3) * 6, right! + 2, bottom! - Math.floor(index / 3) * 9]));
    const refined = refineBoxes({ data, width: WIDTH, height: HEIGHT }, off);
    outer.forEach((card, index) => expect(error(refined[index]!, card), `карта ${index + 1}`).toBeLessThan(0.025));
  });

  it('на белом столе карты темнее фона', () => {
    const refined = refineBoxes(page(CARDS, { back: 245, border: 120 }), model);
    CARDS.forEach((card, index) => expect(error(refined[index]!, card), `карта ${index + 1}`).toBeLessThan(0.03));
  });

  it('рамка другого размера и крошечная рамка не трогаются', () => {
    const odd: Box = [0.4, 0.36, 0.09, 0.1];
    const tiny: Box = [0.9, 0.9, 0.01, 0.01];
    const refined = refineBoxes(page(CARDS), [...model.slice(0, 4), odd, ...model.slice(5), tiny]);
    expect(refined[4]).toEqual(odd);
    expect(refined[9]).toEqual(tiny);
    CARDS.forEach((card, index) => index !== 4 && expect(error(refined[index]!, card), `карта ${index + 1}`).toBeLessThan(0.03));
  });

  it('верные рамки остаются на месте', () => {
    const refined = refineBoxes(page(CARDS), CARDS.map(box));
    CARDS.forEach((card, index) => expect(error(refined[index]!, card), `карта ${index + 1}`).toBeLessThan(0.03));
  });

  it('края не видны — рамка модели остаётся', () => {
    const blank = page([]);
    expect(refineBoxes(blank, model)).toEqual(model);
  });

  it('одна карта и карта без рамки не трогаются', () => {
    expect(refineBoxes(page(CARDS), [model[0]!])).toEqual([model[0]]);
    expect(refineBoxes(page(CARDS), [null, model[1]!, model[2]!])[0]).toBeNull();
  });
});
