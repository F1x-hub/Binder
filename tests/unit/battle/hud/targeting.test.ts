import { beforeAll, describe, expect, it } from 'vitest';
import type { BattleAction, BattleCard, InstanceId, LegalAction, PlayerId } from '@/battle/contract';
import { apply, legalActions, registerStandardScripts, type ApplyResult } from '@/battle/engine';
import {
  arrowPath,
  heldCard,
  hitTest,
  onlyEndTurnLeft,
  planActive,
  planHandCard,
  promptTargets,
  step,
  type AnchorLike,
  type DragPlan,
  type InputState,
  type TableState,
} from '@/battle/hud/targeting';
import { Runner, benchFromDeck, pull } from '../engine/harness';
import { fixtureDeck } from '../test-decks/helpers';

/* ───────────── Заглушка стола ───────────── */

const card = (c: Partial<BattleCard> & { name: string }): BattleCard => ({ docId: c.name, category: 'Pokemon', source: 'tcgdex', ...c });

const CARDS: Record<string, BattleCard> = {
  pikachu: card({ name: 'Pikachu', stage: 'Basic', hp: 60, attacks: [{ name: 'Gnaw', cost: [], damage: 10, text: '', archetype: 'bite' }, { name: 'Zap', cost: [], damage: 30, text: '', archetype: 'lightning' }] }),
  raichu: card({ name: 'Raichu', stage: 'Stage1', evolvesFrom: 'Pikachu' }),
  eevee: card({ name: 'Eevee', stage: 'Basic' }),
  energy: card({ name: 'Lightning Energy', category: 'Energy', energyKind: 'Basic' }),
  tower: card({ name: 'Jamming Tower', category: 'Trainer', trainerType: 'Stadium' }),
  research: card({ name: "Professor's Research", category: 'Trainer', trainerType: 'Supporter' }),
  boss: card({ name: "Boss's Orders", category: 'Trainer', trainerType: 'Supporter' }),
  charm: card({ name: 'Bravery Charm', category: 'Trainer', trainerType: 'Tool' }),
  machop: card({ name: 'Machop', stage: 'Basic' }),
  oddish: card({ name: 'Oddish', stage: 'Basic' }),
};

function slot(top: InstanceId) {
  return { top, under: [], energy: [], tools: [], damage: 0, conditions: [], playedTurn: 0, abilitiesUsed: [] };
}

/** p1: активный Pikachu (a1), на скамейке Eevee (b1) во втором кармане; p2: активный Machop, скамейка Oddish. */
function table(hand: InstanceId[], phase: TableState['phase'] = 'play'): TableState {
  const owned = (owner: PlayerId, c: BattleCard) => ({ owner, card: c });
  const cards: TableState['cards'] = {
    a1: owned('p1', CARDS.pikachu!),
    b1: owned('p1', CARDS.eevee!),
    o1: owned('p2', CARDS.machop!),
    o2: owned('p2', CARDS.oddish!),
    h1: owned('p1', CARDS.raichu!),
    h2: owned('p1', CARDS.energy!),
    h3: owned('p1', CARDS.tower!),
    h4: owned('p1', CARDS.research!),
    h5: owned('p1', CARDS.boss!),
    h6: owned('p1', CARDS.charm!),
    h7: owned('p1', CARDS.eevee!),
  };
  const player = (active: InstanceId | null, bench: (InstanceId | null)[], h: InstanceId[]) =>
    ({ hand: h, active: active ? slot(active) : null, bench: bench.map((b) => (b ? slot(b) : null)), benchSize: 5 }) as unknown as TableState['players']['p1'];
  return {
    phase,
    cards,
    prompt: null,
    afterAttack: false,
    players: {
      p1: phase === 'setup' ? player(null, [null, null, null, null, null], hand) : player('a1', [null, 'b1', null, null, null], hand),
      p2: player('o1', ['o2', null, null, null, null], []),
    },
  };
}

const ok = (action: BattleAction): LegalAction => ({ action, ok: true });
const no = (action: BattleAction, reason: string): LegalAction => ({ action, ok: false, reason });

