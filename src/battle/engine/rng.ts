/**
 * Детерминированный ГПСЧ боя.
 *
 * Зерно — строка. Из неё хэшем cyrb128 получаются четыре 32-битных числа,
 * дальше генератор sfc32. Состояние — четыре числа в массиве: оно лежит в
 * состоянии партии, поэтому повтор журнала с тем же зерном даёт те же карты
 * и те же монетки. Math.random и время движок не использует нигде.
 */

export type RngState = [number, number, number, number];

/** cyrb128: строка → четыре 32-битных числа. */
function cyrb128(str: string): RngState {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

export function rngFrom(seed: string): RngState {
  const r = cyrb128(seed);
  // Прогрев: первые выходы sfc32 слабо перемешаны.
  for (let i = 0; i < 15; i++) nextU32(r);
  return r;
}

/** Следующее 32-битное число; состояние меняется на месте. */
export function nextU32(r: RngState): number {
  let [a, b, c, d] = r;
  a >>>= 0;
  b >>>= 0;
  c >>>= 0;
  d >>>= 0;
  let t = (a + b) | 0;
  a = b ^ (b >>> 9);
  b = (c + (c << 3)) | 0;
  c = (c << 21) | (c >>> 11);
  d = (d + 1) | 0;
  t = (t + d) | 0;
  c = (c + t) | 0;
  r[0] = a >>> 0;
  r[1] = b >>> 0;
  r[2] = c >>> 0;
  r[3] = d >>> 0;
  return t >>> 0;
}

/** Равномерное целое в [0, n), без перекоса (отбрасывание хвоста). */
export function below(r: RngState, n: number): number {
  if (n <= 0 || !Number.isInteger(n)) throw new Error(`below: неверное n=${n}`);
  const limit = 0x100000000 - (0x100000000 % n);
  for (;;) {
    const x = nextU32(r);
    if (x < limit) return x % n;
  }
}

/** Монетка: true — орёл. */
export function flipCoin(r: RngState): boolean {
  return (nextU32(r) & 1) === 1;
}

/** Тасовка Фишера — Йетса на месте. */
export function shuffleInPlace<T>(r: RngState, items: T[]): void {
  for (let i = items.length - 1; i > 0; i--) {
    const j = below(r, i + 1);
    const tmp = items[i]!;
    items[i] = items[j]!;
    items[j] = tmp;
  }
}
