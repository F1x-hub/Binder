/**
 * Частицы: один буфер на всю сцену и один вызов отрисовки. Пламя, искры, угли и пыль —
 * разные параметры одной системы. Обновление на процессоре: до 5 000 частиц на эффект
 * укладывается в кадр с запасом.
 */
import * as THREE from 'three';
import { softDotTexture } from './textures';

export const MAX_PARTICLES = 6000;

export interface ParticleSpec {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Жизнь, секунды. */
  life: number;
  /** Размер в начале и в конце жизни (единицы стола). */
  size0: number;
  size1: number;
  color0: THREE.Color;
  color1: THREE.Color;
  /** Сопротивление воздуха 0…1 за секунду. */
  drag?: number;
  /** Ускорение по Y (подъём пламени > 0, падение искр < 0). */
  gravity?: number;
}

const VERT = /* glsl */ `
attribute float aSize;
attribute vec4 aColor;
varying vec4 vColor;
uniform float uScale;
void main() {
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uScale / -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform sampler2D uMap;
varying vec4 vColor;
void main() {
  vec4 t = texture2D(uMap, gl_PointCoord);
  // Сложение: цвет × альфа добавляется к кадру (AdditiveBlending = SRC_ALPHA, ONE)
  gl_FragColor = vec4(vColor.rgb, t.a * vColor.a);
}`;

export class Particles {
  readonly points: THREE.Points;
  private readonly pos = new Float32Array(MAX_PARTICLES * 3);
  private readonly col = new Float32Array(MAX_PARTICLES * 4);
  private readonly size = new Float32Array(MAX_PARTICLES);
  private readonly vel = new Float32Array(MAX_PARTICLES * 3);
  private readonly age = new Float32Array(MAX_PARTICLES);
  private readonly life = new Float32Array(MAX_PARTICLES);
  private readonly s0 = new Float32Array(MAX_PARTICLES);
  private readonly s1 = new Float32Array(MAX_PARTICLES);
  private readonly c0 = new Float32Array(MAX_PARTICLES * 3);
  private readonly c1 = new Float32Array(MAX_PARTICLES * 3);
  private readonly drag = new Float32Array(MAX_PARTICLES);
  private readonly grav = new Float32Array(MAX_PARTICLES);
  private count = 0;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;

  constructor() {
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setDrawRange(0, 0);
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uMap: { value: softDotTexture() }, uScale: { value: 600 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
  }

  /** Масштаб размера точки зависит от высоты холста в пикселях. */
  setViewportHeight(px: number, fovDeg: number): void {
    this.material.uniforms.uScale!.value = px / (2 * Math.tan((fovDeg * Math.PI) / 360));
  }

  get alive(): number {
    return this.count;
  }

  emit(p: ParticleSpec): void {
    if (this.count >= MAX_PARTICLES) return;
    const i = this.count++;
    this.pos.set([p.x, p.y, p.z], i * 3);
    this.vel.set([p.vx, p.vy, p.vz], i * 3);
    this.age[i] = 0;
    this.life[i] = p.life;
    this.s0[i] = p.size0;
    this.s1[i] = p.size1;
    this.c0.set([p.color0.r, p.color0.g, p.color0.b], i * 3);
    this.c1.set([p.color1.r, p.color1.g, p.color1.b], i * 3);
    this.drag[i] = p.drag ?? 0;
    this.grav[i] = p.gravity ?? 0;
  }

  update(dt: number): void {
    let i = 0;
    while (i < this.count) {
      this.age[i]! += dt;
      if (this.age[i]! >= this.life[i]!) {
        this.kill(i);
        continue;
      }
      const k = this.age[i]! / this.life[i]!;
      const d = Math.max(0, 1 - this.drag[i]! * dt);
      this.vel[i * 3]! *= d;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1]! * d + this.grav[i]! * dt;
      this.vel[i * 3 + 2]! *= d;
      this.pos[i * 3]! += this.vel[i * 3]! * dt;
      this.pos[i * 3 + 1]! += this.vel[i * 3 + 1]! * dt;
      this.pos[i * 3 + 2]! += this.vel[i * 3 + 2]! * dt;
      this.size[i] = this.s0[i]! + (this.s1[i]! - this.s0[i]!) * k;
      // Вспыхивает быстро, гаснет плавно
      const alpha = Math.min(1, k * 8) * (1 - k) ** 1.3;
      this.col[i * 4] = this.c0[i * 3]! + (this.c1[i * 3]! - this.c0[i * 3]!) * k;
      this.col[i * 4 + 1] = this.c0[i * 3 + 1]! + (this.c1[i * 3 + 1]! - this.c0[i * 3 + 1]!) * k;
      this.col[i * 4 + 2] = this.c0[i * 3 + 2]! + (this.c1[i * 3 + 2]! - this.c0[i * 3 + 2]!) * k;
      this.col[i * 4 + 3] = alpha;
      i++;
    }
    this.geometry.setDrawRange(0, this.count);
    for (const name of ['position', 'aColor', 'aSize']) {
      (this.geometry.getAttribute(name) as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  clear(): void {
    this.count = 0;
    this.geometry.setDrawRange(0, 0);
  }

  /** Убрать частицу, переложив на её место последнюю. */
  private kill(i: number): void {
    const last = --this.count;
    if (i === last) return;
    this.pos.copyWithin(i * 3, last * 3, last * 3 + 3);
    this.vel.copyWithin(i * 3, last * 3, last * 3 + 3);
    this.col.copyWithin(i * 4, last * 4, last * 4 + 4);
    this.c0.copyWithin(i * 3, last * 3, last * 3 + 3);
    this.c1.copyWithin(i * 3, last * 3, last * 3 + 3);
    this.age[i] = this.age[last]!;
    this.life[i] = this.life[last]!;
    this.s0[i] = this.s0[last]!;
    this.s1[i] = this.s1[last]!;
    this.size[i] = this.size[last]!;
    this.drag[i] = this.drag[last]!;
    this.grav[i] = this.grav[last]!;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
