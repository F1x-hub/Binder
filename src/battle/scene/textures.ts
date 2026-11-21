/**
 * Текстуры сцены: лица карт из сети, рубашка, табличка вместо скана, плеймат, монетка.
 * Всё нарисовано на canvas: картинок в сборке нет, персонажей и оформления
 * настоящих карт нет.
 */
import * as THREE from 'three';
import { BENCH_SCALE, CARD_H, CARD_W, TABLE_HALF_X, TABLE_HALF_Z, zoneFrames, zoneSlot, type Seat } from './layout';
import { SCENE_COLORS } from './palette';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('canvas 2d недоступен');
  return [c, ctx];
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function toTexture(c: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const FONT = '"Onest", "Segoe UI", system-ui, sans-serif';

/* ───────────── Рубашка ───────────── */

let backTexture: THREE.CanvasTexture | null = null;

/** Рубашка Binder: тёмный карбон, серебристая рамка и знак «B». Общая на все карты. */
export function cardBackTexture(): THREE.CanvasTexture {
  if (backTexture) return backTexture;
  const W = 512;
  const H = Math.round((W * CARD_H) / CARD_W);
  const [c, ctx] = canvas(W, H);
  ctx.fillStyle = '#0f1726';
  ctx.fillRect(0, 0, W, H);
  // Диагональный карбон
  ctx.save();
  ctx.beginPath();
  ctx.rect(22, 22, W - 44, H - 44);
  ctx.clip();
  for (let i = -H; i < W + H; i += 9) {
    ctx.strokeStyle = i % 18 === 0 ? 'rgba(120,150,200,0.13)' : 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + H, H);
    ctx.stroke();
  }
  const g = ctx.createRadialGradient(W / 2, H * 0.42, 20, W / 2, H / 2, H * 0.7);
  g.addColorStop(0, 'rgba(90,120,180,0.25)');
  g.addColorStop(1, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
  // Рамки
  ctx.strokeStyle = '#c8cfdb';
  ctx.lineWidth = 6;
  roundRect(ctx, 14, 14, W - 28, H - 28, 22);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(200,210,230,0.35)';
  ctx.lineWidth = 2;
  roundRect(ctx, 30, 30, W - 60, H - 60, 14);
  ctx.stroke();
  // Знак
  const s = 120;
  ctx.fillStyle = '#0b111c';
  roundRect(ctx, W / 2 - s / 2, H / 2 - s / 2, s, s, 22);
  ctx.fill();
  ctx.strokeStyle = '#dfe5ef';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = '#eef2f8';
  ctx.font = `700 76px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('B', W / 2, H / 2 + 4);
  backTexture = toTexture(c);
  return backTexture;
}

/* ───────────── Табличка вместо скана ───────────── */

/** Нет картинки или она не загрузилась: тёмная карта с именем и HP. */
export function placeholderTexture(name: string, hp?: number, hidden = false): THREE.CanvasTexture {
  const W = 256;
  const H = Math.round((W * CARD_H) / CARD_W);
  const [c, ctx] = canvas(W, H);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#2a3346');
  g.addColorStop(1, '#151b27');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#8f9bb0';
  ctx.lineWidth = 4;
  roundRect(ctx, 8, 8, W - 16, H - 16, 10);
  ctx.stroke();
  if (!hidden) {
    ctx.fillStyle = '#eef2f8';
    ctx.font = `600 22px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    wrap(ctx, name, W / 2, 38, W - 40, 27, 4);
    if (hp) {
      ctx.font = `600 18px ${FONT}`;
      ctx.fillStyle = '#c3cbd9';
      ctx.fillText(`HP ${hp}`, W / 2, H - 50);
    }
  }
  return toTexture(c);
}

function wrap(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, lh: number, lines: number): void {
  const words = text.split(/\s+/);
  let line = '';
  let n = 0;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > max && line) {
      ctx.fillText(line, x, y + n * lh);
      line = w;
      if (++n >= lines) return;
    } else line = test;
  }
  if (line) ctx.fillText(line, x, y + n * lh);
}

/* ───────────── Лица карт из сети ───────────── */

const faceCache = new Map<string, Promise<THREE.Texture | null>>();

/**
 * Картинка карты как текстура. И TCGdex (CORS открыт), и Limitless (CORS нет, но у расширения
 * есть `host_permissions`) берутся одинаково: `fetch` → `Blob` → `createImageBitmap`.
 * Ошибка — `null`, сцена оставит табличку.
 */
