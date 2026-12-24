import type { Box } from '@/lib/matching';

/**
 * Подгонка рамок карт к настоящим краям на фото страницы биндера. Рамки даёт модель, и чем ниже ряд,
 * тем выше края карты они стоят: на странице владельца (23 ноября 2026) нижний ряд кончается на 98,5 %
 * высоты фото, а рамка — на 95,5 %, так во всех 27 записанных прогонах. Из-за этого у нижних карт
 * срезались номер и метка «1 EDITION» и в просмотре, и в «Моём фото», и в вырезке для чтения.
 *
 * Край карты — длинная прямая, вдоль которой цвет меняется в одну сторону: карты светлее кармана (на белом столе —
 * темнее), и так у всех карт снимка. Швы кармана видны лучше края карты, поэтому одних перепадов мало. Помогает то,
 * что все карты одного размера: в ряду общие ширина, верх и низ, а от ряда к ряду высота и наклон меняются
 * равномерно (снимок сделан под углом). Соседние карты не касаются, а рамки по швам стояли бы вплотную.
 * Потом каждая карта немного уточняется сама. Размеру рамки модели верить нельзя: бывает, что она обводит карман.
 *
 * Фото с одной картой не трогается: на ровном снимке подгонка помогла бы, а карту, повёрнутую на несколько градусов,
 * портит — наклон виден только по соседям в ряду.
 */

/** Снимок RGBA, как из getImageData. */
export type Pixels = { data: Uint8ClampedArray; width: number; height: number };

/** Длинная сторона снимка для поиска краёв. */
export const BOUNDS_SIDE = 800;

const RATIO = 88 / 63;
/** Перепад цвета меряется между точками по обе стороны линии, на таком расстоянии от неё. */
const STEP = 3;
/** На сколько отрезков делится край: каждый ищет свой перепад рядом, поэтому небольшой изгиб не мешает. */
const SEGMENTS = 8;
const TILT = 1;
/** Наклон края: на сколько точек расходятся его концы. Фото снято под углом, и карта в кармане стоит неровно. */
const SLOPES = [0, -4, 4, -8, 8, -12, 12];
/** Перепад, после которого край считается явным. */
const STRONG = 60;
/** Край вне снимка или слишком короткий: ни за, ни против. */
const UNKNOWN = 0.35;
/** Перепад не в ту сторону: у карты с одной стороны бывает блик, но чаще это край соседней карты. */
const REVERSED = 0.6;
/** Рамка меньше этого (в точках) — не карта: края у неё не ищутся. */
const SMALLEST = 24;
/** Рамка, чей размер отличается от соседей по ряду сильнее, — не такая же карта (слаб, край другой карты). */
const ODD = 0.25;
/** Слабее этого края карты не видны. */
const MIN_SCORE = 0.5;

/** Цена отклонений: пропорций карты (фото снято под углом), размера и места рамки модели, места карты в ряду. */
const RATIO_COST = 0.8;
const SIZE_COST = 0.05;
const SHIFT_COST = 0.3;
const FINE_COST = 4;
const LEAN_COST = 1;
const TURN_COST = 0.5;
const GROWTH_COST = 0.2;
/** Внутри карты есть своя рамка с похожими краями: при равных краях берётся внешняя. */
const OUTER = 0.18;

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
  const across = new Float64Array((height + 1) * width * 3);
  const down = new Float64Array(height * (width + 1) * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let channel = 0; channel < 3; channel++) {
        const at = (px: number, py: number) => soft[(py * width + px) * 3 + channel]!;
        const dx = x >= STEP && x < width - STEP ? at(x + STEP, y) - at(x - STEP, y) : 0;
        const dy = y >= STEP && y < height - STEP ? at(x, y + STEP) - at(x, y - STEP) : 0;
        across[((y + 1) * width + x) * 3 + channel] = across[(y * width + x) * 3 + channel]! + dx;
        down[(y * (width + 1) + x + 1) * 3 + channel] = down[(y * (width + 1) + x) * 3 + channel]! + dy;
      }
    }
  }
  return { width, height, across, down };
}

