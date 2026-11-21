/**
 * Сцена боя на Three.js: стол, свет, карты, частицы и очередь анимаций.
 *
 * Сцена не знает правил. На вход — события `BattleEvent` и боевые карты `BattleCard`
 * из контракта, на выход — колбэки для интерфейса поверх холста: какое событие играет,
 * где на экране зоны, по какой карте нажали.
 */
import * as THREE from 'three';
import type { BattleCard, BattleEvent, EnergyType, InstanceId, PlayerId, Zone } from '../contract';
import { applyEvent, emptyBoard, ownerOf, type Board } from './board';
import { FOV_DEG, gamePose, introPose, outroPose, type CameraPose, type FrameMargins, DEFAULT_MARGINS } from './camera';
import { CardMesh, cardMaterial, cardGeometry } from './card-mesh';
import { CARD_H, CARD_T, CARD_W, TABLE_HALF_X, TABLE_HALF_Z, attachedOffset, handSlot, zoneSlot, type Seat, type Slot } from './layout';
import { ENERGY_COLOR, SCENE_COLORS } from './palette';
import { Particles } from './particles';
import { EventQueue, clamp01, ease, phase, type PlaybackMode } from './timing';
import {
  cardBackTexture,
  coinFaceTexture,
  disposeFaceTextures,
  haloTexture,
  loadFaceTexture,
  placeholderTexture,
  playmatTextures,
  ringTexture,
} from './textures';

/** Точка зоны на экране, в CSS-пикселях холста. */
export interface ScreenAnchor {
  /** Середина карты по горизонтали. */
  x: number;
  /** Верхний и нижний край карты. */
  top: number;
  bottom: number;
  /** Ширина карты на экране. */
  w: number;
}

export type Anchors = Record<string, ScreenAnchor>;

export interface SceneStats {
  fps: number;
  frameMs: number;
  calls: number;
  triangles: number;
  particles: number;
}

export interface SceneCallbacks {
  /** Событие начало играть; `board` — стол уже после события. */
  onEventStart?(ev: BattleEvent, board: Board, durationMs: number): void;
  onEventEnd?(ev: BattleEvent, board: Board): void;
  /** Экранные точки зон: при смене размера и после вступления. */
  onLayout?(anchors: Anchors): void;
  onIntroDone?(): void;
  onCardClick?(id: InstanceId, docId: string | undefined): void;
}

export interface SceneOptions {
  seat: Seat;
  cards: ReadonlyMap<string, BattleCard>;
  mode: PlaybackMode;
  margins?: FrameMargins;
  callbacks: SceneCallbacks;
}

type Program = {
  update(t: number, dt: number): void;
  finish(): void;
};

interface Transform {
  pos: THREE.Vector3;
  yaw: number;
  /** Переворот вокруг длинной оси: 0 — лицом вверх, π — рубашкой. */
  flip: number;
  /** Наклон к камере (для показа карты в воздухе). */
  pitch: number;
  scale: number;
  visible: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);

