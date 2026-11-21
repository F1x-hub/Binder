import { describe, expect, it } from 'vitest';
import type { BattleCard } from '../../../../src/battle/contract';
import { allowedActions, legalActions } from '../../../../src/battle/engine';
import { C, config, energy, repeat } from './fixtures';
import { benchFromDeck, charge, fake, pull, Runner } from './harness';

/** p1: только Charmander среди базовых; p2: только Pikachu. */
function charDeck(): BattleCard[] {
  return [
    ...repeat(C.charmander, 4), ...repeat(C.charmeleon, 3), ...repeat(C.charizardEx, 2),
    ...repeat(C.professorsResearch, 4), ...repeat(C.nestBall, 4), ...repeat(C.artazon, 2), ...repeat(C.braveryCharm, 2),
    ...repeat(energy('Fire'), 39),
  ];
}
function pikaDeck(): BattleCard[] {
  return [...repeat(C.pikachu, 4), ...repeat(C.raichu, 3), ...repeat(C.professorsResearch, 4), ...repeat(energy('Lightning'), 49)];
}

function start(seed = 'turn'): Runner {
  return new Runner(config(charDeck(), pikaDeck(), seed)).setup({ first: 'p1' });
}

describe('первый ход', () => {
  it('первый игрок берёт карту, не атакует и не играет помощника', () => {
    const r = start();
    expect(r.state.phase).toBe('play');
    expect(r.state.turn).toBe(1);
    expect(r.state.current).toBe('p1');
    expect(r.state.players.p1.hand).toHaveLength(7); // 7 − активный + взятая
    charge(r.state, 'p1', 'Fire Energy', 2);
    expect(r.try('p1', { a: 'attack', index: 1 })).toBe('Кто ходит первым, в свой первый ход не атакует.');
    const research = pull(r.state, 'p1', "Professor's Research");
    expect(r.try('p1', { a: 'playTrainer', card: research })).toBe('Кто ходит первым, в свой первый ход помощника не играет.');
    const nest = pull(r.state, 'p1', 'Nest Ball');
    expect(r.try('p1', { a: 'playTrainer', card: nest })).toBeNull();
  });

  it('в первый ход никто не эволюционирует; второй игрок атакует и играет помощника', () => {
    const r = start();
    const charmeleon = pull(r.state, 'p1', 'Charmeleon');
    const active = r.state.players.p1.active!.top;
    expect(r.try('p1', { a: 'evolve', card: charmeleon, target: active })).toBe('В свой первый ход эволюционировать нельзя.');
    r.do('p1', { a: 'endTurn' });
    expect(r.state.current).toBe('p2');
    const raichu = pull(r.state, 'p2', 'Raichu');
    expect(r.try('p2', { a: 'evolve', card: raichu, target: r.state.players.p2.active!.top })).toBe(
      'В свой первый ход эволюционировать нельзя.',
    );
    const research = pull(r.state, 'p2', "Professor's Research");
    expect(r.try('p2', { a: 'playTrainer', card: research })).toBeNull();
    charge(r.state, 'p2', 'Lightning Energy', 3);
    expect(r.try('p2', { a: 'attack', index: 1 })).toBeNull();
  });
});

