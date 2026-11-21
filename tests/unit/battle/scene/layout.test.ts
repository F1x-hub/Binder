import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GAME_TILT_DEG, FOV_DEG, gamePose, introPose, outroPose } from '@/battle/scene/camera';
import { CARD_H, CARD_W, PLAY_BOX, TABLE_HALF_X, TABLE_HALF_Z, zoneFrames, zoneSlot } from '@/battle/scene/layout';
import type { Zone } from '@/battle/contract';

const seat = { me: 'p1' as const };

function allZones(): Zone[] {
  const out: Zone[] = [{ kind: 'stadium' }];
  for (const player of ['p1', 'p2'] as const) {
    out.push({ kind: 'active', player }, { kind: 'deck', player }, { kind: 'discard', player });
    for (let slot = 0; slot < 5; slot++) out.push({ kind: 'bench', player, slot });
    for (let slot = 0; slot < 6; slot++) out.push({ kind: 'prize', player, slot });
  }
  return out;
}

describe('раскладка стола', () => {
  it('свои зоны ближе к игроку (+Z), зоны соперника — отражение по Z', () => {
    for (const z of allZones()) {
      if (z.kind === 'stadium' || !('player' in z) || z.player !== 'p1') continue;
      const mine = zoneSlot(z, seat);
      const theirs = zoneSlot({ ...z, player: 'p2' } as Zone, seat);
      expect(mine.z).toBeGreaterThan(0);
      expect(theirs.z).toBeCloseTo(-mine.z);
      expect(theirs.x).toBeCloseTo(mine.x);
    }
  });

  it('карты не налезают друг на друга и не выходят за стол', () => {
    const rects = allZones().map((z) => {
      const s = zoneSlot(z, seat);
      return { z, x: s.x, y: s.z, w: (CARD_W * s.scale) / 2, h: (CARD_H * s.scale) / 2 };
    });
    for (const r of rects) {
      expect(Math.abs(r.x) + r.w).toBeLessThan(TABLE_HALF_X);
      expect(Math.abs(r.y) + r.h).toBeLessThan(TABLE_HALF_Z);
    }
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i]!;
        const b = rects[j]!;
        const overlap = Math.abs(a.x - b.x) < a.w + b.w && Math.abs(a.y - b.y) < a.h + b.h;
        expect(overlap, `${JSON.stringify(a.z)} и ${JSON.stringify(b.z)}`).toBe(false);
      }
    }
  });

  it('призы лежат рубашкой вверх, активные — лицом', () => {
    expect(zoneSlot({ kind: 'prize', player: 'p1', slot: 0 }, seat).faceUp).toBe(false);
    expect(zoneSlot({ kind: 'active', player: 'p2' }, seat).faceUp).toBe(true);
  });

  it('у каждой зоны есть подпись на плеймате, без разрядки капителью', () => {
    const frames = zoneFrames(seat);
    expect(frames).toHaveLength(11);
    for (const f of frames) expect(f.label).not.toMatch(/^[А-ЯЁ\s]+$/);
  });
});

describe('камера', () => {
  function project(aspect: number) {
    const pose = gamePose(aspect);
    const cam = new THREE.PerspectiveCamera(FOV_DEG, aspect, 1, 1000);
    cam.position.copy(pose.position);
    cam.lookAt(pose.target);
    cam.updateMatrixWorld(true);
    return { pose, cam };
  }

  it.each([16 / 9, 3 / 2, 4 / 3, 21 / 9, 1])('вся игровая зона в кадре при соотношении %f', (aspect) => {
    const { cam } = project(aspect);
    for (const [x, z] of [
      [PLAY_BOX.minX, PLAY_BOX.minZ],
      [PLAY_BOX.maxX, PLAY_BOX.minZ],
      [PLAY_BOX.minX, PLAY_BOX.maxZ],
      [PLAY_BOX.maxX, PLAY_BOX.maxZ],
    ] as const) {
      const p = new THREE.Vector3(x, 0, z).project(cam);
      expect(Math.abs(p.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(p.y)).toBeLessThanOrEqual(1);
    }
  });

  it('все карты зон внутри игровой зоны', () => {
    for (const z of allZones()) {
      const s = zoneSlot(z, seat);
      expect(s.x - (CARD_W * s.scale) / 2).toBeGreaterThanOrEqual(PLAY_BOX.minX);
      expect(s.x + (CARD_W * s.scale) / 2).toBeLessThanOrEqual(PLAY_BOX.maxX);
      expect(s.z - (CARD_H * s.scale) / 2).toBeGreaterThanOrEqual(PLAY_BOX.minZ);
      expect(s.z + (CARD_H * s.scale) / 2).toBeLessThanOrEqual(PLAY_BOX.maxZ);
    }
  });

  it('наклон игровой камеры — около 40° от вертикали, со стороны игрока', () => {
    const { pose } = project(16 / 9);
    const dir = pose.position.clone().sub(pose.target);
    const tilt = (Math.atan2(Math.hypot(dir.x, dir.z), dir.y) * 180) / Math.PI;
    expect(tilt).toBeCloseTo(GAME_TILT_DEG, 3);
    expect(dir.z).toBeGreaterThan(0);
  });

  it('вступление кончается ровно в игровой позе, концовка начинается с неё', () => {
    const pose = gamePose(16 / 9);
    const end = introPose(1, pose);
    expect(end.position.distanceTo(pose.position)).toBeLessThan(1e-6);
    expect(end.target.distanceTo(pose.target)).toBeLessThan(1e-6);
    const start = outroPose(0, pose, true);
    expect(start.position.distanceTo(pose.position)).toBeLessThan(1e-6);
    // Начало вступления — с другой стороны стола
    expect(introPose(0, pose).position.z).toBeLessThan(0);
  });
});