export class BattleScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV_DEG, 1, 1, 600);
  private readonly root = new THREE.Group();
  private readonly particles = new Particles();
  private readonly cards = new Map<InstanceId, CardMesh>();
  private readonly decks: Record<PlayerId, THREE.Mesh>;
  private readonly discardStacks: Record<PlayerId, THREE.Mesh>;
  private readonly halo: THREE.Mesh;
  private readonly ring: THREE.Mesh;
  private readonly flashLight: THREE.PointLight;
  private coin: THREE.Mesh | null = null;
  private readonly queue: EventQueue;
  private board: Board = emptyBoard();
  private program: Program | null = null;
  private programEv: BattleEvent | null = null;
  private readonly lifted = new Set<InstanceId>();
  private readonly mode: { current: PlaybackMode };
  private readonly margins: FrameMargins;

  private game: CameraPose;
  private cameraMode: { kind: 'game' } | { kind: 'intro' | 'outro'; start: number; duration: number; win: boolean } = { kind: 'game' };
  private width = 1;
  private height = 1;
  private raf = 0;
  private last = 0;
  private disposed = false;
  private timeOffset = 0;
  private shake = { until: 0, start: 0, amp: 0 };
  private frameTimes: number[] = [];
  private lastStats: SceneStats = { fps: 0, frameMs: 0, calls: 0, triangles: 0, particles: 0 };
  private readonly raycaster = new THREE.Raycaster();
  private pointerDown: { x: number; y: number } | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly opts: SceneOptions,
  ) {
    this.mode = { current: opts.mode };
    this.margins = opts.margins ?? DEFAULT_MARGINS;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene.background = new THREE.Color(SCENE_COLORS.background);
    this.scene.add(this.root);
    this.game = gamePose(16 / 9, this.margins);

    this.buildTable();
    this.buildLights();
    this.root.add(this.particles.points);

    this.decks = { p1: this.buildStack(), p2: this.buildStack() };
    this.discardStacks = { p1: this.buildStack(true), p2: this.buildStack(true) };

    this.halo = new THREE.Mesh(
      new THREE.PlaneGeometry(CARD_W + 3, CARD_H + 3),
      new THREE.MeshBasicMaterial({
        map: haloTexture(),
        color: new THREE.Color(SCENE_COLORS.glowMine),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.halo.rotation.x = -Math.PI / 2;
    this.halo.visible = false;
    this.halo.renderOrder = 2;
    this.root.add(this.halo);

    this.ring = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: ringTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.ring.visible = false;
    this.ring.renderOrder = 11;
    this.root.add(this.ring);

    this.flashLight = new THREE.PointLight('#ffffff', 0, 40, 1.6);
    this.root.add(this.flashLight);

    this.queue = new EventQueue(
      {
        start: (ev, ms) => this.startEvent(ev, ms),
        end: (ev) => this.endEvent(ev),
      },
      opts.mode,
    );

    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointerup', this.onPointerUp);
    this.setCameraPose(this.game);
    this.last = this.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  /* ───────────── Публичное API ───────────── */

  push(events: readonly BattleEvent[]): void {
    this.queue.push(events);
    if (this.mode.current.speed === 'result') this.queue.flush();
  }

  setMode(mode: PlaybackMode): void {
    this.mode.current = mode;
    this.queue.setMode(mode);
    if (mode.speed === 'result') {
      this.queue.flush();
      if (this.cameraMode.kind === 'intro') this.finishIntro();
    }
  }

  get busy(): boolean {
    return this.queue.busy;
  }

  get currentBoard(): Board {
    return this.board;
  }

  /** Новая партия: стол пустой, камера в начале вступления. */
  reset(): void {
    this.queue.clear();
    this.program = null;
    this.programEv = null;
    for (const c of this.cards.values()) {
      this.root.remove(c.mesh);
      c.dispose();
    }
    this.cards.clear();
    this.lifted.clear();
    this.particles.clear();
    if (this.coin) this.coin.visible = false;
    this.board = emptyBoard();
    this.layoutStatic();
  }

  /** Облёт стола; длительность подбирается под раздачу и монетку. */
  startIntro(durationMs: number): void {
    const m = this.mode.current;
    if (m.reducedMotion || m.speed === 'result' || durationMs <= 0) {
      this.finishIntro();
      return;
    }
    const k = m.speed === 2 ? 0.5 : 1;
    this.cameraMode = { kind: 'intro', start: this.now(), duration: durationMs * k, win: true };
  }

  /** Концовка: короткий облёт при победе или поражении. */
  startOutro(win: boolean): void {
    const m = this.mode.current;
    if (m.reducedMotion || m.speed === 'result') return;
    this.cameraMode = { kind: 'outro', start: this.now(), duration: (m.speed === 2 ? 0.5 : 1) * 2600, win };
  }

  /** Вернуть игровую камеру (после концовки — новая партия). */
  toGameCamera(): void {
    this.cameraMode = { kind: 'game' };
    this.setCameraPose(this.game);
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.game = gamePose(this.camera.aspect, this.margins);
    this.particles.setViewportHeight(this.height * this.renderer.getPixelRatio(), FOV_DEG);
    if (this.cameraMode.kind === 'game') this.setCameraPose(this.game);
    this.emitLayout();
  }

  stats(): SceneStats {
    return this.lastStats;
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.style.transform = '';
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry && mesh.geometry !== cardGeometry()) mesh.geometry.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat?.dispose();
    });
    this.particles.dispose();
    disposeFaceTextures();
    this.renderer.dispose();
  }

  /* ───────────── Стол и свет ───────────── */

  private buildTable(): void {
    const { map, bump } = playmatTextures(this.opts.seat);
    const mat = new THREE.Mesh(
      new THREE.PlaneGeometry(TABLE_HALF_X * 2, TABLE_HALF_Z * 2),
      new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 1.2, roughness: 0.96, metalness: 0 }),
    );
    mat.rotation.x = -Math.PI / 2;
    mat.receiveShadow = true;
    this.root.add(mat);

    // Бортик: скруглённая рамка вокруг плеймата
    const outer = roundedRectShape(TABLE_HALF_X + 2.6, TABLE_HALF_Z + 2.6, 5.5);
    const hole = roundedRectShape(TABLE_HALF_X + 0.2, TABLE_HALF_Z + 0.2, 3.2);
    outer.holes.push(hole);
    const rimGeo = new THREE.ExtrudeGeometry(outer, {
      depth: 1.1,
      bevelEnabled: true,
      bevelThickness: 0.45,
      bevelSize: 0.5,
      bevelSegments: 3,
      curveSegments: 10,
    });
    rimGeo.rotateX(-Math.PI / 2);
    rimGeo.translate(0, -0.9, 0);
    const rim = new THREE.Mesh(rimGeo, new THREE.MeshStandardMaterial({ color: SCENE_COLORS.rim, roughness: 0.75, metalness: 0.1 }));
    rim.receiveShadow = true;
    this.root.add(rim);

    // Пол под столом, чтобы край не висел в пустоте
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshStandardMaterial({ color: '#06080d', roughness: 1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -4;
    this.root.add(floor);
  }

  private buildLights(): void {
    this.scene.add(new THREE.HemisphereLight('#9fb4dd', '#141a26', 1.1));
    const key = new THREE.SpotLight(SCENE_COLORS.keyLight, 4.2, 0, Math.PI / 4.6, 0.7, 0);
    key.position.set(0, 64, 16);
    key.target.position.set(0, 0, 2);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    key.shadow.radius = 6;
    key.shadow.camera.near = 30;
    key.shadow.camera.far = 120;
    this.scene.add(key, key.target);
    // Холодный контровой свет сзади: ребро карт и бортик читаются
    const rim = new THREE.DirectionalLight(SCENE_COLORS.fillLight, 0.5);
    rim.position.set(-20, 30, -60);
    this.scene.add(rim);
  }

  /** Стопка карт (колода, сброс): плита карты, растянутая по высоте. */
  private buildStack(face = false): THREE.Mesh {
    const m = cardMaterial(cardBackTexture());
    if (face) m.userData.uniforms.edgeColor.value.set('#aab1bd');
    const mesh = new THREE.Mesh(cardGeometry(), m);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.visible = false;
    this.root.add(mesh);
    return mesh;
  }

  /* ───────────── Карты ───────────── */

  private cardData(docId: string | undefined): BattleCard | undefined {
    return docId ? this.opts.cards.get(docId) : undefined;
  }

  private ensureCard(id: InstanceId): CardMesh {
    let c = this.cards.get(id);
    if (c) return c;
    c = new CardMesh(id, cardBackTexture());
    this.cards.set(id, c);
    this.root.add(c.mesh);
    c.mesh.visible = false;
    return c;
  }

  /** Лицо карты: скан нужного качества, пока грузится — табличка. */
  private updateFace(c: CardMesh, docId: string | undefined, quality: 'high' | 'low'): void {
    const key = `${docId ?? ''}|${quality}`;
    if (c.faceKey === key) return;
    c.faceKey = key;
    c.quality = quality;
    const data = this.cardData(docId);
    if (!docId || !data) {
      c.setFace(docId ? placeholderTexture(docId) : cardBackTexture());
      return;
    }
    const url = data.image?.[quality];
    if (!url) {
      c.setFace(placeholderTexture(data.name, data.hp));
      return;
    }
    // Пока грузится high — показываем low, если он уже есть, иначе табличку.
    if (c.material.map === cardBackTexture()) c.setFace(placeholderTexture(data.name, data.hp));
    void loadFaceTexture(url).then((t) => {
      if (this.disposed || c.faceKey !== key) return;
      if (t) c.setFace(t);
      else if (quality === 'high' && data.image?.low) {
        void loadFaceTexture(data.image.low).then((lt) => {
          if (lt && c.faceKey === key) c.setFace(lt);
        });
      } else c.setFace(placeholderTexture(data.name, data.hp));
    });
  }

  /** Где карта должна лежать по модели стола. */
  private restOf(id: InstanceId, board: Board = this.board): Transform {
    const card = board.cards[id];
    const hidden: Transform = { pos: new THREE.Vector3(), yaw: 0, flip: 0, pitch: 0, scale: 1, visible: false };
    if (!card) return hidden;
    const z = card.zone;
    if (z.kind === 'hand') {
      const p = board.players[z.player];
      const s = handSlot(z.player, Math.max(0, p.hand.indexOf(id)), p.hand.length, this.opts.seat);
      return { ...slotTransform(s), visible: false };
    }
    if (z.kind === 'deck') {
      // С верха стопки, рубашкой вверх
      const t = slotTransform(zoneSlot(z, this.opts.seat));
      t.pos.y = board.players[z.player].deck * 0.035 + 0.05;
      return { ...t, flip: Math.PI, visible: false };
    }
    if (z.kind === 'attached') {
      const host = board.cards[z.to];
      if (!host) return hidden;
      const h = this.restOf(z.to, board);
      const list = board.attached[z.to] ?? [];
      const idx = list.filter((x) => board.cards[x]?.zone.kind === 'attached' && (board.cards[x]!.zone as { as: string }).as === z.as).indexOf(id);
      const off = attachedOffset(Math.max(0, idx), z.as);
      // Энергию рисует интерфейс точками, на столе видны только инструменты.
      return {
        pos: h.pos.clone().add(new THREE.Vector3(off.dx * h.scale, off.dy, off.dz * h.scale)),
        yaw: h.yaw,
        flip: 0,
        pitch: 0,
        scale: h.scale * 0.6,
        visible: z.as === 'tool' && h.visible,
      };
    }
    const s = zoneSlot(z, this.opts.seat);
    const t = slotTransform(s);
    if (!card.docId) t.flip = Math.PI;
    if (z.kind === 'discard' || z.kind === 'lostZone') {
      const pile = board.players[z.player].discard;
      const i = pile.indexOf(id);
      const fromTop = pile.length - 1 - i;
      t.visible = fromTop < 2;
      t.pos.y = Math.max(0, pile.length - 1) * 0.03 + (fromTop === 0 ? 0.04 : 0);
      t.yaw += ((hash(id) % 9) - 4) * 0.012;
    }
    if (this.lifted.has(id)) {
      t.pos.y += 3.2;
      t.pitch = -0.35;
    }
    return t;
  }

  private applyTransform(c: CardMesh, t: Transform): void {
    c.mesh.visible = t.visible;
    c.mesh.position.copy(t.pos);
    c.mesh.rotation.set(t.pitch, t.yaw, t.flip);
    c.mesh.scale.setScalar(t.scale);
  }

  private currentTransform(c: CardMesh): Transform {
    return {
      pos: c.mesh.position.clone(),
      yaw: c.mesh.rotation.y,
      flip: c.mesh.rotation.z,
      pitch: c.mesh.rotation.x,
      scale: c.mesh.scale.x,
      visible: c.mesh.visible,
    };
  }

  /** Разложить все карты по местам и обновить стопки. */
  private layoutAll(except?: ReadonlySet<InstanceId>): void {
    for (const [id, c] of this.cards) {
      if (except?.has(id)) continue;
      if (!this.board.cards[id]) {
        c.mesh.visible = false;
        continue;
      }
      const zone = this.board.cards[id]!.zone;
      // Свою руку рисует интерфейс: лицо на столе ей не нужно
      if (zone.kind !== 'hand') this.updateFace(c, this.board.cards[id]!.docId, zone.kind === 'active' ? 'high' : 'low');
      this.applyTransform(c, this.restOf(id));
      c.uniforms.dim.value = this.board.knockedOut.includes(id) ? 1 : 0;
    }
    this.layoutStatic();
  }

  /** Колоды, стопки сброса и ореол своей активной карты. */
  private layoutStatic(): void {
    for (const p of ['p1', 'p2'] as const) {
      const pb = this.board.players[p];
      const deck = this.decks[p];
      const ds = zoneSlot({ kind: 'deck', player: p }, this.opts.seat);
      deck.visible = pb.deck > 0;
      const hDeck = Math.max(0.05, pb.deck * 0.035);
      deck.position.set(ds.x, 0, ds.z);
      deck.scale.set(1, hDeck / CARD_T, 1);
      deck.rotation.set(0, 0, 0);

      const disc = this.discardStacks[p];
      const n = pb.discard.length;
      const dz = zoneSlot({ kind: 'discard', player: p }, this.opts.seat);
      disc.visible = n > 2;
      disc.position.set(dz.x, 0, dz.z);
      disc.scale.set(dz.scale, Math.max(0.05, (n - 1) * 0.03) / CARD_T, dz.scale);
    }
    const me = this.opts.seat.me;
    const active = this.board.players[me].active;
    const myTurn = this.board.current === me;
    this.halo.visible = !!active && myTurn && !this.board.knockedOut.includes(active);
    if (active) {
      const s = zoneSlot({ kind: 'active', player: me }, this.opts.seat);
      this.halo.position.set(s.x, 0.012, s.z);
    }
  }

  /* ───────────── Очередь событий ───────────── */

  private startEvent(ev: BattleEvent, ms: number): void {
    const prev = this.board;
    this.board = applyEvent(prev, ev);
    // Переименованные временные карты: сетка переходит к новому ID
    for (const [id, c] of [...this.cards]) {
      if (!this.board.cards[id] && id.startsWith('anon:')) {
        const renamed = renamedFrom(prev, this.board, id, ev);
        if (renamed && !this.cards.has(renamed)) {
          this.cards.delete(id);
          this.cards.set(renamed, c);
          c.mesh.userData.cardId = renamed;
          c.id = renamed;
          if (this.lifted.delete(id)) this.lifted.add(renamed);
        }
      }
    }
    // Новые карты появляются там, откуда пришли.
    for (const id of Object.keys(this.board.cards)) {
      if (!this.cards.has(id)) {
        const c = this.ensureCard(id);
        const from = fromZoneOf(ev, id) ?? this.board.cards[id]!.zone;
        const fake: Board = { ...this.board, cards: { ...this.board.cards, [id]: { ...this.board.cards[id]!, zone: from } } };
        this.applyTransform(c, this.restOf(id, fake));
      }
    }
    // Карта ушла из призов — больше не приподнята
    for (const id of [...this.lifted]) if (this.board.cards[id]?.zone.kind !== 'prize') this.lifted.delete(id);
    this.programEv = ev;
    this.program = ms > 0 ? this.makeProgram(ev, prev, ms) : null;
    if (!this.program) this.layoutAll();
    else this.layoutAll(this.program ? involved(ev, prev, this.board) : undefined);
    this.opts.callbacks.onEventStart?.(ev, this.board, ms);
    if (ev.t === 'gameOver') this.startOutro(ev.winner === this.opts.seat.me);
  }

  private endEvent(ev: BattleEvent): void {
    this.program?.finish();
    this.program = null;
    this.programEv = null;
    this.layoutAll();
    this.opts.callbacks.onEventEnd?.(ev, this.board);
  }

  /* ───────────── Программы анимаций ───────────── */

  private makeProgram(ev: BattleEvent, prev: Board, ms: number): Program | null {
    const reduced = this.mode.current.reducedMotion;
    switch (ev.t) {
      case 'setupDeal':
        return this.programDeal(ev.player, prev, reduced);
      case 'move':
        return this.programMove([ev.card.id], reduced);
      case 'attachEnergy':
        return this.programAttach(ev.energy.id, ev.to, reduced);
      case 'playTrainer':
        return this.programShow(ev.card.id, reduced);
      case 'retreat':
        return this.programMove([ev.from, ev.to], reduced);
      case 'evolve':
        return this.programMove([ev.to.id], reduced);
      case 'coinFlip':
        return this.programCoin(ev.heads, reduced);
      case 'attack': {
        const target = ev.targets[0];
        if (!target) return null;
        if (reduced) return this.programFlash(target, colorOf(ev.energy));
        if (ev.archetype === 'fire') return this.programFire(ev.attacker, target, ev.energy, ms);
        return this.programTackle(ev.attacker, target, ev.energy, ms);
      }
      case 'damage':
        return this.programHit(ev.target, reduced);
      case 'heal':
        return this.programSparkle(ev.target, '#7dffb0', reduced);
      case 'condition':
        return this.programSparkle(ev.target, '#c58bff', reduced);
      case 'useAbility':
        return this.programSparkle(ev.source, '#9fd0ff', reduced);
      case 'knockout':
        return this.programKnockout(ev.target, reduced);
      case 'takePrize':
        return this.programPrize(ev.cards.map((c) => c.id), reduced);
      case 'reveal':
        return this.programMove(ev.cards.map((c) => c.id), reduced);
      case 'shuffle':
        return reduced ? null : this.programShuffle(ev.player);
      default:
        return null;
    }
  }

  /** Раздача: призы веером ложатся из колоды, рука улетает к краю стола. */
  private programDeal(player: PlayerId, prev: Board, reduced: boolean): Program {
    const ids = Object.keys(this.board.cards).filter((id) => !prev.cards[id]);
    const deck = slotTransform(zoneSlot({ kind: 'deck', player }, this.opts.seat));
    deck.pos.y = this.board.players[player].deck * 0.035 + 0.1;
    deck.flip = Math.PI;
    const n = ids.length;
    return {
      update: (t) => {
        ids.forEach((id, i) => {
          const c = this.cards.get(id);
          if (!c) return;
          const rest = this.restOf(id);
          const isHand = this.board.cards[id]?.zone.kind === 'hand';
          const to = isHand ? { ...rest, visible: true, flip: Math.PI } : rest;
          const start = (i / Math.max(1, n)) * 0.7;
          const k = phase(t, start, start + 0.3);
          if (k <= 0) {
            c.mesh.visible = false;
            return;
          }
          if (reduced) {
            this.applyTransform(c, { ...to, visible: !isHand || k < 1 });
            fade(c, k);
            return;
          }
          const tr = arc(deck, to, ease.outCubic(k), 5);
          tr.visible = !(isHand && k >= 1);
          this.applyTransform(c, tr);
        });
      },
      finish: () => ids.forEach((id) => this.cards.get(id) && fade(this.cards.get(id)!, 1)),
    };
  }

  /** Полёт карт между зонами по дуге, с переворотом, если меняется сторона. */
  private programMove(ids: InstanceId[], reduced: boolean): Program {
    const items = ids
      .map((id) => this.cards.get(id))
      .filter((c): c is CardMesh => !!c)
      .map((c) => {
        const from = this.currentTransform(c);
        const card = this.board.cards[c.id];
        const zone = card?.zone;
        // Из своей руки карта вылетает от нижнего края кадра
        if (!from.visible) {
          from.visible = true;
        }
        const to = this.restOf(c.id);
        const toHand = zone?.kind === 'hand';
        if (toHand) to.visible = true;
        if (card?.docId && zone?.kind !== 'prize') this.updateFace(c, card.docId, zone?.kind === 'active' ? 'high' : 'low');
        return { c, from, to, toHand };
      });
    return {
      update: (t) => {
        for (const { c, from, to, toHand } of items) {
          if (reduced) {
            const out = t < 0.5;
            this.applyTransform(c, out ? from : to);
            fade(c, out ? 1 - t * 2 : (t - 0.5) * 2);
            continue;
          }
          const k = ease.inOutCubic(t);
          const height = 3 + from.pos.distanceTo(to.pos) * 0.12;
          const tr = arc(from, to, k, height);
          if (toHand) tr.visible = t < 0.98;
          this.applyTransform(c, tr);
        }
      },
      finish: () => items.forEach(({ c }) => fade(c, 1)),
    };
  }

  /** Энергия летит к покемону и растворяется в нём; на месте — вспышка цвета энергии. */
  private programAttach(energyId: InstanceId, hostId: InstanceId, reduced: boolean): Program {
    const c = this.cards.get(energyId);
    const host = this.cards.get(hostId);
    const docId = this.board.cards[energyId]?.docId;
    const unit = this.cardData(docId)?.provides?.[0];
    const color = colorOf((Array.isArray(unit) ? unit[0] : unit) ?? 'Colorless');
    if (c) this.updateFace(c, docId, 'low');
    const from = c ? this.currentTransform(c) : null;
    if (from) {
      from.visible = true;
      from.flip = 0;
    }
    const to = host ? this.currentTransform(host) : null;
    let burst = false;
    return {
      update: (t) => {
        if (!c || !from || !to) return;
        if (reduced) {
          this.applyTransform(c, { ...to, scale: to.scale * 0.6, visible: t < 0.9 });
          fade(c, 1 - t);
          return;
        }
        const k = ease.inOutCubic(phase(t, 0, 0.8));
        const tr = arc(from, { ...to, scale: to.scale * 0.45, pos: to.pos.clone().add(new THREE.Vector3(0, 0.3, 0)) }, k, 4);
        tr.visible = t < 0.82;
        this.applyTransform(c, tr);
        if (t >= 0.8 && !burst) {
          burst = true;
          this.burst(to.pos, color, 90, 6, 0.55);
          if (host) host.uniforms.flash.value.copy(color);
        }
        if (host) host.uniforms.flashAmount.value = t >= 0.8 ? (1 - phase(t, 0.8, 1)) * 0.6 : 0;
      },
      finish: () => {
        if (c) fade(c, 1);
        if (host) host.uniforms.flashAmount.value = 0;
      },
    };
  }

  /** Тренер показывается над столом и уходит. */
  private programShow(id: InstanceId, reduced: boolean): Program {
    const c = this.cards.get(id);
    const docId = this.board.cards[id]?.docId;
    if (c) this.updateFace(c, docId, 'high');
    const from = c ? this.currentTransform(c) : null;
    const show: Transform = { pos: new THREE.Vector3(0, 9, 3), yaw: 0, flip: 0, pitch: -0.75, scale: 1.5, visible: true };
    return {
      update: (t) => {
        if (!c || !from) return;
        if (reduced) {
          this.applyTransform(c, show);
          fade(c, t < 0.2 ? t / 0.2 : t > 0.8 ? (1 - t) / 0.2 : 1);
          return;
        }
        if (t < 0.3) this.applyTransform(c, arc({ ...from, visible: true }, show, ease.outCubic(t / 0.3), 2));
        else if (t < 0.75) this.applyTransform(c, show);
        else {
          this.applyTransform(c, show);
          fade(c, 1 - phase(t, 0.75, 1));
        }
      },
      finish: () => c && fade(c, 1),
    };
  }

  /** Монетка: подлетает, крутится и ложится нужной стороной. */
  private programCoin(heads: boolean, reduced: boolean): Program {
    const coin = this.ensureCoin();
    const spins = 6;
    return {
      update: (t) => {
        coin.visible = true;
        const mats = coin.material as THREE.MeshStandardMaterial[];
        const alpha = t > 0.85 ? 1 - phase(t, 0.85, 1) : reduced ? Math.min(1, t * 5) : 1;
        for (const m of mats) m.opacity = alpha;
        if (reduced) {
          coin.position.set(0, 0.25, 0);
          coin.rotation.set(heads ? 0 : Math.PI, 0, 0);
          return;
        }
        const k = phase(t, 0, 0.78);
        const h = 13 * 4 * k * (1 - k);
        coin.position.set(0, 0.25 + h + (k >= 1 ? 0 : 0), 0);
        // Последний оборот кончается на нужной стороне: орёл — 0, решка — π.
        const end = spins * Math.PI * 2 + (heads ? 0 : Math.PI);
        const settle = k >= 1 ? Math.sin(phase(t, 0.78, 0.86) * Math.PI) * 0.12 * (1 - phase(t, 0.78, 0.86)) : 0;
        coin.rotation.set(ease.outQuad(k) * end + settle, 0.4, 0);
      },
      finish: () => {
        coin.visible = false;
      },
    };
  }

  private ensureCoin(): THREE.Mesh {
    if (this.coin) return this.coin;
    const side = new THREE.MeshStandardMaterial({ color: '#c9933d', roughness: 0.3, metalness: 0.9, transparent: true });
    const head = new THREE.MeshStandardMaterial({ map: coinFaceTexture(true), roughness: 0.35, metalness: 0.75, transparent: true });
    const tail = new THREE.MeshStandardMaterial({ map: coinFaceTexture(false), roughness: 0.35, metalness: 0.75, transparent: true });
    this.coin = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 0.32, 48), [side, head, tail]);
    this.coin.castShadow = true;
    this.coin.visible = false;
    this.root.add(this.coin);
    return this.coin;
  }

  /** Таран: замах назад, рывок к цели, удар с кольцом и стоп-кадром, возврат. */
  private programTackle(attackerId: InstanceId, targetId: InstanceId, energy: EnergyType, ms: number): Program {
    const a = this.cards.get(attackerId);
    const d = this.cards.get(targetId);
    if (!a || !d) return { update() {}, finish() {} };
    const restA = this.currentTransform(a);
    const restD = this.currentTransform(d);
    const dir = restD.pos.clone().sub(restA.pos).setY(0).normalize();
    const contact = restD.pos.clone().sub(dir.clone().multiplyScalar(CARD_H * 0.62));
    const color = colorOf(energy);
    const white = new THREE.Color('#ffffff');
    // Фазы в долях: замах 250, полёт 320, удар 150, стоп-кадр 80, возврат 300 (из 1100 мс)
    const total = 1100;
    const pW = 250 / total;
    const pL = pW + 320 / total;
    const pH = pL + 230 / total;
    let hit = false;
    return {
      update: (t) => {
        // Атакующая карта
        const back = restA.pos.clone().sub(dir.clone().multiplyScalar(2.2)).add(new THREE.Vector3(0, 1.6, 0));
        let pos: THREE.Vector3;
        let pitch = 0;
        if (t < pW) {
          const k = ease.outCubic(t / pW);
          pos = restA.pos.clone().lerp(back, k);
          pitch = 0.25 * k;
        } else if (t < pL) {
          const k = ease.inQuad(phase(t, pW, pL));
          pos = back.clone().lerp(contact.clone().setY(1.2), k);
          pitch = 0.25 - 0.55 * k;
          // Полосы скорости за картой
          for (let i = 0; i < 6; i++) {
            this.particles.emit({
              x: pos.x + (Math.random() - 0.5) * CARD_W,
              y: pos.y + Math.random() * 0.8,
              z: pos.z + (Math.random() - 0.5) * CARD_H * 0.6,
              vx: -dir.x * 18,
              vy: 0,
              vz: -dir.z * 18,
              life: 0.22,
              size0: 0.5,
              size1: 0.1,
              color0: white,
              color1: color,
              drag: 4,
            });
          }
        } else if (t < pH) {
          pos = contact.clone().setY(1.2);
          pitch = -0.3;
        } else {
          const k = ease.inOutCubic(phase(t, pH, 1));
          pos = contact.clone().setY(1.2).lerp(restA.pos, k);
          pitch = -0.3 * (1 - k);
        }
        this.applyTransform(a, { ...restA, pos, pitch: restA.pitch + pitch * -Math.sign(dir.z || 1) });

        // Цель
        if (t >= pL) {
          if (!hit) {
            hit = true;
            this.impact(restD.pos, color, 1, ms);
          }
          const k = phase(t, pL, 1);
          const push = Math.sin(Math.min(1, k * 2.2) * Math.PI) * 1.6 * (1 - k);
          const wobble = Math.sin(k * 40) * 0.06 * (1 - k);
          this.applyTransform(d, { ...restD, pos: restD.pos.clone().add(dir.clone().multiplyScalar(push)), yaw: restD.yaw + wobble });
          d.uniforms.flash.value.copy(white);
          d.uniforms.flashAmount.value = Math.max(0, 1 - k * 3) * 1.2;
        }
        this.updateRing(t, pL, 0.35);
      },
      finish: () => {
        d.uniforms.flashAmount.value = 0;
        this.ring.visible = false;
      },
    };
  }

  /** Пламя: заряд с углями, огненный шар по дуге, взрыв у цели. Цвет — из типа атаки. */
  private programFire(attackerId: InstanceId, targetId: InstanceId, energy: EnergyType, ms: number): Program {
    const a = this.cards.get(attackerId);
    const d = this.cards.get(targetId);
    if (!a || !d) return { update() {}, finish() {} };
    const restA = this.currentTransform(a);
    const restD = this.currentTransform(d);
    const base = colorOf(energy);
    const core = base.clone().lerp(new THREE.Color('#fff4c2'), 0.7);
    const smoke = base.clone().multiplyScalar(0.25);
    const start = restA.pos.clone().add(new THREE.Vector3(0, 2.2, 0));
    const end = restD.pos.clone().add(new THREE.Vector3(0, 1.2, 0));
    const ctrl = start.clone().lerp(end, 0.5).add(new THREE.Vector3(9, 8, 0));
    const total = 1300;
    const pC = 300 / total;
    const pF = pC + 480 / total;
    const pH = pF + 230 / total;
    let hit = false;
    const ball = new THREE.Vector3();
    return {
      update: (t, dt) => {
        // Заряд: карта светится, вокруг поднимаются угли
        const charge = t < pC ? t / pC : Math.max(0, 1 - phase(t, pC, pC + 0.15));
        a.uniforms.flash.value.copy(base);
        a.uniforms.flashAmount.value = charge * 0.9;
        this.applyTransform(a, { ...restA, pos: restA.pos.clone().add(new THREE.Vector3(0, charge * 0.8, 0)) });
        if (t < pC) {
          const n = Math.ceil(dt * 260);
          for (let i = 0; i < n; i++) {
            const ang = Math.random() * Math.PI * 2;
            const r = 3.5 + Math.random() * 1.5;
            this.particles.emit({
              x: restA.pos.x + Math.cos(ang) * r,
              y: 0.3 + Math.random(),
              z: restA.pos.z + Math.sin(ang) * r * 1.2,
              vx: -Math.cos(ang) * 2,
              vy: 4 + Math.random() * 4,
              vz: -Math.sin(ang) * 2,
              life: 0.6,
              size0: 0.7,
              size1: 0.15,
              color0: core,
              color1: base,
              drag: 1.5,
            });
          }
        }
        // Полёт огненного шара по квадратичной кривой
        if (t >= pC && t < pF) {
          const k = ease.inQuad(phase(t, pC, pF));
          bezier(start, ctrl, end, k, ball);
          const n = Math.ceil(dt * 2200);
          for (let i = 0; i < n; i++) {
            const jitter = 1.1;
            this.particles.emit({
              x: ball.x + (Math.random() - 0.5) * jitter,
              y: ball.y + (Math.random() - 0.5) * jitter,
              z: ball.z + (Math.random() - 0.5) * jitter,
              vx: (Math.random() - 0.5) * 3,
              vy: 1.5 + Math.random() * 2,
              vz: (Math.random() - 0.5) * 3,
              life: 0.4 + Math.random() * 0.4,
              size0: 3.6 + Math.random() * 2.2,
              size1: 0.6,
              color0: i % 4 === 0 ? core : base,
              color1: smoke,
              drag: 2,
              gravity: 3,
            });
          }
          // Ядро
          this.particles.emit({ x: ball.x, y: ball.y, z: ball.z, vx: 0, vy: 0, vz: 0, life: 0.09, size0: 6.5, size1: 5, color0: core, color1: core });
          this.particles.emit({ x: ball.x, y: ball.y, z: ball.z, vx: 0, vy: 0, vz: 0, life: 0.12, size0: 10, size1: 7, color0: base, color1: smoke });
          this.flashLight.color.copy(base);
          this.flashLight.position.copy(ball);
          this.flashLight.intensity = 60 * k + 20;
        }
        if (t >= pF) {
          if (!hit) {
            hit = true;
            this.impact(end, base, 1.4, ms, core, smoke);
          }
          const k = phase(t, pF, 1);
          d.uniforms.flash.value.copy(base);
          d.uniforms.flashAmount.value = (1 - k) * (1.1 + Math.sin(k * 50) * 0.3);
          const shakeK = phase(t, pF, pH);
          const wobble = Math.sin(shakeK * 60) * 0.25 * (1 - shakeK);
          this.applyTransform(d, { ...restD, pos: restD.pos.clone().add(new THREE.Vector3(wobble, 0, 0)) });
          this.flashLight.intensity = Math.max(0, 140 * (1 - k * 2.5));
          this.flashLight.position.copy(end).add(new THREE.Vector3(0, 3, 0));
          // Тлеющие угли после взрыва
          if (k < 0.8 && Math.random() < 0.6) {
            this.particles.emit({
              x: end.x + (Math.random() - 0.5) * CARD_W,
              y: 0.6,
              z: end.z + (Math.random() - 0.5) * CARD_H,
              vx: 0,
              vy: 3 + Math.random() * 2,
              vz: 0,
              life: 0.7,
              size0: 0.5,
              size1: 0.1,
              color0: core,
              color1: base,
            });
          }
        }
        this.updateRing(t, pF, 0.3);
      },
      finish: () => {
        a.uniforms.flashAmount.value = 0;
        d.uniforms.flashAmount.value = 0;
        this.flashLight.intensity = 0;
        this.ring.visible = false;
      },
    };
  }

  /** Попадание: взрыв частиц, кольцо, вспышка света и тряска сцены. */
  private impact(at: THREE.Vector3, color: THREE.Color, power: number, ms: number, core?: THREE.Color, smoke?: THREE.Color): void {
    this.burst(at, core ?? new THREE.Color('#ffffff'), Math.round(520 * power), 24 * power, 0.6, color, 1.4);
    if (smoke) this.burst(at, color, Math.round(260 * power), 9, 0.9, smoke, 4.5, 3);
    this.ringAt = at.clone();
    this.ringColor = color;
    this.flashLight.color.copy(color);
    this.flashLight.position.copy(at).add(new THREE.Vector3(0, 3, 0));
    this.flashLight.intensity = 120 * power;
    // Тряска: несколько пикселей на 100–200 мс (не при «уменьшить движение» — туда не дойдёт)
    this.startShake(4 + 2 * power, Math.min(200, Math.max(100, ms * 0.14)));
  }

  private ringAt: THREE.Vector3 | null = null;
  private ringColor = new THREE.Color('#ffffff');

  private updateRing(t: number, from: number, len: number): void {
    if (!this.ringAt || t < from) {
      this.ring.visible = false;
      return;
    }
    const k = phase(t, from, from + len);
    this.ring.visible = k < 1;
    const s = 2 + k * 18;
    this.ring.scale.set(s, s, s);
    this.ring.position.copy(this.ringAt).setY(0.6);
    this.ring.quaternion.copy(this.camera.quaternion);
    const m = this.ring.material as THREE.MeshBasicMaterial;
    m.color.copy(this.ringColor);
    m.opacity = (1 - k) ** 1.5;
  }

  private burst(
    at: THREE.Vector3,
    color: THREE.Color,
    count: number,
    speed: number,
    life: number,
    color1?: THREE.Color,
    size0 = 0.9,
    gravity = -10,
  ): void {
    for (let i = 0; i < count; i++) {
      const v = randomDir().multiplyScalar(speed * (0.3 + Math.random() * 0.7));
      v.y = Math.abs(v.y) * 0.8 + 1;
      this.particles.emit({
        x: at.x,
        y: at.y + 0.5,
        z: at.z,
        vx: v.x,
        vy: v.y,
        vz: v.z,
        life: life * (0.5 + Math.random() * 0.8),
        size0: size0 * (0.6 + Math.random()),
        size1: 0.05,
        color0: color,
        color1: color1 ?? color,
        drag: 2.5,
        gravity,
      });
    }
  }

  /** Урон: короткая красная вспышка (число урона рисует интерфейс). */
  private programHit(targetId: InstanceId, reduced: boolean): Program {
    const d = this.cards.get(targetId);
    const red = new THREE.Color('#ff3b30');
    return {
      update: (t) => {
        if (!d) return;
        d.uniforms.flash.value.copy(red);
        d.uniforms.flashAmount.value = (reduced ? 0.5 : 0.8) * Math.max(0, 1 - t * 2.5);
      },
      finish: () => d && (d.uniforms.flashAmount.value = 0),
    };
  }

  /** При «уменьшить движение» вместо атаки — только вспышка на цели. */
  private programFlash(targetId: InstanceId, color: THREE.Color): Program {
    const d = this.cards.get(targetId);
    return {
      update: (t) => {
        if (!d) return;
        d.uniforms.flash.value.copy(color);
        d.uniforms.flashAmount.value = Math.sin(t * Math.PI) * 0.9;
      },
      finish: () => d && (d.uniforms.flashAmount.value = 0),
    };
  }

  private programSparkle(id: InstanceId, hex: string, reduced: boolean): Program {
    const c = this.cards.get(id);
    const color = new THREE.Color(hex);
    let done = false;
    return {
      update: (t) => {
        if (!c) return;
        c.uniforms.flash.value.copy(color);
        c.uniforms.flashAmount.value = Math.sin(t * Math.PI) * 0.5;
        if (!done && !reduced) {
          done = true;
          this.burst(c.mesh.position, color, 120, 5, 0.9, color, 0.6, 6);
        }
      },
      finish: () => c && (c.uniforms.flashAmount.value = 0),
    };
  }

  /** Нокаут: карта тускнеет, вздрагивает и приподнимается — дальше её уносит `move`. */
  private programKnockout(id: InstanceId, reduced: boolean): Program {
    const c = this.cards.get(id);
    if (!c) return { update() {}, finish() {} };
    const rest = this.currentTransform(c);
    const grey = new THREE.Color('#9aa3b2');
    let dust = false;
    return {
      update: (t) => {
        c.uniforms.dim.value = ease.outQuad(phase(t, 0, 0.45));
        if (reduced) return;
        const k = phase(t, 0.1, 0.5);
        const shake = Math.sin(k * 55) * 0.18 * (1 - k);
        const lift = ease.outCubic(phase(t, 0.5, 1)) * 1.4;
        this.applyTransform(c, { ...rest, pos: rest.pos.clone().add(new THREE.Vector3(shake, lift, 0)), yaw: rest.yaw + lift * 0.08 });
        if (!dust && t > 0.12) {
          dust = true;
          this.burst(rest.pos, grey, 140, 7, 1.0, new THREE.Color('#2a2f38'), 1.4, -2);
        }
      },
      finish: () => {
        c.uniforms.dim.value = 1;
      },
    };
  }

  /** Приз: карта приподнимается и вспыхивает золотом, потом её уносит `move` в руку. */
  private programPrize(ids: InstanceId[], reduced: boolean): Program {
    const gold = new THREE.Color(SCENE_COLORS.prizeGlow);
    const items = ids.map((id) => this.cards.get(id)).filter((c): c is CardMesh => !!c);
    const rests = items.map((c) => this.currentTransform(c));
    let sparkled = false;
    return {
      update: (t) => {
        items.forEach((c, i) => {
          const rest = rests[i]!;
          const k = ease.outBack(clamp01(t * 1.6));
          if (!reduced) this.applyTransform(c, { ...rest, pos: rest.pos.clone().add(new THREE.Vector3(0, 3.2 * k, 0)), pitch: -0.35 * k });
          c.uniforms.flash.value.copy(gold);
          c.uniforms.flashAmount.value = 0.8 * Math.sin(Math.min(1, t * 1.4) * Math.PI) + 0.15;
          if (!sparkled && t > 0.3 && !reduced) {
            this.burst(rest.pos.clone().add(new THREE.Vector3(0, 3, 0)), gold, 110, 5, 0.9, gold, 0.6, 4);
          }
        });
        if (t > 0.3) sparkled = true;
      },
      finish: () => {
        items.forEach((c) => {
          this.lifted.add(c.id);
          c.uniforms.flashAmount.value = 0.25;
        });
      },
    };
  }

  private programShuffle(player: PlayerId): Program {
    const deck = this.decks[player];
    const base = deck.position.clone();
    return {
      update: (t) => {
        deck.position.x = base.x + Math.sin(t * Math.PI * 6) * 0.5 * (1 - t);
        deck.rotation.y = Math.sin(t * Math.PI * 8) * 0.06 * (1 - t);
      },
      finish: () => {
        deck.position.copy(base);
        deck.rotation.y = 0;
      },
    };
  }

  /* ───────────── Камера, тряска, кадр ───────────── */

  private setCameraPose(p: CameraPose): void {
    this.camera.position.copy(p.position);
    this.camera.up.copy(UP);
    this.camera.lookAt(p.target);
    this.camera.updateMatrixWorld(true);
  }

  private finishIntro(): void {
    this.cameraMode = { kind: 'game' };
    this.setCameraPose(this.game);
    this.emitLayout();
    this.opts.callbacks.onIntroDone?.();
  }

  private startShake(px: number, ms: number): void {
    if (this.mode.current.reducedMotion) return;
    const now = this.now();
    this.shake = { start: now, until: now + ms, amp: px };
  }

  private applyShake(now: number): void {
    if (now >= this.shake.until) {
      if (this.canvas.style.transform) this.canvas.style.transform = '';
      return;
    }
    const k = 1 - (now - this.shake.start) / (this.shake.until - this.shake.start);
    const a = this.shake.amp * k;
    const x = (Math.random() * 2 - 1) * a;
    const y = (Math.random() * 2 - 1) * a;
    this.canvas.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }

  private frame = (now: number): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    this.step(now + this.timeOffset);
    this.measure(now);
  };

  /** Часы сцены: время браузера плюс сдвиг после замера. */
  private now(): number {
    return performance.now() + this.timeOffset;
  }

  /**
   * Замер без цикла кадров браузера (скрытая вкладка не даёт честных к/с): `frames` кадров
   * подряд по 1/60 с виртуального времени, каждый с ожиданием видеокарты. Возвращает средние
   * мс на кадр (процессор + видеокарта) и вызовы отрисовки. Только для отладки.
   */
  benchmark(frames = 120): { msPerFrame: number; fpsPossible: number; calls: number; particlesMax: number } {
    cancelAnimationFrame(this.raf);
    const gl = this.renderer.getContext();
    const px = new Uint8Array(4);
    let virtual = this.now();
    let calls = 0;
    let particlesMax = 0;
    const t0 = performance.now();
    for (let i = 0; i < frames; i++) {
      virtual += 1000 / 60;
      this.step(virtual);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      calls = Math.max(calls, this.renderer.info.render.calls);
      particlesMax = Math.max(particlesMax, this.particles.alive);
    }
    const ms = (performance.now() - t0) / frames;
    // Виртуальное время ушло вперёд: дальше часы сцены идут с этим сдвигом
    this.timeOffset = virtual - performance.now();
    this.last = virtual;
    this.raf = requestAnimationFrame(this.frame);
    return { msPerFrame: ms, fpsPossible: 1000 / ms, calls, particlesMax };
  }

  private step(now: number): void {
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;

    if (this.cameraMode.kind !== 'game') {
      const k = (now - this.cameraMode.start) / this.cameraMode.duration;
      if (this.cameraMode.kind === 'intro') {
        if (k >= 1) this.finishIntro();
        else this.setCameraPose(introPose(k, this.game));
      } else {
        this.setCameraPose(outroPose(Math.min(1, k), this.game, this.cameraMode.win));
      }
    }

    this.queue.tick(now);
    const t = this.queue.progress(now);
    if (this.program && t !== null) this.program.update(t, dt);

    // Ореол своей активной карты дышит
    if (this.halo.visible) {
      (this.halo.material as THREE.MeshBasicMaterial).opacity = 0.55 + Math.sin(now / 420) * 0.2;
    }
    this.particles.update(dt);
    this.applyShake(now);
    this.renderer.render(this.scene, this.camera);
  }

  private measure(now: number): void {
    this.frameTimes.push(now);
    while (this.frameTimes.length && now - this.frameTimes[0]! > 1000) this.frameTimes.shift();
    const n = this.frameTimes.length;
    const span = n > 1 ? now - this.frameTimes[0]! : 0;
    const info = this.renderer.info.render;
    this.lastStats = {
      fps: span > 0 ? ((n - 1) * 1000) / span : 0,
      frameMs: n > 1 ? span / (n - 1) : 0,
      calls: info.calls,
      triangles: info.triangles,
      particles: this.particles.alive,
    };
  }

  /* ───────────── Экранные точки для интерфейса ───────────── */

  private emitLayout(): void {
    const cb = this.opts.callbacks.onLayout;
    if (!cb || this.cameraMode.kind === 'intro') return;
    const cam = this.camera.clone();
    const pose = this.game;
    cam.position.copy(pose.position);
    cam.lookAt(pose.target);
    cam.updateMatrixWorld(true);
    const anchors: Anchors = {};
    const put = (key: string, s: Slot) => {
      const w = (CARD_W * s.scale) / 2;
      const h = (CARD_H * s.scale) / 2;
      const top = this.project(cam, new THREE.Vector3(s.x, 0, s.z - h));
      const bottom = this.project(cam, new THREE.Vector3(s.x, 0, s.z + h));
      const left = this.project(cam, new THREE.Vector3(s.x - w, 0, s.z + h));
      const right = this.project(cam, new THREE.Vector3(s.x + w, 0, s.z + h));
      anchors[key] = { x: (left.x + right.x) / 2, top: top.y, bottom: bottom.y, w: right.x - left.x };
    };
    const seat = this.opts.seat;
    for (const p of ['p1', 'p2'] as const) {
      put(`active:${p}`, zoneSlot({ kind: 'active', player: p }, seat));
      for (let i = 0; i < 5; i++) put(`bench:${p}:${i}`, zoneSlot({ kind: 'bench', player: p, slot: i }, seat));
      put(`deck:${p}`, zoneSlot({ kind: 'deck', player: p }, seat));
      put(`discard:${p}`, zoneSlot({ kind: 'discard', player: p }, seat));
      for (let i = 0; i < 6; i++) put(`prize:${p}:${i}`, zoneSlot({ kind: 'prize', player: p, slot: i }, seat));
    }
    put('stadium', zoneSlot({ kind: 'stadium' }, seat));
    cb(anchors);
  }

  private project(cam: THREE.Camera, v: THREE.Vector3): { x: number; y: number } {
    const p = v.clone().project(cam);
    return { x: ((p.x + 1) / 2) * this.width, y: ((1 - p.y) / 2) * this.height };
  }

  /* ───────────── Нажатие по карте ───────────── */

  private onPointerDown = (e: PointerEvent): void => {
    this.pointerDown = { x: e.clientX, y: e.clientY };
  };

  private onPointerUp = (e: PointerEvent): void => {
    const down = this.pointerDown;
    this.pointerDown = null;
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const meshes = [...this.cards.values()].filter((c) => c.mesh.visible).map((c) => c.mesh);
    const hit = this.raycaster.intersectObjects(meshes, false)[0];
    const id = hit?.object.userData.cardId as string | undefined;
    if (!id) return;
    const docId = this.board.cards[id]?.docId;
    // Скрытая карта (рубашкой) не открывается
    if (docId && !this.lifted.has(id) && this.board.cards[id]?.zone.kind !== 'prize') this.opts.callbacks.onCardClick?.(id, docId);
  };
}

