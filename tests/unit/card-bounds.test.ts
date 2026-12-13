import { describe, expect, it } from 'vitest';
import { refineBoxes, type Pixels } from '@/lib/card-bounds';
import type { Box } from '@/lib/matching';

const WIDTH = 600;
const HEIGHT = 800;

/** Детерминированный шум: фото не бывает ровным. */
const noise = (x: number, y: number) => ((x * 73 + y * 151 + ((x * y) % 17) * 29) % 13) - 6;

/** Страница биндера: тёмный фон, светлые карты с рамкой, картинкой и строками текста. */
function page(cards: ReadonlyArray<readonly [number, number, number, number]>, tilt = 0): Pixels {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      let value = 55;
      for (const [left, top, right, bottom] of cards) {
        const shift = ((x - left) / (right - left)) * tilt;
        const cy = y - shift;
        if (x < left || x >= right || cy < top || cy >= bottom) continue;
        const u = (x - left) / (right - left);
        const v = (cy - top) / (bottom - top);
        value = 205;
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
    const refined = refineBoxes(page(CARDS, 6), model);
    CARDS.forEach((card, index) => expect(error(refined[index]!, card), `карта ${index + 1}`).toBeLessThan(0.05));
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
