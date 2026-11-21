import { describe, expect, it } from 'vitest';
import type { BattleEvent } from '@/battle/contract';
import { EventQueue, REDUCED_MAX_MS, attackDuration, eventDuration } from '@/battle/scene/timing';

const fire: BattleEvent = { t: 'attack', attacker: 'a', name: 'Fire', archetype: 'fire', energy: 'Fire', targets: ['b'] };
const log: BattleEvent = { t: 'log', text: 'x' };
const ko: BattleEvent = { t: 'knockout', target: 'b' };

describe('длительности', () => {
  it('удар укладывается в 1,2–1,8 с плана при ×1', () => {
    expect(attackDuration('tackle')).toBeGreaterThanOrEqual(1000);
    expect(attackDuration('fire')).toBeGreaterThanOrEqual(1200);
    expect(attackDuration('fire')).toBeLessThanOrEqual(1800);
  });

  it('×2 вдвое быстрее, «только итог» — ноль', () => {
    const one = eventDuration(fire, { speed: 1, reducedMotion: false });
    expect(eventDuration(fire, { speed: 2, reducedMotion: false })).toBe(one / 2);
    expect(eventDuration(fire, { speed: 'result', reducedMotion: false })).toBe(0);
  });

  it('при «уменьшить движение» — только короткие появления', () => {
    expect(eventDuration(fire, { speed: 1, reducedMotion: true })).toBe(REDUCED_MAX_MS);
    expect(eventDuration(log, { speed: 1, reducedMotion: true })).toBe(0);
  });

  it('карта, открытая в той же руке, не летит', () => {
    const reveal: BattleEvent = { t: 'move', card: { id: 'a', docId: 'd', zone: { kind: 'hand', player: 'p1' } }, from: { kind: 'hand', player: 'p1' }, to: { kind: 'hand', player: 'p1' }, reveal: false };
    expect(eventDuration(reveal, { speed: 1, reducedMotion: false })).toBe(0);
  });
});

describe('очередь анимаций', () => {
  function setup(mode = { speed: 1 as const, reducedMotion: false }) {
    const log: string[] = [];
    const q = new EventQueue({ start: (ev, ms) => log.push(`start ${ev.t} ${ms}`), end: (ev) => log.push(`end ${ev.t}`) }, mode);
    return { q, log };
  }

  it('играет события строго по порядку, по одному', () => {
    const { q, log } = setup();
    q.push([fire, ko]);
    q.tick(0);
    expect(log).toEqual(['start attack 1300']);
    q.tick(1299);
    expect(log).toHaveLength(1);
    q.tick(1300);
    expect(log).toEqual(['start attack 1300', 'end attack', 'start knockout 1000']);
    expect(q.progress(1800)).toBeCloseTo(0.5);
    q.tick(2300);
    expect(log.at(-1)).toBe('end knockout');
    expect(q.busy).toBe(false);
  });

  it('события без длительности проходят за один тик', () => {
    const { q, log } = setup();
    q.push([log0(), log0(), ko]);
    q.tick(0);
    expect(log).toEqual(['start log 0', 'end log', 'start log 0', 'end log', 'start knockout 1000']);
  });

  it('новые события встают в конец, пока играет текущее (ввод не блокируется)', () => {
    const { q, log } = setup();
    q.push([fire]);
    q.tick(0);
    q.push([ko]);
    expect(q.size).toBe(2);
    q.tick(1300);
    expect(log.at(-1)).toBe('start knockout 1000');
  });

  it('flush доигрывает всё сразу', () => {
    const { q, log } = setup();
    q.push([fire, ko]);
    q.tick(0);
    q.flush();
    expect(log).toEqual(['start attack 1300', 'end attack', 'start knockout 0', 'end knockout']);
    expect(q.busy).toBe(false);
  });
});

function log0(): BattleEvent {
  return { t: 'log', text: '' };
}