/* ───────────── Помощники ───────────── */

function slotTransform(s: Slot): Transform {
  return { pos: new THREE.Vector3(s.x, s.y + 0.01, s.z), yaw: s.yaw, flip: s.faceUp ? 0 : Math.PI, pitch: 0, scale: s.scale, visible: true };
}

/** Промежуточное положение на дуге: подъём по синусу, переворот по пути. */
function arc(from: Transform, to: Transform, k: number, height: number): Transform {
  const pos = from.pos.clone().lerp(to.pos, k);
  pos.y += Math.sin(k * Math.PI) * height;
  return {
    pos,
    yaw: from.yaw + (to.yaw - from.yaw) * k,
    flip: from.flip + (to.flip - from.flip) * k,
    pitch: from.pitch + (to.pitch - from.pitch) * k + Math.sin(k * Math.PI) * -0.25,
    scale: from.scale + (to.scale - from.scale) * k,
    visible: true,
  };
}

/** Прозрачность карты (только для «уменьшить движение» и исчезновений). */
function fade(c: CardMesh, alpha: number): void {
  const a = clamp01(alpha);
  const m = c.material;
  const transparent = a < 0.999;
  if (m.transparent !== transparent) {
    m.transparent = transparent;
    m.needsUpdate = true;
  }
  m.opacity = a;
  c.mesh.castShadow = a > 0.5;
}