export function loadFaceTexture(url: string): Promise<THREE.Texture | null> {
  let p = faceCache.get(url);
  if (!p) {
    p = (async () => {
      try {
        const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
        if (!res.ok) return null;
        const blob = await res.blob();
        const bitmap = await createImageBitmap(blob, { imageOrientation: 'flipY', premultiplyAlpha: 'none' });
        const t = new THREE.Texture(bitmap);
        t.flipY = false;
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 8;
        t.generateMipmaps = true;
        t.minFilter = THREE.LinearMipmapLinearFilter;
        t.needsUpdate = true;
        return t;
      } catch {
        return null;
      }
    })();
    faceCache.set(url, p);
  }
  return p;
}

/** Освободить текстуры лиц (выход со страницы боя). */
export function disposeFaceTextures(): void {
  for (const p of faceCache.values()) void p.then((t) => t?.dispose());
  faceCache.clear();
  backTexture?.dispose();
  backTexture = null;
}

/* ───────────── Плеймат ───────────── */

/** Пикселей на сантиметр стола в текстуре плеймата. */
const MAT_PX = 30;

export interface MatTextures {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
}

/**
 * Плеймат: тёмная ткань, тиснёные дуги вокруг середины, тонкие рамки зон с подписями.
 * Цветная карта — `map`, тиснение — карта высот `bump` (светлое выпукло).
 */