/** Экранные зоны: карты 100×140 по сетке, рука ниже y = 900. */
const A: Record<string, AnchorLike> = {
  'active:p2': { x: 500, top: 200, bottom: 340, w: 100 },
  'active:p1': { x: 500, top: 480, bottom: 620, w: 100 },
  stadium: { x: 250, top: 340, bottom: 480, w: 90 },
};
for (let i = 0; i < 5; i++) {
  A[`bench:p2:${i}`] = { x: 260 + i * 120, top: 40, bottom: 170, w: 92 };
  A[`bench:p1:${i}`] = { x: 260 + i * 120, top: 660, bottom: 790, w: 92 };
}
const at = (key: string) => ({ x: A[key]!.x, y: (A[key]!.top + A[key]!.bottom) / 2 });

/* ───────────── Куда можно положить карту руки ───────────── */

describe('карта руки: допустимые места', () => {
  it('базовый покемон — в первый пустой карман, попадание по всему ряду скамейки', () => {
    const s = table(['h7']);
    const plan = planHandCard(s, 'p1', [ok({ a: 'playBasic', card: 'h7' })], 'h7');
    expect(plan.mode).toBe('card');
    expect(plan.targets).toHaveLength(1);
    expect(plan.targets[0]!.key).toBe('bench:p1:0');
    // Курсор над четвёртым карманом: подсвечивается тот, куда покемон встанет
    expect(hitTest(plan, A, at('bench:p1:3'), false).target?.key).toBe('bench:p1:0');
    // Над активной соперника — мимо, без причины
    expect(hitTest(plan, A, at('active:p2'), false)).toEqual({ target: null });
  });

  it('в подготовке базовый — и в активную, и на скамейку', () => {
    const s = table(['h7'], 'setup');
    const plan = planHandCard(s, 'p1', [ok({ a: 'placeActive', card: 'h7' }), ok({ a: 'placeBench', card: 'h7' })], 'h7');
    expect(plan.targets.map((t) => t.key).sort()).toEqual(['active:p1', 'bench:p1:0']);
    expect(hitTest(plan, A, at('active:p1'), false).target?.choices[0]!.action.a).toBe('placeActive');
  });

  it('эволюция — только на того, кого можно развить; на другом покемоне — причина', () => {
    const s = table(['h1']);
    const legal = [
      ok({ a: 'evolve', card: 'h1', target: 'a1' }),
      no({ a: 'evolve', card: 'h1', target: 'b1' }, 'Raichu развивается из Pikachu.'),
      no({ a: 'attachEnergy', card: 'h1', target: 'b1' }, 'Это не энергия.'),
      no({ a: 'playBasic', card: 'h1' }, 'Это не базовый покемон.'),
    ];
    const plan = planHandCard(s, 'p1', legal, 'h1');
    expect(plan.targets.map((t) => t.key)).toEqual(['active:p1']);
    expect(hitTest(plan, A, at('bench:p1:1'), false)).toEqual({ target: null, reason: 'Raichu развивается из Pikachu.' });
  });

  it('энергия уже была: целей нет, причина над любым местом стола, над рукой — ничего', () => {
    const s = table(['h2']);
    const why = 'В этом ходу энергия уже прикреплена.';
    const legal = [no({ a: 'attachEnergy', card: 'h2', target: 'a1' }, why), no({ a: 'attachEnergy', card: 'h2', target: 'b1' }, why), no({ a: 'evolve', card: 'h2', target: 'a1' }, 'Не эволюция.')];
    const plan = planHandCard(s, 'p1', legal, 'h2');
    expect(plan.targets).toEqual([]);
    expect(plan.reason).toBe(why);
    expect(hitTest(plan, A, at('active:p1'), false).reason).toBe(why);
    expect(hitTest(plan, A, { x: 900, y: 420 }, false).reason).toBe(why);
    expect(hitTest(plan, A, { x: 500, y: 950 }, true)).toEqual({ target: null });
  });

  it('энергия — на любого своего покемона', () => {
    const s = table(['h2']);
    const plan = planHandCard(s, 'p1', [ok({ a: 'attachEnergy', card: 'h2', target: 'a1' }), ok({ a: 'attachEnergy', card: 'h2', target: 'b1' })], 'h2');
    expect(plan.targets.map((t) => t.key)).toEqual(['active:p1', 'bench:p1:1']);
    expect(hitTest(plan, A, at('bench:p1:1'), false).target?.label).toBe('Энергия: Eevee');
  });

  it('инструмент — на покемона без инструмента; стадион — в слот стадиона или просто на стол', () => {
    const s = table(['h6', 'h3']);
    const tool = planHandCard(s, 'p1', [ok({ a: 'playTrainer', card: 'h6', targets: ['b1'] }), no({ a: 'playTrainer', card: 'h6', targets: ['a1'] }, 'Инструмент уже есть.')], 'h6');
    expect(tool.targets.map((t) => t.key)).toEqual(['bench:p1:1']);
    expect(hitTest(tool, A, at('active:p1'), false).reason).toBe('Инструмент уже есть.');
    const stadium = planHandCard(s, 'p1', [ok({ a: 'playTrainer', card: 'h3' })], 'h3');
    expect(stadium.targets[0]!.key).toBe('stadium');
    expect(hitTest(stadium, A, { x: 900, y: 420 }, false).target?.key).toBe('stadium');
  });

  it('Item / Supporter без цели — куда угодно на стол, но не над рукой', () => {
    const s = table(['h4']);
    const plan = planHandCard(s, 'p1', [ok({ a: 'playTrainer', card: 'h4' })], 'h4');
    expect(plan.mode).toBe('card');
    expect(plan.targets[0]!.key).toBe('table');
    expect(hitTest(plan, A, { x: 900, y: 420 }, false).target?.key).toBe('table');
    expect(hitTest(plan, A, { x: 500, y: 950 }, true).target).toBeNull();
  });

  it('тренер, который спросит цель на столе, становится стрелкой с ответом на запрос', () => {
    const s = table(['h5']);
    const simulate = (): ApplyResult => ({
      ok: true,
      state: {} as never,
      events: [],
      prompt: { id: 'p-1', player: 'p1', kind: 'chooseTarget', text: '', options: ['o2'], min: 1, max: 1 },
    });
    const plan = planHandCard(s, 'p1', [ok({ a: 'playTrainer', card: 'h5' })], 'h5', simulate);
    expect(plan.mode).toBe('arrow');
    expect(plan.targets.map((t) => t.key)).toEqual(['bench:p2:0']);
    expect(plan.targets[0]!.choices[0]).toMatchObject({ action: { a: 'playTrainer', card: 'h5' }, then: { a: 'choose', promptId: 'p-1', picks: ['o2'] } });
  });

  it('запрос с вариантами не на столе (поиск в колоде) — обычный розыгрыш на стол', () => {
    const s = table(['h4']);
    const simulate = (): ApplyResult => ({ ok: true, state: {} as never, events: [], prompt: { id: 'x', player: 'p1', kind: 'chooseCards', text: '', options: ['d1'], min: 0, max: 1 } });
    expect(planHandCard(s, 'p1', [ok({ a: 'playTrainer', card: 'h4' })], 'h4', simulate).targets[0]!.key).toBe('table');
  });
});