function bezier(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, t: number, out: THREE.Vector3): THREE.Vector3 {
  const u = 1 - t;
  out.set(
    u * u * a.x + 2 * u * t * b.x + t * t * c.x,
    u * u * a.y + 2 * u * t * b.y + t * t * c.y,
    u * u * a.z + 2 * u * t * b.z + t * t * c.z,
  );
  return out;
}

function randomDir(): THREE.Vector3 {
  const u = Math.random() * 2 - 1;
  const th = Math.random() * Math.PI * 2;
  const r = Math.sqrt(1 - u * u);
  return new THREE.Vector3(r * Math.cos(th), u, r * Math.sin(th));
}

function colorOf(energy: EnergyType): THREE.Color {
  return new THREE.Color(ENERGY_COLOR[energy] ?? ENERGY_COLOR.Colorless);
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function roundedRectShape(hx: number, hz: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-hx + r, -hz);
  s.lineTo(hx - r, -hz);
  s.quadraticCurveTo(hx, -hz, hx, -hz + r);
  s.lineTo(hx, hz - r);
  s.quadraticCurveTo(hx, hz, hx - r, hz);
  s.lineTo(-hx + r, hz);
  s.quadraticCurveTo(-hx, hz, -hx, hz - r);
  s.lineTo(-hx, -hz + r);
  s.quadraticCurveTo(-hx, -hz, -hx + r, -hz);
  return s;
}

