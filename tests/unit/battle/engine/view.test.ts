import { describe, expect, it } from 'vitest';
import { eventsFor, viewFor } from '../../../../src/battle/engine';
import { config } from './fixtures';
import { Runner } from './harness';

function started(): Runner {
  return new Runner(config(undefined, undefined, 'view')).setup({ first: 'p1', bench: 2 });
}

describe('что видит игрок', () => {
  it('своя рука открыта, чужая — без docId; колоды — только число; призы скрыты от обоих', () => {
    const r = started();
    const v = viewFor(r.state, 'p1');
    expect(v.me).toBe('p1');
    expect(v.players.p1.hand.every((c) => c.docId)).toBe(true);
    expect(v.players.p2.hand.length).toBe(r.state.players.p2.hand.length);
    expect(v.players.p2.hand.every((c) => c.docId === undefined)).toBe(true);
    expect(v.players.p1.deckCount).toBe(r.state.players.p1.deck.length);
    expect(v.players.p1).not.toHaveProperty('deck');
    for (const pl of ['p1', 'p2'] as const) {
      expect(v.players[pl].prizes.filter(Boolean)).toHaveLength(6);
      expect(v.players[pl].prizes.every((c) => !c || c.docId === undefined)).toBe(true);
    }
  });

  it('покемоны в игре после подготовки открыты обоим, с уроном, состояниями и прикреплённым', () => {
    const r = started();
    const a = r.state.players.p2.active!;
    a.damage = 20;
    a.conditions = ['poisoned'];
    const v = viewFor(r.state, 'p1');
    expect(v.players.p2.active).toMatchObject({ id: a.top, docId: r.state.cards[a.top]!.card.docId, damage: 20, conditions: ['poisoned'] });
    expect(v.players.p2.bench).toHaveLength(5);
  });

  it('в виде нет данных карт и состояния ГПСЧ', () => {
    const r = started();
    const text = JSON.stringify(viewFor(r.state, 'p2'));
    expect(text).not.toContain('"rng"');
    expect(text).not.toContain('"coin"');
    expect(text).not.toContain('"cards"');
    // docId карт из колоды p1 в виде p2 не встречаются.
    const s = r.state;
    const hidden = [...s.players.p1.deck, ...s.players.p1.hand, ...s.players.p1.prizes.filter(Boolean)] as string[];
    const view = viewFor(s, 'p2');
    const shown = [
      ...view.players.p1.hand,
      ...view.players.p1.prizes.filter((c) => c !== null),
    ];
    expect(shown.every((c) => c.docId === undefined)).toBe(true);
    expect(hidden.length).toBeGreaterThan(0);
  });

  it('запрос виден только тому, кто выбирает', () => {
    const r = new Runner(config(undefined, undefined, 'view'));
    const pr = r.state.prompt!;
    const other = pr.player === 'p1' ? 'p2' : 'p1';
    expect(viewFor(r.state, pr.player).prompt?.id).toBe(pr.id);
    expect(viewFor(r.state, other).prompt).toBeNull();
    expect(viewFor(r.state, other).waitingFor).toBe(pr.player);
  });

  it('события: свою взятую карту видно, чужую — нет', () => {
    const r = started();
    r.do('p1', { a: 'endTurn' });
    const ev = r.events.slice(r.events.findIndex((e) => e.t === 'turnStart' && e.player === 'p2'));
    const draw = ev.filter((e) => e.t === 'move' && e.from.kind === 'deck' && e.to.kind === 'hand');
    expect(draw).toHaveLength(1);
    const mine = eventsFor(r.state, draw, 'p2')[0]!;
    const theirs = eventsFor(r.state, draw, 'p1')[0]!;
    expect(mine.t === 'move' && mine.card.docId).toBeTruthy();
    expect(theirs.t === 'move' && theirs.card.docId).toBeUndefined();
  });

  it('события раздачи: свои призы скрыты и от себя', () => {
    const r = new Runner(config(undefined, undefined, 'view'));
    const deals = r.events.filter((e) => e.t === 'setupDeal' && e.prizes.length > 0);
    expect(deals).toHaveLength(2);
    for (const pl of ['p1', 'p2'] as const) {
      for (const e of eventsFor(r.state, deals, pl)) {
        if (e.t !== 'setupDeal') throw new Error('не раздача');
        expect(e.prizes).toHaveLength(6);
        expect(e.prizes.every((c) => c.docId === undefined)).toBe(true);
        // Свою руку игрок видит, чужую — нет
        expect(e.hand.every((c) => (e.player === pl ? c.docId !== undefined : c.docId === undefined))).toBe(true);
      }
    }
  });
});
