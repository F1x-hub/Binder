/**
 * Режиссёр демо: подаёт сцене шаги сценария и ждёт нажатий игрока.
 * В настоящем бою на его месте будет движок правил; сцена разницы не заметит.
 */
import type { BattleEvent } from '../contract';
import { eventDuration, type PlaybackMode } from '../scene/timing';
import { DEMO_STEPS, INTRO_EVENTS, effectOnlyEvents, finisherEvents, type DemoStep } from './script';

export interface DirectorTarget {
  push(events: readonly BattleEvent[]): void;
  readonly busy: boolean;
  startIntro(durationMs: number): void;
  reset(): void;
  toGameCamera(): void;
}

export type Waiting = null | 'attack' | 'endTurn';

export class DemoDirector {
  private step = 0;
  private waiting: Waiting = null;
  private autoTimer: ReturnType<typeof setTimeout> | null = null;
  private finished = false;

  constructor(
    private readonly scene: DirectorTarget,
    private readonly mode: () => PlaybackMode,
    private readonly onWaiting: (w: Waiting) => void,
  ) {}

  /** Длительность вступления по событиям раздачи и монетки (для облёта камеры). */
  static introDuration(mode: PlaybackMode): number {
    const m: PlaybackMode = { ...mode, speed: 1 };
    return INTRO_EVENTS.reduce((s, ev) => s + eventDuration(ev, m), 0) + 300;
  }

  start(): void {
    this.stopTimer();
    this.step = 0;
    this.finished = false;
    this.setWaiting(null);
    this.scene.reset();
    this.scene.toGameCamera();
    this.scene.startIntro(DemoDirector.introDuration(this.mode()));
    this.scene.push(INTRO_EVENTS);
    this.advance();
  }

  /** Сцена доиграла событие: если очередь пуста и шаг — ожидание, ждём игрока. */
  onQueueIdle(): void {
    if (this.waiting || this.finished || this.scene.busy) return;
    const step = DEMO_STEPS[this.step];
    if (step?.kind === 'wait') this.beginWait(step);
  }

  /** Игрок выбрал атаку. Возвращает false, если сейчас атаковать нечем. */
  attack(name: string, damage: number, text: string): boolean {
    if (!this.waiting) return false;
    this.endWait();
    this.scene.push(damage > 0 ? finisherEvents() : effectOnlyEvents(name, text || 'нет текста'));
    this.finished = true;
    return true;
  }

  endTurn(): boolean {
    if (!this.waiting) return false;
    const wasAttackWait = this.waiting === 'attack';
    this.endWait();
    if (wasAttackWait) {
      // Последний ход демо закончился без атаки
      this.scene.push([{ t: 'log', text: 'Ты завершил ход без атаки. Демо закончено — «Начать заново» в меню настроек.' }]);
      this.finished = true;
      return true;
    }
    this.advance();
    return true;
  }

  get current(): Waiting {
    return this.waiting;
  }

  dispose(): void {
    this.stopTimer();
  }

  private beginWait(step: Extract<DemoStep, { kind: 'wait' }>): void {
    this.setWaiting(step.for);
    const ms = step.autoMs;
    this.autoTimer = setTimeout(() => {
      if (this.waiting === 'attack') {
        this.attack('Steady Firebreathing', 30, '');
      } else if (this.waiting === 'endTurn') {
        this.endTurn();
      }
    }, ms);
  }

  private endWait(): void {
    this.stopTimer();
    this.setWaiting(null);
    this.step++;
  }

  /** Подать все события подряд до следующего ожидания. */
  private advance(): void {
    while (this.step < DEMO_STEPS.length) {
      const s = DEMO_STEPS[this.step]!;
      if (s.kind === 'wait') break;
      this.scene.push(s.events);
      this.step++;
    }
    // Если сцена уже всё доиграла («только итог»), ожидание начнётся сразу.
    queueMicrotask(() => this.onQueueIdle());
  }

  private setWaiting(w: Waiting): void {
    this.waiting = w;
    this.onWaiting(w);
  }

  private stopTimer(): void {
    if (this.autoTimer) clearTimeout(this.autoTimer);
    this.autoTimer = null;
  }
}
