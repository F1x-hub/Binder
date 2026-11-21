import { describe, expect, it } from 'vitest';
import type { BattleCard, BattleEvent, EnergyType } from '../../../../src/battle/contract';
import { C, config, energy, repeat } from './fixtures';
import { become, benchFromDeck, charge, forceCoins, Runner } from './harness';

const TYPES: EnergyType[] = ['Fire', 'Water', 'Lightning', 'Grass', 'Psychic', 'Fighting', 'Darkness'];

/** Колода с одним видом базовых и энергией всех типов. */
function deckOf(basic: BattleCard): BattleCard[] {
  return [...repeat(basic, 4), ...TYPES.flatMap((t) => repeat(energy(t), 8))];
}

/** Партия до хода 3: первый ход p1 и ход p2 пропущены. */
function duel(p1: BattleCard, p2: BattleCard, seed = 'duel'): Runner {
  const r = new Runner(config(deckOf(p1), deckOf(p2), seed)).setup({ first: 'p1' });
  r.do('p1', { a: 'endTurn' });
  r.do('p2', { a: 'endTurn' });
  return r;
}

const of = <T extends BattleEvent['t']>(ev: BattleEvent[], t: T) => ev.filter((e): e is Extract<BattleEvent, { t: T }> => e.t === t);

describe('урон, слабость, сопротивление', () => {
  it('слабость ×2, нокаут, приз, пустой стол — победа', () => {
    const r = duel(C.pikachu, C.poliwag);
    charge(r.state, 'p1', 'Lightning Energy', 3);
    const target = r.state.players.p2.active!.top;
    const ev = r.do('p1', { a: 'attack', index: 1 });
    expect(of(ev, 'attack')[0]).toMatchObject({ name: 'Pika Punch', energy: 'Lightning', targets: [target] });
    expect(of(ev, 'damage')[0]).toMatchObject({ target, amount: 100, weakness: true, resistance: false, hpLeft: 0 });
    expect(of(ev, 'knockout')[0]).toEqual({ t: 'knockout', target });
    expect(of(ev, 'takePrize')[0]).toMatchObject({ t: 'takePrize', player: 'p1', cards: [{ zone: { kind: 'prize', player: 'p1' } }] });
    expect(of(ev, 'gameOver')[0]).toEqual({ t: 'gameOver', winner: 'p1', reason: 'noPokemon' });
    expect(r.state.players.p2.discard).toContain(target);
  });

  it('сопротивление −30', () => {
    const r = duel(C.cubone, C.drowzee);
    become(r, 'p1', C.marowak);
    charge(r.state, 'p1', 'Fighting Energy', 1);
    const ev = r.do('p1', { a: 'attack', index: 0 });
    expect(of(ev, 'damage')).toEqual([]);
    expect(r.state.players.p2.active!.damage).toBe(0);
  });

  it('после нокаута соперник выбирает нового активного, потом его ход', () => {
    const r = duel(C.pikachu, C.poliwag);
    const bench = benchFromDeck(r.state, 'p2', 'Poliwag');
    charge(r.state, 'p1', 'Lightning Energy', 3);
    r.do('p1', { a: 'attack', index: 1 });
    const pr = r.state.prompt!;
    expect(pr).toMatchObject({ kind: 'promote', player: 'p2', options: [bench] });
    expect(r.try('p1', { a: 'endTurn' })).toBe('Ждём, пока соперник сделает выбор.');
    r.do('p2', { a: 'choose', promptId: pr.id, picks: [bench] });
    expect(r.state.players.p2.active!.top).toBe(bench);
    expect(r.state.current).toBe('p2');
    expect(r.state.turn).toBe(4);
  });

  it('ex отдаёт 2 приза, Mega ex — 3', () => {
    for (const [card, left] of [[C.jynxEx, 4], [C.megaVenusaurEx, 3]] as const) {
      const r = duel(C.pikachu, C.drowzee);
      benchFromDeck(r.state, 'p2', 'Drowzee');
      become(r, 'p2', card);
      r.state.players.p2.active!.damage = (card.hp ?? 0) - 10;
      charge(r.state, 'p1', 'Lightning Energy', 3);
      r.do('p1', { a: 'attack', index: 1 });
      expect(r.state.players.p1.prizes.filter(Boolean)).toHaveLength(left);
    }
  });

  it('последний приз — победа по призам', () => {
    const r = duel(C.pikachu, C.drowzee);
    benchFromDeck(r.state, 'p2', 'Drowzee');
    r.state.players.p1.prizes = r.state.players.p1.prizes.map((id, i) => (i === 0 ? id : null));
    r.state.players.p2.active!.damage = 70;
    charge(r.state, 'p1', 'Lightning Energy', 3);
    const ev = r.do('p1', { a: 'attack', index: 1 });
    expect(of(ev, 'gameOver')[0]).toEqual({ t: 'gameOver', winner: 'p1', reason: 'prizes' });
  });

  it('оба выиграли одним способом — тай-брейк', () => {
    // Raichu бьёт и выбывает от отдачи: p1 берёт последний приз, у p1 пустой стол.
    const r = duel(C.pikachu, C.drowzee);
    become(r, 'p1', C.raichu);
    r.state.players.p1.active!.damage = 70;
    r.state.players.p1.prizes = r.state.players.p1.prizes.map((id, i) => (i === 0 ? id : null));
    benchFromDeck(r.state, 'p2', 'Drowzee');
    charge(r.state, 'p1', 'Lightning Energy', 3);
    const ev = r.do('p1', { a: 'attack', index: 0 });
    expect(of(ev, 'gameOver')[0]).toEqual({ t: 'gameOver', winner: null, reason: 'tiebreaker' });
  });

  it('отдача по себе может выбить своего — приз берёт соперник', () => {
    const r = duel(C.pikachu, C.drowzee);
    become(r, 'p1', C.raichu);
    benchFromDeck(r.state, 'p1', 'Pikachu');
    benchFromDeck(r.state, 'p2', 'Drowzee');
    r.state.players.p1.active!.damage = 70;
    charge(r.state, 'p1', 'Lightning Energy', 3);
    r.do('p1', { a: 'attack', index: 0 });
    expect(r.state.players.p2.prizes.filter(Boolean)).toHaveLength(5);
    expect(r.state.players.p1.prizes.filter(Boolean)).toHaveLength(5);
    // Оба остались без активного: первым выбирает тот, чей ход следующий.
    expect(r.state.prompt).toMatchObject({ kind: 'promote', player: 'p2' });
  });

  it('нет энергии на атаку — отказ; нет атаки — отказ', () => {
    const r = duel(C.pikachu, C.drowzee);
    charge(r.state, 'p1', 'Lightning Energy', 1);
    charge(r.state, 'p1', 'Fire Energy', 1);
    expect(r.try('p1', { a: 'attack', index: 1 })).toBe('Для атаки Pika Punch не хватает энергии.');
    expect(r.try('p1', { a: 'attack', index: 5 })).toBe('У покемона нет такой атаки.');
  });
});