const median = (values: readonly number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

/** Числа от `from` до `to` с шагом, включая края. */
function range(from: number, to: number, step: number): number[] {
  return Array.from({ length: Math.round((to - from) / step) + 1 }, (_, index) => from + index * step);
}

/** Где искать карту относительно рамки модели, в долях её ширины. */
const SHIFTS_X = range(-0.1, 0.1, 0.01);
const FINE = range(-0.04, 0.04, 0.005);
/** Наклон ряда: у модели рамки ряда стоят на одной высоте, даже если страница снята косо. */
const LEAN_STEP = 0.01;
const LEANS = range(-0.1, 0.1, LEAN_STEP);
/** Как от ряда к ряду меняются наклон и высота карт: снимок сделан под углом. */
const TURNS = range(-0.05, 0.05, 0.01);
const GROWTHS = range(-0.2, 0.2, 0.025);
/** Высота карты к высоте рамки модели. */
const LOWEST = 0.82;
const HIGHEST = 1.26;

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

/**
 * Насколько похожа на край карты линия в каждом положении от `from`: 0…1. `rise` — вдоль оси светлеет (слева от карты
 * темно, карта светлая), `fall` — темнеет.
 */
type Profile = { from: number; rise: Float64Array; fall: Float64Array };

function profileOf(edges: Edges, vertical: boolean, from: number, to: number, start: number, end: number): Profile {
  const { width, height, across, down } = edges;
  const limit = vertical ? width : height;
  const a0 = Math.max(0, Math.round(start));
  const a1 = Math.min(vertical ? height : width, Math.round(end));
  const first = Math.round(from);
  const size = Math.max(1, Math.round(to) - first + 1);
  const rise = new Float64Array(size).fill(UNKNOWN);
  const fall = new Float64Array(size).fill(UNKNOWN);
  if (a1 - a0 < SEGMENTS * 2) return { from: first, rise, fall };
  // Перепад каждого отрезка на каждой линии: положения и наклоны берут его отсюда
  const reach = Math.max(...SLOPES) / 2 + TILT + 1;
  const lines = size + reach * 2;
  const up = new Float64Array(lines * SEGMENTS);
  const downward = new Float64Array(lines * SEGMENTS);
  for (let segment = 0; segment < SEGMENTS; segment++) {
    const a = Math.floor(a0 + ((a1 - a0) * segment) / SEGMENTS);
    const b = Math.floor(a0 + ((a1 - a0) * (segment + 1)) / SEGMENTS);
    for (let index = 0; index < lines; index++) {
      const line = first - reach + index;
      if (line < 0 || line >= limit) continue;
      for (let channel = 0; channel < 3; channel++) {
        const sum = vertical
          ? across[(b * width + line) * 3 + channel]! - across[(a * width + line) * 3 + channel]!
          : down[(line * (width + 1) + b) * 3 + channel]! - down[(line * (width + 1) + a) * 3 + channel]!;
        const value = Math.min(1, Math.max(-1, sum / (b - a) / STRONG));
        const at = index * SEGMENTS + segment;
        if (value > up[at]!) up[at] = value;
        if (-value > downward[at]!) downward[at] = -value;
      }
    }
  }
  for (let index = 0; index < size; index++) {
    if (first + index < STEP || first + index >= limit - STEP) continue;
    let bestRise = 0;
    let bestFall = 0;
    for (const slope of SLOPES) {
      let sumRise = 0;
      let sumFall = 0;
      for (let segment = 0; segment < SEGMENTS; segment++) {
        const center = index + reach + Math.round(slope * ((segment + 0.5) / SEGMENTS - 0.5));
        let mostRise = 0;
        let mostFall = 0;
        for (let shift = -TILT; shift <= TILT; shift++) {
          const at = (center + shift) * SEGMENTS + segment;
          if (up[at]! > mostRise) mostRise = up[at]!;
          if (downward[at]! > mostFall) mostFall = downward[at]!;
        }
        sumRise += mostRise;
        sumFall += mostFall;
      }
      const cost = Math.abs(slope) * 0.004;
      bestRise = Math.max(bestRise, sumRise / SEGMENTS - cost);
      bestFall = Math.max(bestFall, sumFall / SEGMENTS - cost);
    }
    rise[index] = bestRise;
    fall[index] = bestFall;
  }
  return { from: first, rise, fall };
}

/** Одна сторона карты: край в ту сторону, в какую и у остальных её сторон, или, слабее, в обратную. */
const edgeAt = (profile: Profile, position: number, rising: boolean): number => {
  const index = position - profile.from;
  if (index < 0 || index >= profile.rise.length) return 0;
  const [right, wrong] = rising ? [profile.rise[index]!, profile.fall[index]!] : [profile.fall[index]!, profile.rise[index]!];
  return Math.max(right, wrong * REVERSED);
};

type Sides = { x: number; y: number; left: Profile; right: Profile; top: Profile; bottom: Profile };
/** angle — наклон ряда по рамкам модели. */
type Row = { row: number[]; x: number; y: number; w: number; h: number; angle: number; sides: Sides[] };
/** shift — насколько ряд ниже рамок модели, lean — насколько он наклонён сверх них. */
type Fit = { width: number; height: number; shift: number; lean: number };

/**
 * Рамки, подогнанные к краям карт. Меньше двух карт — рамки как есть. Если края не видны у большинства карт,
 * тоже остаются рамки модели.
 */
export function refineBoxes(pixels: Pixels, boxes: ReadonlyArray<Box | null>): Array<Box | null> {
  const { width, height } = pixels;
  const known = boxes.flatMap((box, index) => (box && box[2] * width >= SMALLEST && box[3] * height >= SMALLEST ? [{ box, index }] : []));
  if (known.length < 2) return [...boxes];
  const edges = edgesOf(pixels);
  const cards = known.map(({ box: [left, top, w, h] }) => ({
    x: (left + w / 2) * width,
    y: (top + h / 2) * height,
    width: w * width,
    height: h * height,
  }));
  const rows = rowsOf(
    cards.map((card) => card.y),
    median(cards.map((card) => card.height)) * 0.5,
  ).flatMap((indexes): Row[] => {
    const w = median(indexes.map((index) => cards[index]!.width));
    const h = median(indexes.map((index) => cards[index]!.height));
    const row = indexes
      .filter((index) => Math.abs(cards[index]!.width / w - 1) < ODD && Math.abs(cards[index]!.height / h - 1) < ODD)
      .sort((a, b) => cards[a]!.x - cards[b]!.x);
    if (row.length === 0) return [];
    const mean = (key: 'x' | 'y') => row.reduce((sum, index) => sum + cards[index]![key], 0) / row.length;
    const [x, y] = [mean('x'), mean('y')];
    const spread = row.reduce((sum, index) => sum + (cards[index]!.x - x) ** 2, 0);
    return [
      {
        row,
        x,
        y,
        w,
        h,
        angle: spread > 0 ? row.reduce((sum, index) => sum + (cards[index]!.x - x) * (cards[index]!.y - y), 0) / spread : 0,
        // Стороны ищутся по середине карты: углы скруглены, а рамка модели бывает и шире карты
        sides: row.map((index) => {
          const { x, y } = cards[index]!;
          const across = [y + h * 0.03 - h * 0.36, y + h * 0.03 + h * 0.36] as const;
          const along = [x - w * 0.36, x + w * 0.36] as const;
          return {
            x,
            y,
            left: profileOf(edges, true, x - w * 0.7, x - w * 0.3, ...across),
            right: profileOf(edges, true, x + w * 0.3, x + w * 0.7, ...across),
            top: profileOf(edges, false, y - h * 0.75, y - h * 0.2, ...along),
            bottom: profileOf(edges, false, y + h * 0.3, y + h * 0.88, ...along),
          };
        }),
      },
    ];
  });
  // Фон у карт одного снимка общий: либо все карты светлее его, либо все темнее
  const options = [true, false].map((lighter) => ({ lighter, ...fitPage(rows, lighter) }));
  const { lighter, found } = options[0]!.score >= options[1]!.score ? options[0]! : options[1]!;
  if (found.length === 0) return [...boxes];

  const fitted = rows.flatMap(({ row, x: center, w, h, angle, sides }, place) => {
    const common = found[place]!;
    // Стороны найдены по их серединам, а углы повёрнутой карты выступают за них
    const tilt = Math.abs(angle + common.lean) / 2;
    return row.map((index, order) => {
      const card = sides[order]!;
      const y = card.y + common.shift + common.lean * (card.x - center);
      // Своё небольшое уточнение карты: страница бывает снята под углом, а карта лежит в кармане неровно
      const across = spanOf(card.left, card.right, card.x, common.width, SHIFTS_X.map((shift) => shift * w), SHIFT_COST / w, lighter);
      const along = spanOf(card.top, card.bottom, y, common.height, FINE.map((shift) => shift * h), FINE_COST / h, lighter);
      const seen = Math.min(across.score, along.score) + (across.score + along.score) / 2 >= MIN_SCORE * 2;
      // Края этой карты не видны: её место подсказывают остальные
      return { index, seen, tilt, x: seen ? across : { at: card.x - common.width / 2, size: common.width }, y: seen ? along : { at: y - common.height / 2, size: common.height } };
    });
  });
  if (fitted.filter((card) => card.seen).length * 2 < fitted.length) return [...boxes];
  const result: Array<Box | null> = [...boxes];
  const part = (value: number, whole: number) => Math.round(Math.min(1, Math.max(0, value / whole)) * 10000) / 10000;
  for (const { index, tilt, x, y } of fitted) {
    const [left, top] = [part(x.at - tilt * y.size, width), part(y.at - tilt * x.size, height)];
    const [right, bottom] = [part(x.at + x.size + tilt * y.size, width), part(y.at + y.size + tilt * x.size, height)];
    result[known[index]!.index] = [left, top, right - left, bottom - top];
  }
  return result;
}

/** Два края одной карты с серединой в `middle`. */
const pairOf = (near: Profile, far: Profile, middle: number, size: number, lighter: boolean): number =>
  (edgeAt(near, Math.round(middle - size / 2), lighter) + edgeAt(far, Math.round(middle + size / 2), !lighter)) / 2;

/**
 * Соседние карты не касаются: в кармане вокруг карты есть поле. Швы кармана видны лучше края карты, но рамки
 * по швам стоят вплотную. gap — просвет между рамками в долях карты.
 */
const tight = (gap: number): number => Math.min(0.3, Math.max(0, 0.06 - gap) * 4);

/** Ширина карт ряда: общая на всех, место у каждой своё, а соседние не касаются. Оценка — на каждую ширину. */
function widthsOf({ w, h, sides }: Row, lighter: boolean): Array<{ size: number; score: number }> {
  return range(0.8, 1.14, 0.01).map((step) => {
    const size = step * w;
    let before: number[] = [];
    sides.forEach((card, order) => {
      const last = sides[order - 1];
      const beside = last !== undefined && Math.abs(last.y - card.y) < h / 2;
      before = SHIFTS_X.map((shift) => {
        let best = order === 0 ? 0 : Number.NEGATIVE_INFINITY;
        before.forEach((score, index) => {
          const gap = beside ? (card.x + shift * w - last.x - SHIFTS_X[index]! * w) / size - 1 : 1;
          best = Math.max(best, score - tight(gap));
        });
        return best + pairOf(card.left, card.right, card.x + shift * w, size, lighter) - Math.abs(shift) * SHIFT_COST;
      });
    });
    return { size, score: Math.max(...before) / sides.length };
  });
}

/** Края ряда при каждом наклоне (строки) и каждой высоте карт (столбцы) и лучшее место ряда при них. */
type Table = Row & { widths: Array<{ size: number; score: number }>; lowest: number; count: number; score: Float64Array; shift: Float64Array };

function tableOf(row: Row, lighter: boolean): Table {
  const { x, h, sides } = row;
  const lowest = Math.round(LOWEST * h);
  const count = Math.round(HIGHEST * h) - lowest + 1;
  const shifts = range(Math.round(-0.1 * h), Math.round(0.22 * h), Math.max(1, Math.round(h / 100)));
  const score = new Float64Array(LEANS.length * count);
  const shift = new Float64Array(score.length);
  LEANS.forEach((lean, line) => {
    const edge = (pick: 'top' | 'bottom', rising: boolean, from: number, to: number) =>
      range(from, to, 1).map((offset) => sides.reduce((sum, card) => sum + edgeAt(card[pick], Math.round(card.y + lean * (card.x - x) + offset), rising), 0) / 4);
    const half = Math.round(h);
    const tops = edge('top', lighter, -half, 0);
    const bottoms = edge('bottom', !lighter, 0, half);
    for (let index = 0; index < count; index++) {
      const size = lowest + index;
      let best = Number.NEGATIVE_INFINITY;
      for (const middle of shifts) {
        const top = middle - (size >> 1);
        const sum = (tops[top + half] ?? 0) + (bottoms[top + size] ?? 0) - (Math.abs(middle / h - 0.03) * SHIFT_COST + Math.abs(lean) * LEAN_COST) * sides.length;
        if (sum <= best) continue;
        best = sum;
        score[line * count + index] = sum;
        shift[line * count + index] = middle;
      }
    }
  });
  return { ...row, widths: widthsOf(row, lighter), lowest, count, score, shift };
}

/** Какая ширина подходит к высоте карты: по краям и по пропорциям. */
function widthFor({ widths, w, h }: Table, height: number, ratio: number): { width: number; score: number } {
  let best = { width: w, score: Number.NEGATIVE_INFINITY };
  for (const { size, score: seen } of widths) {
    const score =
      seen / 2 -
      Math.abs(height / size / ratio - 1) * RATIO_COST -
      (Math.abs(size / w - 1) + Math.abs(height / h - 1)) * SIZE_COST +
      (size / w + height / h) * OUTER;
    if (score > best.score) best = { width: size, score };
  }
  return best;
}

/**
 * Ряды страницы вместе. Карты одного размера, а снимок сделан под углом, поэтому высота карт и наклон рядов меняются
 * сверху вниз равномерно: ряд, где края не видны из-за блика или края фото, держат остальные.
 */
function fitPage(rows: Row[], lighter: boolean): { score: number; found: Fit[] } {
  const several = rows.length > 1;
  const middle = rows.reduce((sum, row) => sum + row.y, 0) / rows.length;
  const pitch = several ? (rows.at(-1)!.y - rows[0]!.y) / (rows.length - 1) : 1;
  const usual = median(rows.map((row) => row.h));
  const tables = rows.map((row) => tableOf(row, lighter));
  const places = rows.map((row) => (row.y - middle) / pitch);
  // Насколько ниже прошлого ряда стоит этот — по картам друг под другом
  const steps = rows.map((row, index) => {
    const found = (rows[index - 1]?.sides ?? []).flatMap((above) => row.sides.flatMap((card) => (Math.abs(above.x - card.x) < row.w / 2 ? [card.y - above.y] : [])));
    return found.length > 0 ? median(found) : Number.POSITIVE_INFINITY;
  });
  // Размер карт в каждом ряду. Ближний край страницы крупнее, и пропорции там вытянутее
  const sizes = range(LOWEST, HIGHEST, 0.01).flatMap((share) =>
    (several ? GROWTHS : [0]).flatMap((growth) => {
      const heights = places.map((place) => Math.round(share * usual * (1 + growth * place)));
      if (heights.some((height, index) => height < tables[index]!.lowest || height >= tables[index]!.lowest + tables[index]!.count)) return [];
      const fits = tables.map((table, index) => widthFor(table, heights[index]!, RATIO * (1 + (growth * places[index]!) / 2)));
      const score = fits.reduce((sum, fit, index) => sum + fit.score * tables[index]!.sides.length, -Math.abs(growth) * GROWTH_COST);
      return [{ heights, widths: fits.map((fit) => fit.width), score }];
    }),
  );
  let best = { score: Number.NEGATIVE_INFINITY, size: sizes[0], lines: [] as number[] };
  for (const angle of LEANS)
    for (const turn of several ? TURNS : [0]) {
      const lines = tables.map((table, index) => Math.round((angle + turn * places[index]! - table.angle) / LEAN_STEP) + (LEANS.length >> 1));
      if (lines.some((line) => line < 0 || line >= LEANS.length)) continue;
      for (const size of sizes) {
        let score = size.score - Math.abs(turn) * TURN_COST;
        let above = 0;
        for (let index = 0; index < tables.length; index++) {
          const table = tables[index]!;
          const height = size.heights[index]!;
          const cell = lines[index]! * table.count + height - table.lowest;
          const top = table.shift[cell]! - height / 2;
          score += table.score[cell]!;
          if (index > 0) score -= tight((steps[index]! + top - above) / height) * table.sides.length;
          above = top + height;
        }
        if (score > best.score) best = { score, size, lines };
      }
    }
  const { score, size, lines } = best;
  if (!size) return { score, found: [] };
  return {
    score,
    found: tables.map((table, index) => {
      const [line, height] = [lines[index]!, size.heights[index]!];
      return { width: size.widths[index]!, height, shift: table.shift[line * table.count + height - table.lowest]!, lean: LEANS[line]! };
    }),
  };
}

/** Место и размер одной карты рядом с общими для ряда. */
function spanOf(near: Profile, far: Profile, middle: number, common: number, shifts: number[], cost: number, lighter: boolean) {
  let best = { score: Number.NEGATIVE_INFINITY, at: middle - common / 2, size: common };
  for (const step of FINE) {
    const size = common * (1 + step);
    for (const shift of shifts) {
      const score = pairOf(near, far, middle + shift, size, lighter) - Math.abs(shift) * cost - Math.abs(step) * FINE_COST;
      if (score > best.score) best = { score, at: middle + shift - size / 2, size };
    }
  }
  return best;
}
