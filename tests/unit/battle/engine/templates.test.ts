import { afterEach, describe, expect, it } from 'vitest';
import type { BattleEvent } from '../../../../src/battle/contract';
import { clearScripts, normalizeEffectText, parseAttackText, registerAttackScript, registerCardScript } from '../../../../src/battle/engine';
import { C, config, energy, repeat } from './fixtures';
import { become, benchFromDeck, charge, forceCoins, Runner } from './harness';

/** Тексты атак набора 151 (sv03.5) из TCGdex. */
const PARSED = [
  'Heal 20 damage from this Pokémon.',
  'Discard an Energy from this Pokémon.',
  'Discard 3 Energy from this Pokémon.',
  'Discard 2 {R} Energy from this Pokémon.',
  'This Pokémon also does 50 damage to itself.',
  "Your opponent's Active Pokémon is now Poisoned.",
  "Your opponent's Active Pokémon is now Confused and Poisoned.",
  "Flip a coin. If heads, your opponent's Active Pokémon is now Burned.",
  "Flip a coin. If heads, your opponent's Active Pokémon is now Paralyzed.",
  'This Pokémon is now Confused.',
  'Flip 2 coins. This attack does 10 damage for each heads.',
  'Flip a coin until you get tails. This attack does 40 damage for each heads.',
  "This attack does 30 more damage for each of your opponent's Benched Pokémon.",
  "This attack does 10 more damage for each damage counter on your opponent's Active Pokémon.",
  "This attack also does 30 damage to 1 of your opponent's Benched Pokémon. (Don't apply Weakness and Resistance for Benched Pokémon.)",
  "This attack also does 10 damage to each of your opponent's Benched Pokémon. (Don't apply Weakness and Resistance for Benched Pokémon.)",
  "This attack does 50 damage for each of your opponent's Benched Pokémon. (You can't use more than 1 GX attack in a game.)",
];

/** Не разбираются целиком — должны уйти в ручной режим. */
const MANUAL = [
  // Одна монетка на два исхода: шаблоны бросили бы две.
  'Flip a coin. If tails, this Pokémon also does 20 damage to itself. If heads, this attack does 20 more damage.',
  'If this Pokémon has any damage counters on it, this attack does 100 more damage.',
  'Search your deck for a Basic {L} Energy card and attach it to this Pokémon. Then, shuffle your deck.',
  "Your opponent's Active Pokémon is now Confused. During your opponent's next turn, they can't play any Item cards from their hand.",
  'Flip a coin until you get tails. This attack does 90 damage for each heads. If the first flip is tails, your opponent\'s Active Pokémon is now Confused.',
  'Both Active Pokémon are now Asleep.',
];

describe('разборщик шаблонов', () => {
  it.each(PARSED)('разбирает: %s', (text) => {
    expect(parseAttackText(text)).not.toBeNull();
  });

  it.each(MANUAL)('не разбирает: %s', (text) => {
    expect(parseAttackText(text)).toBeNull();
  });

  it('нормализация: регистр, апострофы, é', () => {
    expect(normalizeEffectText("  Your opponent’s Active  Pokémon ")).toBe("your opponent's active pokemon");
  });
});

const TYPES = ['Fire', 'Water', 'Lightning', 'Grass', 'Psychic', 'Fighting', 'Darkness'] as const;
function duel(seed = 'tpl'): Runner {
  const deck = (b: typeof C.pikachu) => [...repeat(b, 4), ...TYPES.flatMap((t) => repeat(energy(t), 8))];
  const r = new Runner(config(deck(C.cubone), deck(C.drowzee), seed)).setup({ first: 'p1' });
  r.do('p1', { a: 'endTurn' });
  r.do('p2', { a: 'endTurn' });
  return r;
}
const damages = (ev: BattleEvent[]) => ev.filter((e) => e.t === 'damage').map((e) => (e as { amount: number }).amount);