describe('особые состояния и проверка между ходами', () => {
  it('отравление: 10 урона на каждой проверке', () => {
    const r = duel(C.nidoranF, C.drowzee);
    charge(r.state, 'p1', 'Darkness Energy', 2);
    r.do('p1', { a: 'attack', index: 0 });
    const d = r.state.players.p2.active!;
    expect(d.conditions).toEqual(['poisoned']);
    expect(d.damage).toBe(50); // 20 атака ×2 (слабость Drowzee к тьме) + 10 яд
    r.do('p2', { a: 'endTurn' });
    expect(r.state.players.p2.active!.damage).toBe(60);
  });

  it('ожог: 20 урона, потом монетка; орёл — проходит', () => {
    const r = duel(C.vulpix, C.drowzee);
    become(r, 'p1', C.ninetalesEx);
    charge(r.state, 'p1', 'Fire Energy', 1);
    forceCoins(r, true);
    const ev = r.do('p1', { a: 'attack', index: 0 });
    const tail = ev.slice(ev.findIndex((e) => e.t === 'condition' && e.add === 'burned') + 1);
    expect(tail[0]).toMatchObject({ t: 'damage', amount: 20 });
    expect(tail[1]).toMatchObject({ t: 'coinFlip', heads: true, reason: 'condition' });
    expect(r.state.players.p2.active!.conditions).toEqual([]);
    expect(r.state.players.p2.active!.damage).toBe(50);
  });

  it('ожог остаётся на решке', () => {
    const r = duel(C.vulpix, C.drowzee);
    become(r, 'p1', C.ninetalesEx);
    charge(r.state, 'p1', 'Fire Energy', 1);
    forceCoins(r, false);
    r.do('p1', { a: 'attack', index: 0 });
    expect(r.state.players.p2.active!.conditions).toEqual(['burned']);
  });

  it('сон: не атакует и не отступает, монетка на проверке', () => {
    const r = duel(C.paras, C.drowzee);
    charge(r.state, 'p1', 'Grass Energy', 2);
    forceCoins(r, false); // проверка после хода p1: решка — спит
    r.do('p1', { a: 'attack', index: 0 });
    expect(r.state.players.p2.active!.conditions).toEqual(['asleep']);
    charge(r.state, 'p2', 'Psychic Energy', 2);
    const bench = benchFromDeck(r.state, 'p2', 'Drowzee');
    expect(r.try('p2', { a: 'attack', index: 0 })).toBe('Спящий покемон не может атаковать.');
    expect(r.try('p2', { a: 'retreat', to: bench, discard: r.state.players.p2.active!.energy })).toBe(
      'Спящий покемон не может отступить.',
    );
    forceCoins(r, true);
    r.do('p2', { a: 'endTurn' });
    expect(r.state.players.p2.active!.conditions).toEqual([]);
  });

  it('паралич проходит после следующего хода хозяина', () => {
    const r = duel(C.poliwag, C.drowzee);
    charge(r.state, 'p1', 'Water Energy', 1);
    forceCoins(r, true);
    r.do('p1', { a: 'attack', index: 0 });
    expect(r.state.players.p2.active!.conditions).toEqual(['paralyzed']);
    charge(r.state, 'p2', 'Psychic Energy', 2);
    expect(r.try('p2', { a: 'attack', index: 0 })).toBe('Парализованный покемон не может атаковать.');
    r.do('p2', { a: 'endTurn' });
    expect(r.state.players.p2.active!.conditions).toEqual([]);
  });

  it('смятение: решка — атаки нет, 30 урона себе, ход кончается', () => {
    const r = duel(C.koffing, C.drowzee);
    charge(r.state, 'p1', 'Darkness Energy', 2);
    r.do('p1', { a: 'attack', index: 0 });
    expect(r.state.players.p2.active!.conditions).toEqual(['confused']);
    charge(r.state, 'p2', 'Psychic Energy', 2);
    forceCoins(r, false);
    const ev = r.do('p2', { a: 'attack', index: 0 });
    expect(of(ev, 'attack')).toEqual([]);
    expect(of(ev, 'damage')[0]).toMatchObject({ amount: 30, target: r.state.players.p2.active!.top });
    expect(r.state.current).toBe('p1');
  });

  it('смятение: орёл — атака как обычно', () => {
    const r = duel(C.koffing, C.drowzee);
    charge(r.state, 'p1', 'Darkness Energy', 2);
    r.do('p1', { a: 'attack', index: 0 });
    charge(r.state, 'p2', 'Psychic Energy', 2);
    forceCoins(r, true);
    const ev = r.do('p2', { a: 'attack', index: 0 });
    expect(of(ev, 'attack')).toHaveLength(1);
    expect(r.state.players.p1.active!.damage).toBe(30);
  });

  it('сон, смятение и паралич вытесняют друг друга, яд и ожог совмещаются', () => {
    const r = duel(C.pikachu, C.drowzee);
    const t = r.state.players.p2.active!.top;
    for (const add of ['poisoned', 'burned', 'asleep', 'confused'] as const) {
      r.do('p1', { a: 'manual', op: { op: 'condition', target: t, add } });
    }
    expect([...r.state.players.p2.active!.conditions].sort()).toEqual(['burned', 'confused', 'poisoned']);
  });

  it('проверка идёт в порядке книги: яд, потом ожог', () => {
    const r = duel(C.pikachu, C.drowzee);
    const t = r.state.players.p2.active!.top;
    r.do('p1', { a: 'manual', op: { op: 'condition', target: t, add: 'burned' } });
    r.do('p1', { a: 'manual', op: { op: 'condition', target: t, add: 'poisoned' } });
    forceCoins(r, false);
    const ev = r.do('p1', { a: 'endTurn' });
    expect(of(ev, 'damage').map((e) => e.amount)).toEqual([10, 20]);
  });

  it('нокаут на проверке между ходами даёт приз', () => {
    const r = duel(C.pikachu, C.drowzee);
    benchFromDeck(r.state, 'p2', 'Drowzee');
    const t = r.state.players.p2.active!.top;
    r.state.players.p2.active!.damage = 70;
    r.do('p1', { a: 'manual', op: { op: 'condition', target: t, add: 'poisoned' } });
    const ev = r.do('p1', { a: 'endTurn' });
    expect(of(ev, 'knockout')[0]).toEqual({ t: 'knockout', target: t });
    expect(r.state.players.p1.prizes.filter(Boolean)).toHaveLength(5);
    expect(r.state.prompt?.kind).toBe('promote');
  });
});