describe('ход', () => {
  it('чужой ход, энергия раз за ход, помощник и стадион по одному', () => {
    const r = start();
    expect(r.try('p2', { a: 'endTurn' })).toBe('Сейчас ход соперника.');
    r.do('p1', { a: 'endTurn' });
    r.do('p2', { a: 'endTurn' });
    const e1 = pull(r.state, 'p1', 'Fire Energy');
    const e2 = pull(r.state, 'p1', 'Fire Energy');
    const active = r.state.players.p1.active!.top;
    r.do('p1', { a: 'attachEnergy', card: e1, target: active });
    expect(r.try('p1', { a: 'attachEnergy', card: e2, target: active })).toBe('Энергию из руки можно прикрепить только раз за ход.');
    const s1 = pull(r.state, 'p1', "Professor's Research");
    const s2 = pull(r.state, 'p1', "Professor's Research");
    r.do('p1', { a: 'playTrainer', card: s1 });
    expect(r.try('p1', { a: 'playTrainer', card: s2 })).toBe('Помощника можно сыграть только один раз за ход.');
    const st1 = pull(r.state, 'p1', 'Artazon');
    const st2 = pull(r.state, 'p1', 'Artazon');
    r.do('p1', { a: 'playTrainer', card: st1 });
    expect(r.state.stadium?.id).toBe(st1);
    expect(r.try('p1', { a: 'playTrainer', card: st2 })).toBe('Стадион можно сыграть только один раз за ход.');
    r.do('p1', { a: 'endTurn' });
    r.do('p2', { a: 'endTurn' });
    expect(r.try('p1', { a: 'playTrainer', card: st2 })).toBe('Стадион с таким именем уже в игре.');
  });

  it('предмет и помощник уходят в сброс, текст без сценария — ручной эффект', () => {
    const r = start();
    const nest = pull(r.state, 'p1', 'Nest Ball');
    const ev = r.do('p1', { a: 'playTrainer', card: nest });
    expect(r.state.players.p1.discard).toContain(nest);
    expect(ev.find((e) => e.t === 'manualEffect')).toMatchObject({ source: nest, text: C.nestBall.text });
  });

  it('инструмент — один на покемона', () => {
    const r = start();
    const t1 = pull(r.state, 'p1', 'Bravery Charm');
    const t2 = pull(r.state, 'p1', 'Bravery Charm');
    const active = r.state.players.p1.active!.top;
    r.do('p1', { a: 'playTrainer', card: t1, targets: [active] });
    expect(r.state.players.p1.active!.tools).toEqual([t1]);
    expect(r.try('p1', { a: 'playTrainer', card: t2, targets: [active] })).toBe('На покемоне уже есть инструмент: больше одного нельзя.');
    expect(r.try('p1', { a: 'playTrainer', card: t2 })).toBe('Не выбран покемон.');
  });

  it('скамейка не больше 5', () => {
    const r = start();
    const ids = Array.from({ length: 6 }, () => fake(r, 'p1', C.charmander));
    for (const id of ids.slice(0, 5)) r.do('p1', { a: 'playBasic', card: id });
    expect(r.state.players.p1.bench.filter(Boolean)).toHaveLength(5);
    expect(r.try('p1', { a: 'playBasic', card: ids[5]! })).toBe('Скамейка полна: на ней не больше 5 покемонов.');
  });
});

describe('эволюция', () => {
  function toTurn3(): Runner {
    const r = start();
    r.do('p1', { a: 'endTurn' });
    r.do('p2', { a: 'endTurn' });
    return r;
  }

  it('из кого эволюционирует, вышедший в этом ходу — нельзя, второй раз за ход — нельзя', () => {
    const r = toTurn3();
    const active = r.state.players.p1.active!.top;
    const zard = pull(r.state, 'p1', 'Charizard ex');
    expect(r.try('p1', { a: 'evolve', card: zard, target: active })).toBe('Charizard ex эволюционирует из Charmeleon, а не из Charmander.');
    const meleon = pull(r.state, 'p1', 'Charmeleon');
    const ev = r.do('p1', { a: 'evolve', card: meleon, target: active });
    expect(ev[0]).toMatchObject({ t: 'evolve', from: active, to: { id: meleon } });
    expect(r.state.players.p1.active!.top).toBe(meleon);
    expect(r.state.players.p1.active!.under).toEqual([active]);
    expect(r.try('p1', { a: 'evolve', card: zard, target: meleon })).toBe('Этот покемон вышел в игру или эволюционировал в этом ходу.');
    // Только что выложенный — тоже нельзя.
    const benched = pull(r.state, 'p1', 'Charmander');
    r.do('p1', { a: 'playBasic', card: benched });
    const meleon2 = pull(r.state, 'p1', 'Charmeleon');
    expect(r.try('p1', { a: 'evolve', card: meleon2, target: benched })).toBe('Этот покемон вышел в игру или эволюционировал в этом ходу.');
  });

  it('эволюция сохраняет урон и энергию и снимает особые состояния', () => {
    const r = toTurn3();
    const a = r.state.players.p1.active!;
    a.damage = 30;
    a.conditions = ['poisoned', 'confused'];
    charge(r.state, 'p1', 'Fire Energy', 2);
    const meleon = pull(r.state, 'p1', 'Charmeleon');
    r.do('p1', { a: 'evolve', card: meleon, target: a.top });
    const b = r.state.players.p1.active!;
    expect(b.damage).toBe(30);
    expect(b.energy).toHaveLength(2);
    expect(b.conditions).toEqual([]);
  });

  it('карта без стадии с «evolvesFrom» не базовая', () => {
    const r = start();
    const id = fake(r, 'p1', C.lycanrocGx);
    expect(r.try('p1', { a: 'playBasic', card: id })).toBe('На скамейку можно выложить только базового покемона.');
  });
});