/* ───────────── Стрелка от активного ───────────── */

describe('стрелка от своего активного', () => {
  const s = table([]);

  it('две атаки по активному — одна цель с выбором атаки; отступление — на скамейку', () => {
    const legal = [ok({ a: 'attack', index: 0 }), ok({ a: 'attack', index: 1 }), ok({ a: 'retreat', to: 'b1', discard: [] }), ok({ a: 'endTurn' })];
    const plan = planActive(s, 'p1', legal);
    expect(plan.mode).toBe('arrow');
    const atk = plan.targets.find((t) => t.key === 'active:p2')!;
    expect(atk.choices.map((c) => [c.label, c.damage])).toEqual([
      ['Gnaw', '10'],
      ['Zap', '30'],
    ]);
    expect(hitTest(plan, A, at('bench:p1:1'), false).target?.choices[0]!.action).toEqual({ a: 'retreat', to: 'b1', discard: [] });
  });

  it('атака по скамейке соперника — цели на его скамейке; меню атаки сужает план', () => {
    const legal = [ok({ a: 'attack', index: 0 }), ok({ a: 'attack', index: 1, targets: ['o2'] }), ok({ a: 'retreat', to: 'b1', discard: [] })];
    const plan = planActive(s, 'p1', legal, { attack: 1 });
    expect(plan.targets.map((t) => t.key)).toEqual(['bench:p2:0']);
    expect(planActive(s, 'p1', legal, { retreat: true }).targets.map((t) => t.key)).toEqual(['bench:p1:1']);
  });

  it('атаковать нечем — причина над активным соперника', () => {
    const legal = [no({ a: 'attack', index: 0 }, 'Не хватает энергии.'), no({ a: 'retreat', to: 'b1', discard: [] }, 'Нужно сбросить энергию 1.')];
    const plan = planActive(s, 'p1', legal);
    expect(plan.targets).toEqual([]);
    expect(hitTest(plan, A, at('active:p2'), false).reason).toBe('Не хватает энергии.');
    expect(hitTest(plan, A, at('bench:p1:1'), false).reason).toBe('Нужно сбросить энергию 1.');
  });
});

