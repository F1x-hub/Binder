/**
 * Длительности анимаций и очередь событий. Без three.js: время подаётся снаружи,
 * поэтому очередь проверяется тестами на поддельных часах.
 *
 * Очередь не блокирует ввод: интерфейс принимает нажатия, пока анимации играют,
 * а новые события просто встают в конец. Движок анимаций не ждёт (см. контракт).
 */
import type { BattleEvent } from '../contract';

/** ×1, ×2 или «только итог» — без анимаций, сразу конечное состояние. */
export type Speed = 1 | 2 | 'result';

export interface PlaybackMode {
  speed: Speed;
  /** prefers-reduced-motion: только короткие появления и исчезновения. */
  reducedMotion: boolean;
}

/** Самая длинная анимация при «уменьшить движение»: появление или исчезновение. */
export const REDUCED_MAX_MS = 240;

/**
 * Длительность программы при ×1, мс. Тайминг удара из плана: замах 250, полёт 300–500,
 * попадание 150 и стоп-кадр 80, число урона 600, полоса здоровья 400.
 */
export function baseDuration(ev: BattleEvent): number {
  switch (ev.t) {
    case 'setupDeal':
      return 380 + 90 * (ev.prizes.length + ev.hand.length);
    case 'reveal':
      return ev.cards.length ? 600 : 0;
    case 'coinFlip':
      return 1700;
    case 'turnStart':
      return 900;
    case 'move':
      // Карта «открылась» в той же руке — лететь некуда
      return ev.from.kind === 'hand' && ev.to.kind === 'hand' && ev.from.player === ev.to.player ? 0 : 520;
    case 'shuffle':
      return 500;
    case 'evolve':
      return 850;
    case 'attachEnergy':
      return 560;
    case 'playTrainer':
      return 900;
    case 'useAbility':
      return 700;
    case 'retreat':
      return 750;
    case 'attack':
      return attackDuration(ev.archetype);
    case 'damage':
      return 700;
    case 'heal':
      return 650;
    case 'condition':
      return 550;
    case 'knockout':
      return 1000;
    case 'takePrize':
      return 450 + 350 * ev.cards.length;
    case 'manualEffect':
    case 'log':
      return 0;
    case 'gameOver':
      return 2600;
  }
}

/** Замах + полёт + попадание + стоп-кадр + возврат. */
export function attackDuration(archetype: string): number {
  switch (archetype) {
    case 'tackle':
      return 250 + 320 + 150 + 80 + 300; // 1100
    case 'fire':
      return 300 + 480 + 150 + 80 + 290; // 1300
    default:
      return 1100;
  }
}

/** Сколько займёт событие с учётом скорости и «уменьшить движение». */
export function eventDuration(ev: BattleEvent, mode: PlaybackMode): number {
  if (mode.speed === 'result') return 0;
  const base = baseDuration(ev);
  if (base === 0) return 0;
  if (mode.reducedMotion) return Math.min(REDUCED_MAX_MS, base);
  return mode.speed === 2 ? base / 2 : base;
}

export interface QueueHandlers {
  /** Событие начало играть; `durationMs` — сколько оно займёт. */
  start(ev: BattleEvent, durationMs: number): void;
  /** Событие доиграло (или было промотано). */
  end(ev: BattleEvent): void;
}

/**
 * Очередь анимаций: проигрывает события строго по порядку, по одному.
 * `tick(now)` вызывается из цикла кадров; события с нулевой длительностью
 * проходят за один тик все подряд.
 */
export class EventQueue {
  private pending: BattleEvent[] = [];
  private current: { ev: BattleEvent; startedAt: number; duration: number } | null = null;

  constructor(
    private handlers: QueueHandlers,
    private mode: PlaybackMode,
  ) {}

  push(events: readonly BattleEvent[]): void {
    this.pending.push(...events);
  }

  setMode(mode: PlaybackMode): void {
    this.mode = mode;
  }

  /** Сколько событий ещё не доиграло (вместе с текущим). */
  get size(): number {
    return this.pending.length + (this.current ? 1 : 0);
  }

  get busy(): boolean {
    return this.size > 0;
  }

  /** Доля текущего события 0…1 или null, если очередь стоит. */
  progress(now: number): number | null {
    if (!this.current) return null;
    if (this.current.duration <= 0) return 1;
    return Math.min(1, (now - this.current.startedAt) / this.current.duration);
  }

  tick(now: number): void {
    // Защита от бесконечного цикла, если кто-то в обработчике всё время добавляет события.
    for (let guard = 0; guard < 10_000; guard++) {
      if (this.current) {
        if (now - this.current.startedAt < this.current.duration) return;
        const done = this.current.ev;
        this.current = null;
        this.handlers.end(done);
      }
      const next = this.pending.shift();
      if (!next) return;
      const duration = eventDuration(next, this.mode);
      this.current = { ev: next, startedAt: now, duration };
      this.handlers.start(next, duration);
    }
  }

  /** Доиграть всё сразу: текущее и ждущие события заканчиваются в этот же момент. */
  flush(): void {
    if (this.current) {
      const done = this.current.ev;
      this.current = null;
      this.handlers.end(done);
    }
    while (this.pending.length) {
      const next = this.pending.shift()!;
      this.handlers.start(next, 0);
      this.handlers.end(next);
    }
  }

  /** Выбросить всё без проигрыша (новая партия). */
  clear(): void {
    this.pending = [];
    this.current = null;
  }
}

/* ───────────── Сглаживания ───────────── */

export const ease = {
  linear: (t: number) => t,
  inQuad: (t: number) => t * t,
  outQuad: (t: number) => 1 - (1 - t) * (1 - t),
  inOutQuad: (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
  outCubic: (t: number) => 1 - (1 - t) ** 3,
  inCubic: (t: number) => t * t * t,
  inOutCubic: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  outBack: (t: number) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
  },
  inBack: (t: number) => {
    const c1 = 1.70158;
    return (c1 + 1) * t * t * t - c1 * t * t;
  },
};

export function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

/** Доля отрезка [a, b] внутри общего 0…1 (для фаз одной программы). */
export function phase(t: number, a: number, b: number): number {
  return clamp01((t - a) / (b - a));
}
