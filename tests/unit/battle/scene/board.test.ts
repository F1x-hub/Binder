import { describe, expect, it } from 'vitest';
import type { BattleEvent } from '@/battle/contract';
import { applyEvent, applyEvents, emptyBoard } from '@/battle/scene/board';
import { DEMO_STEPS, INTRO_EVENTS, finisherEvents } from '@/battle/demo/script';

/** Раздача с временными ID, как у демо: модель переименовывает их по первому `move`. */
const deal = (player: 'p1' | 'p2'): BattleEvent => ({
  t: 'setupDeal',
  player,
  hand: Array.from({ length: 7 }, (_, i) => ({ id: `anon:${player}:h${i}`, zone: { kind: 'hand' as const, player } })),
  prizes: Array.from({ length: 6 }, (_, slot) => ({ id: `anon:${player}:p${slot}`, zone: { kind: 'prize' as const, player, slot } })),
});

const allDemoEvents = (): BattleEvent[] => [
  ...INTRO_EVENTS,
  ...DEMO_STEPS.flatMap((s) => (s.kind === 'events' ? s.events : [])),
  ...finisherEvents(),
];

describe('модель стола', () => {
  it('раздача кладёт 6 призов и 7 карт в руку, колода худеет на 13', () => {
    const b = applyEvent(emptyBoard(), deal('p1'));
    expect(b.players.p1.hand).toHaveLength(7);
    expect(b.players.p1.prizes.every(Boolean)).toBe(true);
    expect(b.players.p1.deck).toBe(60 - 13);
    expect(b.players.p2.deck).toBe(60);
  });

  it('move с настоящим ID забирает временную карту из руки, а не создаёт новую', () => {
    let b = applyEvent(emptyBoard(), deal('p1'));
    b = applyEvent(b, {
      t: 'move',
      card: { id: 'a1', docId: 'sv03.5-004', zone: { kind: 'hand', player: 'p1' } },
      from: { kind: 'hand', player: 'p1' },
      to: { kind: 'active', player: 'p1' },
      reveal: true,
    });
    expect(b.players.p1.hand).toHaveLength(6);
    expect(b.players.p1.active).toBe('a1');
    expect(b.cards.a1?.docId).toBe('sv03.5-004');
    expect(Object.keys(b.cards).filter((id) => id.startsWith('anon:p1'))).toHaveLength(12);
  });

  it('не меняет прежнее состояние', () => {
    const a = applyEvent(emptyBoard(), deal('p1'));
    const snapshot = JSON.stringify(a);
    applyEvent(a, { t: 'move', card: { id: 'x', zone: { kind: 'hand', player: 'p1' } }, from: { kind: 'hand', player: 'p1' }, to: { kind: 'discard', player: 'p1' }, reveal: true });
    expect(JSON.stringify(a)).toBe(snapshot);
  });

  it('энергия цепляется к покемону, урон копится счётчиком', () => {
    let b = applyEvents(emptyBoard(), [
      { t: 'move', card: { id: 'm', docId: 'sv01-008', zone: { kind: 'hand', player: 'p2' } }, from: { kind: 'hand', player: 'p2' }, to: { kind: 'active', player: 'p2' }, reveal: true },
      { t: 'attachEnergy', energy: { id: 'e', docId: 'sv02-278', zone: { kind: 'hand', player: 'p2' } }, to: 'm' },
      { t: 'damage', target: 'm', amount: 20, weakness: false, resistance: false, hpLeft: 10 },
    ]);
    expect(b.attached.m).toEqual(['e']);
    expect(b.cards.e?.zone).toEqual({ kind: 'attached', to: 'm', as: 'energy' });
    expect(b.damage.m).toBe(20);
    // Покемон уходит в сброс — энергия за ним, урон забыт
    b = applyEvent(b, { t: 'move', card: { id: 'm', zone: { kind: 'active', player: 'p2' } }, from: { kind: 'active', player: 'p2' }, to: { kind: 'discard', player: 'p2' }, reveal: true });
    expect(b.players.p2.active).toBeNull();
    expect(b.players.p2.discard).toEqual(['e', 'm']);
    expect(b.attached.m).toBeUndefined();
    expect(b.damage.m).toBeUndefined();
  });

  it('при эволюции урон переходит на новую стадию, лечение его снимает', () => {
    let b = applyEvents(emptyBoard(), [
      { t: 'move', card: { id: 'c', docId: 'sv03-026', zone: { kind: 'hand', player: 'p1' } }, from: { kind: 'hand', player: 'p1' }, to: { kind: 'active', player: 'p1' }, reveal: true },
      { t: 'damage', target: 'c', amount: 30, weakness: false, resistance: false, hpLeft: 40 },
      { t: 'evolve', from: 'c', to: { id: 'z', docId: 'sv03.5-005', zone: { kind: 'hand', player: 'p1' } } },
    ]);
    expect(b.damage.z).toBe(30);
    expect(b.damage.c).toBeUndefined();
    // Остаток от движка у новой стадии больше прежнего — урон всё равно только растёт
    b = applyEvent(b, { t: 'damage', target: 'z', amount: 20, weakness: false, resistance: false, hpLeft: 50 });
    expect(b.damage.z).toBe(50);
    b = applyEvent(b, { t: 'heal', target: 'z', amount: 50, hpLeft: 100 });
    expect(b.damage.z).toBeUndefined();
  });

  it('новый стадион сбрасывает старый', () => {
    const b = applyEvents(emptyBoard(), [
      { t: 'move', card: { id: 's1', docId: 'sv01-178', zone: { kind: 'hand', player: 'p1' } }, from: { kind: 'hand', player: 'p1' }, to: { kind: 'stadium' }, reveal: true },
      { t: 'move', card: { id: 's2', docId: 'sv03-229', zone: { kind: 'hand', player: 'p2' } }, from: { kind: 'hand', player: 'p2' }, to: { kind: 'stadium' }, reveal: true },
    ]);
    expect(b.stadium).toBe('s2');
    expect(b.players.p1.discard).toEqual(['s1']);
  });

  it('отступление меняет активного и скамейку местами', () => {
    const b = applyEvents(emptyBoard(), [
      { t: 'move', card: { id: 'a', docId: 'x', zone: { kind: 'hand', player: 'p1' } }, from: { kind: 'hand', player: 'p1' }, to: { kind: 'active', player: 'p1' }, reveal: true },
      { t: 'move', card: { id: 'b', docId: 'y', zone: { kind: 'hand', player: 'p1' } }, from: { kind: 'hand', player: 'p1' }, to: { kind: 'bench', player: 'p1', slot: 2 }, reveal: true },
      { t: 'retreat', from: 'a', to: 'b', discarded: [] },
    ]);
    expect(b.players.p1.active).toBe('b');
    expect(b.players.p1.bench[2]).toBe('a');
  });

  it('демо-партия сходится: нокаут, приз в руке, у соперника новый активный', () => {
    const b = applyEvents(emptyBoard(), allDemoEvents());
    expect(b.turn).toBe(4);
    expect(b.current).toBe('p1');
    expect(b.players.p1.prizesTaken).toBe(1);
    expect(b.players.p1.prizes.filter(Boolean)).toHaveLength(5);
    expect(b.players.p1.hand).toContain('a10');
    expect(b.cards.a10?.docId).toBe('sv01-190');
    expect(b.players.p2.active).toBe('b2');
    expect(b.players.p2.discard).toEqual(['b6', 'b8', 'b1']);
    expect(b.damage.a1).toBe(20);
    expect(b.stadium).toBe('a7');
    // У своей руки все карты открыты, временных не осталось
    expect(b.players.p1.hand.every((id) => !!b.cards[id]?.docId)).toBe(true);
    expect(b.players.p1.deck).toBe(60 - 13 - 1 - 7 - 1);
    expect(b.players.p1.hand).toHaveLength(8);
    expect(b.players.p1.discard).toEqual(['a8', 'a3', 'a5', 'a6']);
  });
});
