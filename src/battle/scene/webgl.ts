/**
 * Есть ли WebGL 2. Three.js с r163 работает только на WebGL 2, поэтому проверяем его,
 * а не WebGL 1. Контекст сразу освобождается, чтобы не держать лишний.
 */
export function hasWebGL2(make: () => HTMLCanvasElement = () => document.createElement('canvas')): boolean {
  try {
    const gl = make().getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}