/** Откуда пришла новая карта события (чтобы сетка появилась там, а не в зоне назначения). */
function fromZoneOf(ev: BattleEvent, id: InstanceId): Zone | null {
  switch (ev.t) {
    case 'move':
      return ev.card.id === id ? ev.from : null;
    case 'attachEnergy':
      return ev.energy.id === id ? ev.energy.zone : null;
    case 'playTrainer':
      return ev.card.id === id ? ev.card.zone : null;
    case 'evolve':
      return ev.to.id === id ? ev.to.zone : null;
    case 'setupDeal':
      return { kind: 'deck', player: ev.player };
    default:
      return null;
  }
}

/** Временная карта `anon:…` получила настоящий ID — какой. */
function renamedFrom(prev: Board, next: Board, anon: InstanceId, ev: BattleEvent): InstanceId | null {
  const realId = ev.t === 'move' ? ev.card.id : ev.t === 'attachEnergy' ? ev.energy.id : ev.t === 'playTrainer' ? ev.card.id : null;
  if (!realId || prev.cards[realId] || !next.cards[realId]) return null;
  return prev.cards[anon] ? realId : null;
}

/** Карты, которыми управляет программа события (остальные сразу встают на место). */
function involved(ev: BattleEvent, prev: Board, next: Board): Set<InstanceId> {
  const s = new Set<InstanceId>();
  switch (ev.t) {
    case 'move':
      s.add(ev.card.id);
      break;
    case 'attachEnergy':
      s.add(ev.energy.id).add(ev.to);
      break;
    case 'playTrainer':
      s.add(ev.card.id);
      break;
    case 'retreat':
      s.add(ev.from).add(ev.to);
      break;
    case 'evolve':
      s.add(ev.to.id).add(ev.from);
      break;
    case 'attack':
      s.add(ev.attacker);
      ev.targets.forEach((x) => s.add(x));
      break;
    case 'knockout':
      s.add(ev.target);
      break;
    case 'takePrize':
      ev.cards.forEach((c) => s.add(c.id));
      break;
    case 'reveal':
      ev.cards.forEach((c) => s.add(c.id));
      break;
    case 'setupDeal':
      Object.keys(next.cards)
        .filter((id) => !prev.cards[id])
        .forEach((id) => s.add(id));
      break;
  }
  return s;
}

export { ownerOf };
