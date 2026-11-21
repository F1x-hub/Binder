import { describe, expect, it } from 'vitest';
import { hasWebGL2 } from '@/battle/scene/webgl';

const fakeCanvas = (ctx: unknown) => () => ({ getContext: () => ctx }) as unknown as HTMLCanvasElement;

describe('проверка WebGL 2', () => {
  it('нет контекста — нет боя', () => {
    expect(hasWebGL2(fakeCanvas(null))).toBe(false);
  });

  it('контекст есть — освобождается сразу', () => {
    let lost = false;
    const gl = { getExtension: () => ({ loseContext: () => (lost = true) }) };
    expect(hasWebGL2(fakeCanvas(gl))).toBe(true);
    expect(lost).toBe(true);
  });

  it('браузер бросил исключение — считаем, что WebGL нет', () => {
    expect(
      hasWebGL2(() => {
        throw new Error('blocked');
      }),
    ).toBe(false);
  });
});