describe('цели запроса на столе', () => {
  it('новый активный — карманы скамейки; поиск в колоде — не на столе', () => {
    const s = table([]);
    const t = promptTargets(s, { id: 'q', player: 'p1', kind: 'promote', text: '', options: ['b1'], min: 1, max: 1 });
    expect(t.map((x) => x.key)).toEqual(['bench:p1:1']);
    expect(t[0]!.choices[0]!.action).toEqual({ a: 'choose', promptId: 'q', picks: ['b1'] });
    expect(promptTargets(s, { id: 'q', player: 'p1', kind: 'chooseCards', text: '', options: ['zz'], min: 0, max: 1 })).toEqual([]);
  });
});

/* ───────────── Автомат: тащить, клик-клик, отмена ───────────── */

describe('автомат ввода', () => {
  const s = table(['h7']);
  const plan: DragPlan = planHandCard(s, 'p1', [ok({ a: 'playBasic', card: 'h7' })], 'h7');
  const target = plan.targets[0]!;
  const idle: InputState = { mode: 'idle' };

  it('зажал, потянул, отпустил на месте — действие', () => {
    let st = step(idle, { e: 'down', plan, at: { x: 500, y: 950 } }).state;
    expect(st.mode).toBe('pressed');
    st = step(st, { e: 'move', at: { x: 502, y: 948 } }).state;
    expect(st.mode).toBe('pressed'); // дрожь руки — ещё клик
    st = step(st, { e: 'move', at: { x: 480, y: 800 } }).state;
    expect(st.mode).toBe('drag');
    expect(heldCard(st)).toBe('h7');
    const r = step(st, { e: 'up', at: at('bench:p1:2'), hit: hitTest(plan, A, at('bench:p1:2'), false) });
    expect(r.state.mode).toBe('idle');
    expect(r.effect).toEqual({ kind: 'act', choice: target.choices[0] });
  });

  it('отпустил мимо или над рукой — карта возвращается', () => {
    const st = step(step(idle, { e: 'down', plan, at: { x: 500, y: 950 } }).state, { e: 'move', at: { x: 700, y: 400 } }).state;
    const r = step(st, { e: 'up', at: { x: 500, y: 950 }, hit: { target: null } });
    expect(r.state.mode).toBe('idle');
    expect(r.effect).toEqual({ kind: 'return', from: { x: 500, y: 950 } });
  });

  it('Esc или правый клик во время перетаскивания — возврат с текущей точки', () => {
    const st = step(step(idle, { e: 'down', plan, at: { x: 500, y: 950 } }).state, { e: 'move', at: { x: 640, y: 420 } }).state;
    expect(step(st, { e: 'cancel' })).toEqual({ state: idle, effect: { kind: 'return', from: { x: 640, y: 420 } } });
  });

  it('клик-клик: клик берёт карту, клик по месту кладёт', () => {
    let st = step(idle, { e: 'down', plan, at: { x: 500, y: 950 } }).state;
    st = step(st, { e: 'up', at: { x: 500, y: 950 }, hit: { target: null } }).state;
    expect(st).toEqual({ mode: 'hold', plan, pos: null });
    st = step(st, { e: 'move', at: { x: 600, y: 700 } }).state;
    expect(st.mode === 'hold' && st.pos).toEqual({ x: 600, y: 700 });
    const r = step(st, { e: 'up', at: at('bench:p1:4'), hit: hitTest(plan, A, at('bench:p1:4'), false) });
    expect(r.effect?.kind).toBe('act');
  });

  it('клик-клик: клик мимо места — отмена без действия; повторный клик по той же карте — снять', () => {
    const held: InputState = { mode: 'hold', plan, pos: null };
    expect(step(held, { e: 'up', at: { x: 10, y: 10 }, hit: { target: null } })).toEqual({ state: idle });
    const again = step(held, { e: 'down', plan, at: { x: 500, y: 950 } }).state;
    expect(step(again, { e: 'up', at: { x: 500, y: 950 }, hit: { target: null } }).state).toEqual(idle);
  });

  it('клавиатура: Enter берёт карту, Enter на месте кладёт, Esc отменяет', () => {
    const held = step(idle, { e: 'hold', plan }).state;
    expect(held.mode).toBe('hold');
    expect(step(held, { e: 'target', target, at: { x: 0, y: 0 } }).effect?.kind).toBe('act');
    expect(step(held, { e: 'cancel' })).toEqual({ state: idle });
  });

  it('несколько атак на одну цель — меню выбора, потом действие', () => {
    const legal = [ok({ a: 'attack', index: 0 }), ok({ a: 'attack', index: 1 })];
    const ap = planActive(table([]), 'p1', legal);
    const st = step(step({ mode: 'idle' }, { e: 'down', plan: ap, at: at('active:p1') }).state, { e: 'move', at: at('active:p2') }).state;
    const dropped = step(st, { e: 'up', at: at('active:p2'), hit: hitTest(ap, A, at('active:p2'), false) });
    expect(dropped.state.mode).toBe('pick');
    expect(dropped.effect).toBeUndefined();
    const choice = ap.targets[0]!.choices[1]!;
    expect(step(dropped.state, { e: 'pick', choice })).toEqual({ state: idle, effect: { kind: 'act', choice } });
    expect(step(dropped.state, { e: 'cancel' })).toEqual({ state: idle });
  });
});

