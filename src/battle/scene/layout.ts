/**
 * Раскладка стола: где лежит каждая зона. Без three.js, чтобы проверять тестами.
 *
 * Единицы — сантиметры настоящего стола: карта 6,3 × 8,8 (63 × 88 мм).
 * Стол лежит в плоскости XZ, ось Y вверх. Игрок сидит со стороны +Z, соперник — со стороны −Z.
 * Зоны соперника — отражение своих по Z, а не поворот на 180°: призы у обоих слева,
 * колода и сброс справа, как на концепте `final_hud.png`. Карты соперника лежат лицом
 * к игроку, чтобы их можно было прочитать без поворотов.
 */
import type { PlayerId, Zone } from '../contract';

export const CARD_W = 6.3;
export const CARD_H = 8.8;
/** Толщина плиты карты. Настоящая — 0,3 мм; у нас толще, иначе ребро не видно с камеры. */
export const CARD_T = 0.07;
/** Радиус скругления углов (3 мм у настоящей карты). */
export const CARD_R = 0.32;

/** Игрок, со стороны которого смотрит камера. В демо и в бою это всегда «я». */
export type Seat = { me: PlayerId };

export interface Slot {
  x: number;
  /** Высота над столом (низ карты). */
  y: number;
  z: number;
  /** Поворот вокруг вертикали, радианы. */
  yaw: number;
  /** Масштаб карты в этой зоне. */
  scale: number;
  /** Лежит лицом вверх (true) или рубашкой. */
  faceUp: boolean;
}

/** Полуразмеры стола (плеймата). */
export const TABLE_HALF_X = 31.5;
export const TABLE_HALF_Z = 26.5;

const ACTIVE_Z = 7.8;
const BENCH_Z = 18.8;
export const BENCH_STEP = 7.2;
export const BENCH_SCALE = 0.92;
const PRIZE_SCALE = 0.72;
const PRIZE_X = [-26.4, -21.4];
const PRIZE_Z = [4.2, 11.1, 18];
const PILE_X = 24;
const DECK_Z = 7.2;
const DISCARD_Z = 18;
const STADIUM = { x: -12.4, z: 0 };

/**
 * Игровая зона, которую камера обязана показать целиком: от подписи скамьи соперника
 * до низа своей скамьи (её подпись и край стола могут уйти под руку), по ширине — от
 * призов до колоды. Края стола в кадр не обязаны попадать: так карты крупнее.
 */
export const PLAY_BOX = { minX: -30, maxX: 30.2, minZ: -25.4, maxZ: 22.9 };

/** Знак стороны по Z: свои зоны в +Z, зоны соперника в −Z. */
function side(player: PlayerId, seat: Seat): 1 | -1 {
  return player === seat.me ? 1 : -1;
}

function slot(x: number, z: number, faceUp: boolean, scale = 1): Slot {
  return { x, y: 0, z, yaw: 0, scale, faceUp };
}

/** Где на столе лежит карта в зоне. Рука и прицепленные карты считаются отдельно. */
export function zoneSlot(zone: Zone, seat: Seat): Slot {
  switch (zone.kind) {
    case 'active':
      return slot(0, ACTIVE_Z * side(zone.player, seat), true);
    case 'bench': {
      const i = clampSlot(zone.slot, 5);
      return slot((i - 2) * BENCH_STEP, BENCH_Z * side(zone.player, seat), true, BENCH_SCALE);
    }
    case 'prize': {
      const i = clampSlot(zone.slot, 6);
      const col = i % 2;
      const row = Math.floor(i / 2);
      const s = side(zone.player, seat);
      // У соперника ряды идут от середины стола к его краю, как и у себя.
      return slot(PRIZE_X[col] ?? 0, (PRIZE_Z[row] ?? 0) * s, false, PRIZE_SCALE);
    }
    case 'deck':
      return slot(PILE_X, DECK_Z * side(zone.player, seat), false);
    case 'discard':
    case 'lostZone':
      return slot(PILE_X, DISCARD_Z * side(zone.player, seat), true, 0.92);
    case 'stadium':
      return slot(STADIUM.x, STADIUM.z, true, 0.85);
    case 'hand':
      return handSlot(zone.player, zone.index ?? 0, 7, seat);
    case 'attached':
      // Позицию прицепленной карты задаёт её покемон (см. attachedOffset).
      return slot(0, 0, true);
  }
}

