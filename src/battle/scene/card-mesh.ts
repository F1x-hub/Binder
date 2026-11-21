/**
 * Карта на столе: тонкая плита со скруглёнными углами. Лицо, рубашка и ребро — одна сетка
 * и один материал, то есть один вызов отрисовки на карту (бюджет — до 100 на кадр).
 * Какая часть рисуется, говорит атрибут вершины `aPart`: 0 — лицо, 1 — рубашка, 2 — ребро.
 *
 * Карта лежит лицом вверх (+Y), верх карты смотрит от игрока (−Z): с камеры игрока
 * её можно прочитать.
 */
import * as THREE from 'three';
import { CARD_H, CARD_R, CARD_T, CARD_W } from './layout';
import { SCENE_COLORS } from './palette';
import { cardBackTexture } from './textures';

let sharedGeometry: THREE.BufferGeometry | null = null;

/** Геометрия карты общая на все карты. */
export function cardGeometry(): THREE.BufferGeometry {
  if (sharedGeometry) return sharedGeometry;
  const shape = new THREE.Shape();
  const w = CARD_W / 2;
  const h = CARD_H / 2;
  const r = CARD_R;
  shape.moveTo(-w + r, -h);
  shape.lineTo(w - r, -h);
  shape.quadraticCurveTo(w, -h, w, -h + r);
  shape.lineTo(w, h - r);
  shape.quadraticCurveTo(w, h, w - r, h);
  shape.lineTo(-w + r, h);
  shape.quadraticCurveTo(-w, h, -w, h - r);
  shape.lineTo(-w, -h + r);
  shape.quadraticCurveTo(-w, -h, -w + r, -h);
  const outline = shape.getPoints(6);
  if (outline.length > 1 && outline[0]!.distanceTo(outline[outline.length - 1]!) < 1e-6) outline.pop();
  const tris = THREE.ShapeUtils.triangulateShape(outline, []);

  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const part: number[] = [];
  const top = CARD_T;

  // Точка контура (x, y) → (x, высота, −y): верх карты (y > 0) смотрит в −Z.
  const pushVert = (x: number, y: number, height: number, n: [number, number, number], u: number, v: number, p: number) => {
    pos.push(x, height, -y);
    nrm.push(...n);
    uv.push(u, v);
    part.push(p);
  };
  // Лицо
  for (const [a, b, c] of tris) {
    for (const i of [a, b, c]) {
      const pt = outline[i ?? 0]!;
      pushVert(pt.x, pt.y, top, [0, 1, 0], (pt.x + w) / CARD_W, (pt.y + h) / CARD_H, 0);
    }
  }
  // Рубашка: обратный обход, u зеркально — перевёрнутая карта читается правильно
  for (const [a, b, c] of tris) {
    for (const i of [c, b, a]) {
      const pt = outline[i ?? 0]!;
      pushVert(pt.x, pt.y, 0, [0, -1, 0], 1 - (pt.x + w) / CARD_W, (pt.y + h) / CARD_H, 1);
    }
  }
  // Ребро
  for (let i = 0; i < outline.length; i++) {
    const p0 = outline[i]!;
    const p1 = outline[(i + 1) % outline.length]!;
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const len = Math.hypot(dx, dy) || 1;
    // Наружная нормаль (контур идёт против часовой стрелки)
    const n: [number, number, number] = [dy / len, 0, dx / len];
    pushVert(p0.x, p0.y, 0, n, 0, 0, 2);
    pushVert(p1.x, p1.y, 0, n, 0, 0, 2);
    pushVert(p1.x, p1.y, top, n, 0, 0, 2);
    pushVert(p0.x, p0.y, 0, n, 0, 0, 2);
    pushVert(p1.x, p1.y, top, n, 0, 0, 2);
    pushVert(p0.x, p0.y, top, n, 0, 0, 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  g.computeBoundingSphere();
  sharedGeometry = g;
  return g;
}

export interface CardUniforms {
  backMap: { value: THREE.Texture };
  edgeColor: { value: THREE.Color };
  /** 0 — обычная, 1 — потухшая (нокаут). */
  dim: { value: number };
  /** Вспышка при попадании: цвет и сила. */
  flash: { value: THREE.Color };
  flashAmount: { value: number };
}

/** Материал карты: стандартный PBR из three.js плюс выбор текстуры по части плиты. */
export function cardMaterial(face: THREE.Texture): THREE.MeshStandardMaterial & { userData: { uniforms: CardUniforms } } {
  const uniforms: CardUniforms = {
    backMap: { value: cardBackTexture() },
    edgeColor: { value: new THREE.Color(SCENE_COLORS.cardEdge) },
    dim: { value: 0 },
    flash: { value: new THREE.Color('#ffffff') },
    flashAmount: { value: 0 },
  };
  const m = new THREE.MeshStandardMaterial({ map: face, roughness: 0.42, metalness: 0.05 });
  m.userData.uniforms = uniforms;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPart;\nvarying float vPart;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = aPart;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vPart;
uniform sampler2D backMap;
uniform vec3 edgeColor;
uniform float dim;
uniform vec3 flash;
uniform float flashAmount;`,
      )
      .replace(
        '#include <map_fragment>',
        `vec4 sampledDiffuseColor;
if (vPart < 0.5) sampledDiffuseColor = texture2D(map, vMapUv);
else if (vPart < 1.5) sampledDiffuseColor = texture2D(backMap, vMapUv);
else sampledDiffuseColor = vec4(edgeColor, 1.0);
diffuseColor *= sampledDiffuseColor;
float grey = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(grey) * 0.42, dim);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += flash * flashAmount;`,
      );
  };
  // Одна программа на все карты: код подмены одинаковый.
  m.customProgramCacheKey = () => 'binder-card-v1';
  return m as THREE.MeshStandardMaterial & { userData: { uniforms: CardUniforms } };
}

/** Карта: сетка, её текущая картинка и состояние для анимаций. */
export class CardMesh {
  readonly mesh: THREE.Mesh;
  readonly material: ReturnType<typeof cardMaterial>;
  /** Какое качество лица сейчас нужно этой карте. */
  quality: 'high' | 'low' = 'low';
  faceKey = '';

  constructor(
    public id: string,
    face: THREE.Texture,
  ) {
    this.material = cardMaterial(face);
    this.mesh = new THREE.Mesh(cardGeometry(), this.material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.userData.cardId = id;
    // Поворот задаём порядком YXZ: сначала разворот по столу, потом наклон и переворот.
    this.mesh.rotation.order = 'YXZ';
  }

  setFace(t: THREE.Texture): void {
    if (this.material.map === t) return;
    this.material.map = t;
    this.material.needsUpdate = false;
  }

  get uniforms(): CardUniforms {
    return this.material.userData.uniforms;
  }

  dispose(): void {
    this.material.dispose();
  }
}