describe('отступление', () => {
  function withBench(): { r: Runner; bench: string } {
    const r = start();
    const bench = benchFromDeck(r.state, 'p1', 'Charmander');
    return { r, bench };
  }

  it('оплата энергией, раз за ход, без переплаты, состояния снимаются', () => {
    const { r, bench } = withBench();
    const active = r.state.players.p1.active!;
    const oldTop = active.top;
    expect(r.try('p1', { a: 'retreat', to: bench, discard: [] })).toBe('Для отступления нужно сбросить энергию на 1.');
    charge(r.state, 'p1', 'Fire Energy', 2);
    const e1 = r.state.players.p1.active!.energy[0]!;
    const e2 = r.state.players.p1.active!.energy[1]!;
    expect(r.try('p1', { a: 'retreat', to: bench, discard: [e1, e2] })).toBe('Выбрано больше энергии, чем нужно для отступления.');
    expect(r.try('p1', { a: 'retreat', to: 'p1-00', discard: [e1] })).toBe('Выберите покемона на своей скамейке.');
    r.state.players.p1.active!.conditions = ['poisoned'];
    const ev = r.do('p1', { a: 'retreat', to: bench, discard: [e1] });
    expect(ev.find((e) => e.t === 'retreat')).toEqual({ t: 'retreat', from: oldTop, to: bench, discarded: [e1] });
    expect(r.state.players.p1.active!.top).toBe(bench);
    const benched = r.state.players.p1.bench.find((b) => b?.top === oldTop)!;
    expect(benched.conditions).toEqual([]);
    expect(benched.energy).toEqual([e2]);
    expect(r.state.players.p1.discard).toContain(e1);
    expect(r.try('p1', { a: 'retreat', to: oldTop, discard: [] })).toBe('Отступить можно только раз за ход.');
  });

  it('спящий и парализованный не отступают', () => {
    const { r, bench } = withBench();
    charge(r.state, 'p1', 'Fire Energy', 1);
    const e = r.state.players.p1.active!.energy;
    r.state.players.p1.active!.conditions = ['asleep'];
    expect(r.try('p1', { a: 'retreat', to: bench, discard: e })).toBe('Спящий покемон не может отступить.');
    r.state.players.p1.active!.conditions = ['paralyzed'];
    expect(r.try('p1', { a: 'retreat', to: bench, discard: e })).toBe('Парализованный покемон не может отступить.');
  });
});

describe('допустимые действия', () => {
  it('каждое перечисленное действие принимается, а отказанные не перечисляются', () => {
    const r = start();
    r.do('p1', { a: 'endTurn' });
    r.do('p2', { a: 'endTurn' });
    benchFromDeck(r.state, 'p1', 'Charmander');
    charge(r.state, 'p1', 'Fire Energy', 2);
    const legal = allowedActions(r.state, 'p1');
    expect(legal.length).toBeGreaterThan(3);
    for (const a of legal) expect(r.try('p1', a)).toBeNull();
    expect(legal).toContainEqual({ a: 'endTurn' });
    expect(legal).toContainEqual({ a: 'attack', index: 1 });
    expect(allowedActions(r.state, 'p2')).toEqual([{ a: 'concede' }]);
    // legalActions отдаёт и недоступные — с причиной от самого apply
    const all = legalActions(r.state, 'p1');
    const refused = all.filter((x) => !x.ok);
    expect(refused.length).toBeGreaterThan(0);
    for (const x of refused) expect(x.reason).toMatch(/\S/);
    expect(all.filter((x) => x.ok).map((x) => x.action)).toEqual(legal);
  });
});