describe('раз за партию', () => {
  it('атака GX — один раз', () => {
    const r = duel(C.cubone, C.drowzee);
    become(r, 'p1', C.lycanrocGx);
    benchFromDeck(r.state, 'p2', 'Drowzee');
    benchFromDeck(r.state, 'p2', 'Drowzee');
    charge(r.state, 'p1', 'Fighting Energy', 2);
    const ev = r.do('p1', { a: 'attack', index: 1 });
    // 50 за каждого на скамейке соперника: 100, сопротивление Drowzee −30.
    expect(of(ev, 'damage')[0]).toMatchObject({ amount: 70, resistance: true });
    expect(r.state.players.p1.gxUsed).toBe(true);
    r.do('p2', { a: 'endTurn' });
    charge(r.state, 'p1', 'Fighting Energy', 1);
    expect(r.try('p1', { a: 'attack', index: 1 })).toBe('Атаку GX можно использовать только один раз за партию.');
    expect(r.try('p1', { a: 'attack', index: 0 })).toBeNull();
  });

  it('сила VSTAR — один раз', () => {
    const r = duel(C.arceusV, C.drowzee);
    const id = become(r, 'p1', C.arceusVstar);
    const ev = r.do('p1', { a: 'useAbility', source: id, index: 0 });
    expect(ev[0]).toEqual({ t: 'useAbility', source: id, name: 'Starbirth' });
    expect(of(ev, 'manualEffect')).toHaveLength(1);
    expect(r.try('p1', { a: 'useAbility', source: id, index: 0 })).toBe('Силу VSTAR можно использовать только один раз за партию.');
  });
});

