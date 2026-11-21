/**
 * Камера боя. Во время игры она одна и неподвижна: со стороны игрока, наклон около 40°
 * от вертикали, весь стол в кадре (решение владельца, 21 ноября 2026). Игрок её не крутит
 * и не приближает. Двигается она только во вступлении (облёт стола) и в концовке.
 */
import * as THREE from 'three';
import { PLAY_BOX } from './layout';
import { ease } from './timing';

/** Наклон игровой камеры от вертикали, градусы. */
export const GAME_TILT_DEG = 46;
export const FOV_DEG = 20;

/** Поля кадра в долях экрана: снизу место под руку, сверху — под строку хода. */
export interface FrameMargins {
  top: number;
  bottom: number;
  side: number;
}

export const DEFAULT_MARGINS: FrameMargins = { top: 0.075, bottom: 0.2, side: 0.012 };

export interface CameraPose {
  position: THREE.Vector3;
  target: THREE.Vector3;
}

/** Углы игровой зоны, которые обязаны попасть в кадр. */
function tableCorners(): THREE.Vector3[] {
  const b = PLAY_BOX;
  return [
    new THREE.Vector3(b.minX, 0, b.minZ),
    new THREE.Vector3(b.maxX, 0, b.minZ),
    new THREE.Vector3(b.minX, 0, b.maxZ),
    new THREE.Vector3(b.maxX, 0, b.maxZ),
  ];
}

/** Камера стоит напротив середины игровой зоны по ширине (зона чуть сдвинута влево). */
const CENTER_X = (PLAY_BOX.minX + PLAY_BOX.maxX) / 2;

function poseAt(distance: number, targetZ: number, tiltDeg: number): CameraPose {
  const tilt = (tiltDeg * Math.PI) / 180;
  const target = new THREE.Vector3(CENTER_X, 0, targetZ);
  const position = new THREE.Vector3(CENTER_X, Math.cos(tilt) * distance, targetZ + Math.sin(tilt) * distance);
  return { position, target };
}

/**
 * Игровая поза: подбирается расстояние и точка взгляда так, чтобы весь стол
 * попал в кадр с полями при данном соотношении сторон.
 */
export function gamePose(aspect: number, margins: FrameMargins = DEFAULT_MARGINS, tiltDeg = GAME_TILT_DEG): CameraPose {
  const cam = new THREE.PerspectiveCamera(FOV_DEG, aspect, 1, 1000);
  const corners = tableCorners();
  const top = 1 - 2 * margins.top;
  const bottom = -1 + 2 * margins.bottom;
  const side = 1 - 2 * margins.side;

  const fits = (d: number, tz: number): { ok: boolean; minY: number; maxY: number } => {
    const pose = poseAt(d, tz, tiltDeg);
    cam.position.copy(pose.position);
    cam.lookAt(pose.target);
    cam.updateMatrixWorld(true);
    let minY = Infinity;
    let maxY = -Infinity;
    let ok = true;
    for (const c of corners) {
      const p = c.clone().project(cam);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
      if (Math.abs(p.x) > side) ok = false;
    }
    return { ok: ok && maxY <= top && minY >= bottom, minY, maxY };
  };

  // Сначала сдвигаем точку взгляда, чтобы стол встал по центру между полями,
  // потом ищем ближайшее расстояние, на котором он целиком в кадре.
  let tz = 0;
  let lo = 20;
  let hi = 400;
  for (let iter = 0; iter < 4; iter++) {
    lo = 20;
    hi = 400;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid, tz).ok) hi = mid;
      else lo = mid;
    }
    const { minY, maxY } = fits(hi, tz);
    const wantCenter = (top + bottom) / 2;
    const center = (minY + maxY) / 2;
    // Стол выше нужного — смотрим дальше (−Z), и он опускается в кадре.
    tz -= (center - wantCenter) * (PLAY_BOX.maxZ - PLAY_BOX.minZ) * 0.45;
  }
  return poseAt(hi, tz, tiltDeg);
}

/** Поза вступления в момент t (0…1): облёт стола сверху и посадка в игровую позу. */
export function introPose(t: number, game: CameraPose): CameraPose {
  const k = ease.inOutCubic(Math.min(1, Math.max(0, t)));
  const gameOffset = game.position.clone().sub(game.target);
  const gameRadius = Math.hypot(gameOffset.x, gameOffset.z);
  const gameAngle = Math.atan2(gameOffset.x, gameOffset.z);
  // Начало: камера со стороны соперника, выше и дальше, затем полкруга к игроку.
  const angle = gameAngle + (1 - k) * Math.PI * 0.95;
  const radius = gameRadius * (1.35 - 0.35 * k);
  const height = gameOffset.y * (1.25 - 0.25 * k) + Math.sin(k * Math.PI) * 6;
  const target = game.target.clone().multiplyScalar(k);
  return {
    position: new THREE.Vector3(target.x + Math.sin(angle) * radius, height, target.z + Math.cos(angle) * radius),
    target,
  };
}

/** Поза концовки: короткий облёт — камера уходит вбок и поднимается над столом. */
export function outroPose(t: number, game: CameraPose, win: boolean): CameraPose {
  const k = ease.inOutCubic(Math.min(1, Math.max(0, t)));
  const off = game.position.clone().sub(game.target);
  const radius = Math.hypot(off.x, off.z);
  const angle = Math.atan2(off.x, off.z) + (win ? 1 : -1) * k * Math.PI * 0.28;
  const r = radius * (1 - 0.18 * k);
  const h = off.y * (1 + 0.12 * k);
  const target = game.target.clone().lerp(new THREE.Vector3(0, 0, win ? 4 : -4), k);
  return { position: new THREE.Vector3(target.x + Math.sin(angle) * r, h, target.z + Math.cos(angle) * r), target };
}