/**
 * Рука на столе. Свою руку рисует интерфейс поверх холста, поэтому на столе её точка —
 * у нижнего края кадра: отсюда вылетают карты, сыгранные из руки. Рука соперника — веер
 * рубашкой у дальнего края стола.
 */
export function handSlot(player: PlayerId, index: number, count: number, seat: Seat): Slot {
  const n = Math.max(1, count);
  const offset = index - (n - 1) / 2;
  if (player === seat.me) {
    return { x: offset * 2.4, y: 2.5, z: TABLE_HALF_Z + 2, yaw: 0, scale: 1, faceUp: true };
  }
  return {
    x: 9 + offset * 2.2,
    y: 0.02 * index,
    z: -TABLE_HALF_Z + 1.5,
    yaw: Math.PI + offset * 0.06,
    scale: 0.7,
    faceUp: false,
  };
}

/** Сдвиг прицепленной энергии под покемоном: веером из-под нижнего края карты. */
export function attachedOffset(index: number, as: 'energy' | 'tool' | 'evolution'): { dx: number; dz: number; dy: number } {
  if (as === 'evolution') return { dx: 0.35 * (index + 1), dz: -0.35 * (index + 1), dy: -0.02 * (index + 1) };
  if (as === 'tool') return { dx: 2.2, dz: -2.4, dy: -0.01 };
  return { dx: -1.6 + index * 1.15, dz: 2.1, dy: -0.015 * (index + 1) };
}

function clampSlot(i: number, n: number): number {
  return Math.min(n - 1, Math.max(0, Math.floor(i)));
}

/** Одинаковые ли зоны (для поиска карты по месту). */
export function sameZone(a: Zone, b: Zone): boolean {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case 'stadium':
      return true;
    case 'attached':
      return b.kind === 'attached' && a.to === b.to && a.as === b.as;
    case 'bench':
    case 'prize':
      return 'player' in b && a.player === b.player && 'slot' in b && a.slot === b.slot;
    default:
      return 'player' in b && a.player === b.player;
  }
}

/** Рамки зон на плеймате: прямоугольники в координатах стола (для текстуры и подписей). */
export interface ZoneFrame {
  key: string;
  label: string;
  labelAt: 'below' | 'above' | 'left' | 'right';
  x: number;
  z: number;
  w: number;
  h: number;
  dashed?: boolean;
}

export function zoneFrames(seat: Seat): ZoneFrame[] {
  const frames: ZoneFrame[] = [];
  for (const player of ['p1', 'p2'] as const) {
    const s = side(player, seat);
    const mine = player === seat.me;
    // Свои подписи — под рамкой, у соперника — над ней (к его краю стола), у активных,
    // колод и сбросов — сбоку (у колоды и сброса — справа, повёрнуто: слева от них место
    // меню атак): так подписи не налезают на соседние зоны и на меню.
    const outer = mine ? 'below' : 'above';
    frames.push({ key: `${player}-active`, label: 'Активная', labelAt: 'left', x: 0, z: ACTIVE_Z * s, w: CARD_W + 1.4, h: CARD_H + 1.4 });
    frames.push({ key: `${player}-bench`, label: 'Скамья', labelAt: outer, x: 0, z: BENCH_Z * s, w: BENCH_STEP * 5 + 0.8, h: CARD_H + 1.6 });
    frames.push({
      key: `${player}-prizes`,
      label: 'Призы',
      labelAt: outer,
      x: (PRIZE_X[0]! + PRIZE_X[1]!) / 2,
      z: PRIZE_Z[1]! * s,
      w: PRIZE_X[1]! - PRIZE_X[0]! + CARD_W * PRIZE_SCALE + 1.6,
      h: PRIZE_Z[2]! - PRIZE_Z[0]! + CARD_H * PRIZE_SCALE + 1.6,
    });
    frames.push({ key: `${player}-deck`, label: 'Колода', labelAt: 'right', x: PILE_X, z: DECK_Z * s, w: CARD_W + 2.4, h: CARD_H + 2.4 });
    frames.push({ key: `${player}-discard`, label: 'Сброс', labelAt: 'right', x: PILE_X, z: DISCARD_Z * s, w: CARD_W + 2.4, h: CARD_H + 2.4 });
  }
  frames.push({ key: 'stadium', label: 'Стадион', labelAt: 'below', x: STADIUM.x, z: STADIUM.z, w: CARD_W + 1.4, h: CARD_H + 1.4, dashed: true });
  return frames;
}