describe('«Завершить ход» светится', () => {
  it('только когда, кроме конца хода (и отступления), делать нечего', () => {
    expect(onlyEndTurnLeft([ok({ a: 'endTurn' }), ok({ a: 'concede' }), ok({ a: 'retreat', to: 'b1', discard: [] }), no({ a: 'attack', index: 0 }, 'нет')])).toBe(true);
    expect(onlyEndTurnLeft([ok({ a: 'endTurn' }), ok({ a: 'attachEnergy', card: 'h2', target: 'a1' })])).toBe(false);
    expect(onlyEndTurnLeft([no({ a: 'endTurn' }, 'не твой ход')])).toBe(false);
    expect(onlyEndTurnLeft([ok({ a: 'ready' }), no({ a: 'placeBench', card: 'h1' }, 'не базовый')], 'ready')).toBe(true);
  });
});

describe('дуга стрелки', () => {
  it('выгибается вверх по экрану и кончается в курсоре', () => {
    const { d, control } = arrowPath({ x: 100, y: 500 }, { x: 500, y: 500 });
    expect(control.y).toBeLessThan(500);
    expect(d.endsWith('500 500')).toBe(true);
  });
});

/* ───────────── На настоящем движке ───────────── */

describe('на движке с тестовыми колодами', () => {
  beforeAll(() => registerStandardScripts());

  it("Boss's Orders — стрелка на скамейку соперника, отпускание даёт розыгрыш и ответ на запрос", () => {
    const r = new Runner({ decks: { p1: fixtureDeck('A'), p2: fixtureDeck('B') }, seeds: { p1: 't:1', p2: 't:2', coin: 't:c' } }).setup({ first: 'p2' });
    // Ход p2 закончен — ход p1, на скамейке соперника Riolu
    r.do('p2', { a: 'endTurn' });
    r.promoteIfAsked();
    const boss = pull(r.state, 'p1', "Boss's Orders");
    const riolu = benchFromDeck(r.state, 'p2', 'Riolu');
    const s = r.state;
    const legal = legalActions(s, 'p1');
    const plan = planHandCard(s, 'p1', legal, boss, (a) => apply(s, 'p1', a));
    expect(plan.mode).toBe('arrow');
    const key = plan.targets.find((t) => t.choices[0]!.then?.a === 'choose')!.key;
    expect(key).toMatch(/^bench:p2:/);
    const choice = plan.targets.find((t) => t.key === key)!.choices[0]!;
    r.do('p1', choice.action);
    r.do('p1', choice.then!);
    expect(r.state.players.p2.active?.top).toBe(riolu);
  });
});