describe('ручной режим', () => {
  it('атака с неразобранным текстом: ход не кончается, можно только ящик инструментов и «завершить»', () => {
    const r = duel(C.pikachu, C.drowzee);
    charge(r.state, 'p1', 'Lightning Energy', 1);
    const ev = r.do('p1', { a: 'attack', index: 0 });
    expect(of(ev, 'manualEffect')[0]!.text).toMatch(/^Search your deck/);
    expect(r.state.afterAttack).toBe(true);
    expect(r.state.current).toBe('p1');
    expect(r.try('p1', { a: 'attack', index: 0 })).toMatch(/Атака уже была/);
    const energyId = r.state.players.p1.deck.find((id) => r.state.cards[id]!.card.name === 'Lightning Energy')!;
    const active = r.state.players.p1.active!.top;
    r.do('p1', { a: 'manual', op: { op: 'move', card: energyId, to: { kind: 'attached', to: active, as: 'energy' } } });
    r.do('p1', { a: 'manual', op: { op: 'shuffle' } });
    expect(r.state.players.p1.active!.energy).toContain(energyId);
    r.do('p1', { a: 'endTurn' });
    expect(r.state.current).toBe('p2');
    expect(r.state.afterAttack).toBe(false);
  });

  it('счётчики урона руками могут выбить покемона', () => {
    const r = duel(C.pikachu, C.drowzee);
    benchFromDeck(r.state, 'p2', 'Drowzee');
    const t = r.state.players.p2.active!.top;
    r.do('p1', { a: 'manual', op: { op: 'addDamage', target: t, amount: 80 } });
    expect(r.state.prompt?.kind).toBe('promote');
    expect(r.state.players.p1.prizes.filter(Boolean)).toHaveLength(5);
  });

  it('ручные действия — только в свой ход и с проверкой', () => {
    const r = duel(C.pikachu, C.drowzee);
    const t = r.state.players.p2.active!.top;
    expect(r.try('p2', { a: 'manual', op: { op: 'flip' } })).toBe('Сейчас ход соперника.');
    expect(r.try('p1', { a: 'manual', op: { op: 'addDamage', target: t, amount: 0 } })).toBe('Урон — целое число, не ноль.');
    const mine = r.state.players.p1.hand[0]!;
    expect(r.try('p1', { a: 'manual', op: { op: 'move', card: mine, to: { kind: 'hand', player: 'p2' } } })).toBe(
      'Карту можно положить только в зоны её хозяина.',
    );
    const ev = r.do('p1', { a: 'manual', op: { op: 'flip' } });
    expect(ev[0]).toMatchObject({ t: 'coinFlip', player: 'p1', reason: 'effect' });
  });

  it('сдаться можно в любой момент', () => {
    const r = duel(C.pikachu, C.drowzee);
    const ev = r.do('p2', { a: 'concede' });
    expect(ev).toEqual([{ t: 'gameOver', winner: 'p1', reason: 'concede' }]);
    expect(r.try('p1', { a: 'endTurn' })).toBe('Партия окончена.');
  });
});