export function playmatTextures(seat: Seat): MatTextures {
  const W = Math.round(TABLE_HALF_X * 2 * MAT_PX);
  const H = Math.round(TABLE_HALF_Z * 2 * MAT_PX);
  const [c, ctx] = canvas(W, H);
  const [bc, bctx] = canvas(W, H);
  const px = (x: number) => (x + TABLE_HALF_X) * MAT_PX;
  const pz = (z: number) => (z + TABLE_HALF_Z) * MAT_PX;

  // Ткань: основа, крупные пятна и мелкий шум
  ctx.fillStyle = SCENE_COLORS.matBase;
  ctx.fillRect(0, 0, W, H);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, W, H);
  const rnd = mulberry(7);
  for (let i = 0; i < 160; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const r = 80 + rnd() * 260;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const a = 0.025 + rnd() * 0.03;
    g.addColorStop(0, rnd() > 0.5 ? `rgba(60,90,140,${a})` : `rgba(0,0,0,${a * 1.6})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const noise = ctx.getImageData(0, 0, W, H);
  const bumpNoise = bctx.getImageData(0, 0, W, H);
  for (let i = 0; i < noise.data.length; i += 4) {
    const n = (rnd() - 0.5) * 14;
    noise.data[i] = clampByte(noise.data[i]! + n);
    noise.data[i + 1] = clampByte(noise.data[i + 1]! + n);
    noise.data[i + 2] = clampByte(noise.data[i + 2]! + n * 1.2);
    const bn = 128 + (rnd() - 0.5) * 40;
    bumpNoise.data[i] = bumpNoise.data[i + 1] = bumpNoise.data[i + 2] = bn;
  }
  ctx.putImageData(noise, 0, 0);
  bctx.putImageData(bumpNoise, 0, 0);

  // Свет сверху: середина светлее, края темнее
  const v = ctx.createRadialGradient(W / 2, H * 0.55, H * 0.1, W / 2, H / 2, W * 0.62);
  v.addColorStop(0, 'rgba(255,220,170,0.07)');
  v.addColorStop(0.6, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);

  // Тиснёные дуги вокруг середины стола
  const cx = W / 2;
  const cy = H / 2;
  for (const [r, wdt] of [
    [9.5, 10],
    [15, 6],
    [22, 4],
  ] as const) {
    const R = r * MAT_PX;
    for (const [from, to] of [
      [Math.PI * 1.08, Math.PI * 1.92],
      [Math.PI * 0.08, Math.PI * 0.92],
    ] as const) {
      ctx.strokeStyle = 'rgba(150,180,230,0.07)';
      ctx.lineWidth = wdt;
      ctx.beginPath();
      ctx.arc(cx, cy, R, from, to);
      ctx.stroke();
      bctx.strokeStyle = '#b8b8b8';
      bctx.lineWidth = wdt;
      bctx.beginPath();
      bctx.arc(cx, cy, R, from, to);
      bctx.stroke();
      bctx.strokeStyle = '#5a5a5a';
      bctx.lineWidth = 2;
      bctx.beginPath();
      bctx.arc(cx, cy, R + wdt / 2 + 1, from, to);
      bctx.stroke();
    }
  }
  // Средняя линия
  ctx.strokeStyle = 'rgba(170,196,235,0.16)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(px(-TABLE_HALF_X + 6), cy);
  ctx.lineTo(px(TABLE_HALF_X - 6), cy);
  ctx.stroke();

  // Рамки зон и подписи (обычные строчные, без разрядки)
  ctx.font = `500 ${Math.round(1.1 * MAT_PX)}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const f of zoneFrames(seat)) {
    const x = px(f.x - f.w / 2);
    const y = pz(f.z - f.h / 2);
    const w = f.w * MAT_PX;
    const h = f.h * MAT_PX;
    ctx.strokeStyle = SCENE_COLORS.matLine;
    ctx.lineWidth = 3;
    ctx.setLineDash(f.dashed ? [18, 12] : []);
    roundRect(ctx, x, y, w, h, 0.8 * MAT_PX);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(8,12,20,0.22)';
    ctx.fill();
    bctx.strokeStyle = '#a0a0a0';
    bctx.lineWidth = 4;
    roundRect(bctx, x, y, w, h, 0.8 * MAT_PX);
    bctx.stroke();
    ctx.fillStyle = SCENE_COLORS.matLabel;
    if (f.labelAt === 'right') {
      // Вдоль правого края рамки, снизу вверх
      ctx.save();
      ctx.translate(x + w + 0.95 * MAT_PX, y + h / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(f.label, 0, 0);
      ctx.restore();
      ctx.textBaseline = 'top';
    } else if (f.labelAt === 'left') {
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(f.label, x - 0.45 * MAT_PX, y + h / 2);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
    } else {
      const ty = f.labelAt === 'below' ? y + h + 0.35 * MAT_PX : y - 1.5 * MAT_PX;
      ctx.fillText(f.label, x + w / 2, ty);
    }
  }
  // Пустые места скамьи — пунктир
  ctx.strokeStyle = 'rgba(170,196,235,0.12)';
  ctx.setLineDash([12, 10]);
  ctx.lineWidth = 2;
  for (const player of ['p1', 'p2'] as const) {
    for (let i = 0; i < 5; i++) {
      const b = zoneSlot({ kind: 'bench', player, slot: i }, seat);
      const w = CARD_W * BENCH_SCALE;
      const h = CARD_H * BENCH_SCALE;
      roundRect(ctx, px(b.x - w / 2), pz(b.z - h / 2), w * MAT_PX, h * MAT_PX, 0.3 * MAT_PX);
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);

  const map = toTexture(c);
  const bump = toTexture(bc, false);
  return { map, bump };
}

/* ───────────── Монетка ───────────── */

/** Лицо монетки: «орёл» — знак B, «решка» — кольца. */
export function coinFaceTexture(heads: boolean): THREE.CanvasTexture {
  const S = 256;
  const [c, ctx] = canvas(S, S);
  const g = ctx.createRadialGradient(S * 0.4, S * 0.35, 10, S / 2, S / 2, S / 2);
  g.addColorStop(0, '#ffe7a8');
  g.addColorStop(0.55, '#d9a648');
  g.addColorStop(1, '#8a5a1c');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(90,55,15,0.7)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S / 2 - 16, 0, Math.PI * 2);
  ctx.stroke();
  if (heads) {
    ctx.fillStyle = 'rgba(80,48,12,0.85)';
    roundRect(ctx, S / 2 - 52, S / 2 - 52, 104, 104, 20);
    ctx.fill();
    ctx.fillStyle = '#ffe2a0';
    ctx.font = `800 78px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('B', S / 2, S / 2 + 4);
  } else {
    for (const r of [26, 46, 66]) {
      ctx.strokeStyle = 'rgba(90,55,15,0.75)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(S / 2, S / 2, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  return toTexture(c);
}

/* ───────────── Свечение и искры ───────────── */

/** Мягкое пятно для частиц и ореолов (белое, цвет задаёт материал). */
export function softDotTexture(): THREE.CanvasTexture {
  const S = 64;
  const [c, ctx] = canvas(S, S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.75)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return toTexture(c, false);
}

/** Ореол вокруг карты: скруглённая рамка, мягко гаснущая наружу. */
export function haloTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = Math.round((W * (CARD_H + 3)) / (CARD_W + 3));
  const [c, ctx] = canvas(W, H);
  const pad = (1.5 / (CARD_W + 3)) * W;
  for (let i = 0; i < 18; i++) {
    const k = i / 18;
    ctx.strokeStyle = `rgba(255,255,255,${0.06 * (1 - k)})`;
    ctx.lineWidth = 3;
    roundRect(ctx, pad - i * 2 + 6, pad - i * 2 + 6, W - 2 * pad + i * 4 - 12, H - 2 * pad + i * 4 - 12, 14 + i * 2);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 4;
  roundRect(ctx, pad + 4, pad + 4, W - 2 * pad - 8, H - 2 * pad - 8, 12);
  ctx.stroke();
  return toTexture(c, false);
}

/** Кольцо ударной волны. */
export function ringTexture(): THREE.CanvasTexture {
  const S = 256;
  const [c, ctx] = canvas(S, S);
  const g = ctx.createRadialGradient(S / 2, S / 2, S * 0.3, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.86, 'rgba(255,255,255,0.4)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return toTexture(c, false);
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

/** Повторяемый генератор случайных чисел: плеймат одинаковый при каждом заходе. */
export function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