describe('эффекты шаблонов в бою', () => {
  it('монетки на урон: 10 за каждого орла', () => {
    const r = duel();
    charge(r.state, 'p1', 'Fighting Energy', 1);
    forceCoins(r, true, true);
    const ev = r.do('p1', { a: 'attack', index: 0 });
    expect(ev.filter((e) => e.t === 'coinFlip')).toHaveLength(2);
    // 20 урона минус сопротивление Drowzee к бою 30 — урона нет.
    expect(damages(ev)).toEqual([]);
  });

  it('урон по скамейке требует цель и не учитывает слабость и сопротивление', () => {
    const r = duel();
    become(r, 'p1', C.marowak);
    const bench = benchFromDeck(r.state, 'p2', 'Drowzee');
    charge(r.state, 'p1', 'Fighting Energy', 1);
    expect(r.try('p1', { a: 'attack', index: 0 })).toBe('Выберите покемона на скамейке соперника.');
    const ev = r.do('p1', { a: 'attack', index: 0, targets: [bench] });
    expect(ev.find((e) => e.t === 'attack')).toMatchObject({ targets: [r.state.players.p2.active!.top, bench] });
    expect(r.state.players.p2.bench.find((b) => b?.top === bench)!.damage).toBe(30);
    expect(r.state.players.p2.active!.damage).toBe(0); // 30 − 30
  });

  it('урон по всей скамейке', () => {
    const r = duel();
    become(r, 'p1', C.weezing);
    const b1 = benchFromDeck(r.state, 'p2', 'Drowzee');
    const b2 = benchFromDeck(r.state, 'p2', 'Drowzee');
    charge(r.state, 'p1', 'Darkness Energy', 2);
    const active = r.state.players.p2.active!.top;
    const ev = r.do('p1', { a: 'attack', index: 0 });
    for (const id of [b1, b2]) expect(r.state.players.p2.bench.find((b) => b?.top === id)!.damage).toBe(10);
    // 50 ×2 (слабость Drowzee к тьме) = 100 при 80 HP.
    expect(ev).toContainEqual({ t: 'knockout', target: active });
  });

  it('«за каждый счётчик» и отдача', () => {
    const r = duel();
    become(r, 'p1', C.rattata);
    r.state.players.p2.active!.damage = 20;
    charge(r.state, 'p1', 'Fire Energy', 2);
    r.do('p1', { a: 'attack', index: 0 });
    expect(r.state.players.p2.active!.damage).toBe(20 + 40); // 20 + 10×2
  });

  it('сброс энергии с себя: выбранная или последняя', () => {
    const r = duel();
    become(r, 'p1', C.charmeleon);
    charge(r.state, 'p1', 'Fire Energy', 4);
    const first = r.state.players.p1.active!.energy[0]!;
    r.do('p1', { a: 'attack', index: 1, targets: [first] });
    expect(r.state.players.p1.active!.energy).toHaveLength(3);
    expect(r.state.players.p1.discard).toContain(first);
  });

  it('лечение себя', () => {
    const r = duel();
    become(r, 'p1', C.bulbasaur);
    r.state.players.p1.active!.damage = 30;
    charge(r.state, 'p1', 'Grass Energy', 2);
    const ev = r.do('p1', { a: 'attack', index: 0 });
    expect(ev.find((e) => e.t === 'heal')).toMatchObject({ amount: 20 });
    expect(r.state.players.p1.active!.damage).toBe(10);
  });

  it('атака «×» без разбора — урон 0 и ручной эффект', () => {
    const r = duel();
    become(r, 'p1', { ...C.cubone, attacks: [{ ...C.cubone.attacks![0]!, text: 'Flip a coin for each of your Pokémon in play. This attack does 10 damage for each heads.' }] });
    charge(r.state, 'p1', 'Fighting Energy', 1);
    const ev = r.do('p1', { a: 'attack', index: 0 });
    expect(damages(ev)).toEqual([]);
    expect(ev.some((e) => e.t === 'manualEffect')).toBe(true);
  });
});

describe('сценарии по тексту', () => {
  afterEach(() => clearScripts());

  it('сценарий атаки важнее шаблона и находится по нормализованному тексту', () => {
    registerAttackScript('HEAL 20 DAMAGE FROM THIS POKÉMON.', {
      afterDamage(ctx) {
        ctx.attacker.slot.damage = 0;
      },
    });
    const r = duel();
    become(r, 'p1', C.bulbasaur);
    r.state.players.p1.active!.damage = 50;
    charge(r.state, 'p1', 'Grass Energy', 2);
    r.do('p1', { a: 'attack', index: 0 });
    expect(r.state.players.p1.active!.damage).toBe(0);
  });

  it('сценарий тренера: проверка и запуск', () => {
    registerCardScript(C.nestBall.text!, {
      validate: (ctx) => (ctx.g.s.players[ctx.player].bench.every(Boolean) ? 'Скамейка полна.' : null),
      run(ctx) {
        ctx.g.ev.push({ t: 'log', text: 'сценарий' });
      },
    });
    const r = duel();
    const id = r.state.players.p1.deck.find((x) => r.state.cards[x]!.card.category === 'Energy')!;
    r.state.cards[id] = { owner: 'p1', card: C.nestBall };
    r.state.players.p1.deck.splice(r.state.players.p1.deck.indexOf(id), 1);
    r.state.players.p1.hand.push(id);
    const ev = r.do('p1', { a: 'playTrainer', card: id });
    expect(ev).toContainEqual({ t: 'log', text: 'сценарий' });
    expect(ev.some((e) => e.t === 'manualEffect')).toBe(false);
  });
});
