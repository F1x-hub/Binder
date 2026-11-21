/**
 * Простой жадный бот поверх `allowedActions`: сам правил не знает, выбирает из того, что
 * движок разрешил. Порядок хода: выложить базовых, эволюционировать, безопасные тренеры
 * и способности со сценарием, энергия туда, где она ближе всего даёт атаку, отступление,
 * если активный бесполезен, и сильнейшая атака. Тренеры и способности без сценария
 * (ручной режим) бот не играет.
 */
import type { BattleAction, BattleAttack, BattleCard, InstanceId, PlayerId } from '../contract';
import { allowedActions, abilityEffectFor, attackEffectFor, other, trainerEffectFor, type GameState, type Slot } from '../engine';
import { canPay, unitsOf } from '../engine/rules';
import { hpBonusOf } from '../engine/effects/passive';

function card(s: GameState, id: InstanceId): BattleCard {
  return s.cards[id]!.card;
}

function slotOf(s: GameState, id: InstanceId): Slot | null {
  for (const pl of ['p1', 'p2'] as const) {
    const p = s.players[pl];
    if (p.active?.top === id) return p.active;
    for (const b of p.bench) if (b?.top === id) return b;
  }
  return null;
}

function hpLeft(s: GameState, slot: Slot): number {
  const top = card(s, slot.top);
  const stadium = s.stadium ? card(s, s.stadium.id) : null;
  return (top.hp ?? 0) + hpBonusOf(top, slot.tools.map((t) => card(s, t)), stadium) - slot.damage;
}

function units(s: GameState, slot: Slot) {
  return slot.energy.flatMap((id) => unitsOf(card(s, id)));
}

/** Сколько энергии не хватает до самой дешёвой атаки (0 — уже может атаковать). */
function missingForAttack(s: GameState, slot: Slot): number {
  const have = units(s, slot);
  let best = Infinity;
  for (const atk of card(s, slot.top).attacks ?? []) {
    if (canPay(atk.cost, have)) return 0;
    best = Math.min(best, Math.max(1, atk.cost.length - have.length));
  }
  return best;
}

/** Грубая оценка урона атаки по активному сопернику. */
function attackValue(s: GameState, attacker: Slot, atk: BattleAttack, me: PlayerId): number {
  const def = s.players[other(me)].active;
  let dmg = atk.damage;
  if (atk.damageMod === '×' && !attackEffectFor(atk)) dmg = 0;
  if (def && dmg > 0) {
    const d = card(s, def.top);
    const types = card(s, attacker.top).types ?? [];
    if ((d.weakness ?? []).some((w) => types.includes(w.type))) dmg *= 2;
    if ((d.resistance ?? []).some((r) => types.includes(r.type))) dmg -= 30;
    if (dmg >= hpLeft(s, def)) dmg += 1000; // нокаут дороже всего
  }
  // Атаки без разобранного эффекта бот не любит: эффект пришлось бы делать руками
  if (atk.text.trim() && !attackEffectFor(atk)) dmg -= 15;
  return dmg;
}

function pick<T extends BattleAction['a']>(legal: BattleAction[], a: T): Extract<BattleAction, { a: T }>[] {
  return legal.filter((x): x is Extract<BattleAction, { a: T }> => x.a === a);
}

/** Ответ на запрос: лучший вариант по смыслу запроса. */
function choose(s: GameState, me: PlayerId, legal: BattleAction[]): BattleAction | null {
  const prompt = s.prompt!;
  const options = pick(legal, 'choose');
  if (!options.length) return null;
  const score = (picks: string[]): number => {
    const id = picks[0];
    if (!id) return -1;
    switch (prompt.kind) {
      case 'chooseFirst':
        return id === 'first' ? 1 : 0;
      case 'mulliganDraw':
        return Number(id);
      case 'promote':
      case 'chooseTarget': {
        const slot = slotOf(s, id);
        if (s.promptStep?.kind === 'heal') return slot ? slot.damage : 0;
        if (s.promptStep?.kind === 'gust') return slot ? 1000 - hpLeft(s, slot) : 0;
        if (s.promptStep?.kind === 'moveEnergyTo') return s.players[me].active?.top === id ? 10 : 1;
        if (!slot) return 0;
        // Свой новый активный: готовый атаковать и живучий
        return (missingForAttack(s, slot) === 0 ? 1000 : 0) + hpLeft(s, slot);
      }
      case 'chooseCards': {
        const c = card(s, id);
        if (s.promptStep?.kind === 'searchDeck' && s.promptStep.to === 'bench') return c.hp ?? 0;
        // Поиск в руку: эволюция для того, кто уже в игре, потом энергия, потом покемон
        const mine = [s.players[me].active, ...s.players[me].bench].filter((x): x is Slot => !!x);
        if (c.evolvesFrom && mine.some((sl) => card(s, sl.top).name === c.evolvesFrom)) return 300;
        if (c.category === 'Energy') return 200;
        if (c.category === 'Pokemon') return 100 + (c.hp ?? 0) / 10;
        return 50;
      }
      default:
        return 0;
    }
  };
  return options.reduce((best, o) => (score(o.picks) > score(best.picks) ? o : best));
}

/** Подготовка: активным — самого живучего базового, остальных базовых — на скамейку. */
function setup(s: GameState, me: PlayerId, legal: BattleAction[]): BattleAction {
  const p = s.players[me];
  if (!p.active) {
    const options = pick(legal, 'placeActive');
    if (options.length) return options.reduce((a, b) => ((card(s, b.card).hp ?? 0) > (card(s, a.card).hp ?? 0) ? b : a));
  }
  const bench = pick(legal, 'placeBench');
  if (bench.length) return bench[0]!;
  return { a: 'ready' };
}

function turn(s: GameState, me: PlayerId, legal: BattleAction[]): BattleAction {
  const p = s.players[me];
  if (s.afterAttack) return { a: 'endTurn' };

  const evolve = pick(legal, 'evolve');
  if (evolve.length) return evolve[0]!;
  const basic = pick(legal, 'playBasic');
  if (basic.length && p.bench.filter(Boolean).length < 4) return basic[0]!;

  // Тренеры и способности со сценарием
  for (const a of pick(legal, 'playTrainer')) {
    const c = card(s, a.card);
    if (!trainerEffectFor(c)) continue;
    if (c.trainerType === 'Tool') {
      const target = a.targets?.[0] && slotOf(s, a.targets[0]);
      if (target && p.active === target) return a;
      continue;
    }
    if (c.trainerType === 'Stadium' && s.stadium) continue;
    if (c.name === "Professor's Research" && p.hand.length > 4) continue;
    if (c.name === 'Switch') continue; // меняться бот решает отступлением
    return a;
  }
  for (const a of pick(legal, 'useAbility')) {
    const ability = card(s, a.source).abilities?.[a.index];
    // Перенос энергии «сколько угодно раз» бот не трогает: иначе гонял бы её по кругу
    if (!ability || !abilityEffectFor(ability) || /as often as you like/i.test(ability.text)) continue;
    return a;
  }

  // Энергия: активному, если ему не хватает на атаку, иначе тому на скамейке, кому ближе всех до атаки
  const attach = pick(legal, 'attachEnergy');
  if (attach.length) {
    const scoreTarget = (id: InstanceId) => {
      const slot = slotOf(s, id)!;
      const missing = missingForAttack(s, slot);
      const isActive = p.active?.top === id;
      return (isActive && missing > 0 ? 1000 : 0) + (missing > 0 ? 100 - missing : 0) + (card(s, slot.top).hp ?? 0) / 100;
    };
    return attach.reduce((a, b) => (scoreTarget(b.target) > scoreTarget(a.target) ? b : a));
  }

  // Атака
  const attacks = pick(legal, 'attack');
  if (attacks.length && p.active) {
    const active = p.active;
    const value = (a: Extract<BattleAction, { a: 'attack' }>) => {
      let v = attackValue(s, active, card(s, active.top).attacks![a.index]!, me);
      // Урон по скамейке — по самому слабому
      const t = a.targets?.[0] && slotOf(s, a.targets[0]);
      if (t) v += 100 - hpLeft(s, t) / 10;
      return v;
    };
    const best = attacks.reduce((a, b) => (value(b) > value(a) ? b : a));
    if (value(best) > 0) return best;
  }

  // Отступить, если активный не может атаковать, а на скамейке есть готовый
  const retreat = pick(legal, 'retreat');
  if (retreat.length && p.active && missingForAttack(s, p.active) > 0 && !p.retreated) {
    const ready = retreat.find((r) => {
      const slot = slotOf(s, r.to);
      return slot && missingForAttack(s, slot) === 0;
    });
    if (ready) return ready;
  }
  if (attacks.length) return attacks[0]!;
  return { a: 'endTurn' };
}

/** Следующее действие бота; null — сейчас ходить не ему. */
export function botAction(s: GameState, me: PlayerId): BattleAction | null {
  if (s.phase === 'over') return null;
  const legal = allowedActions(s, me);
  if (s.prompt) return s.prompt.player === me ? choose(s, me, legal) : null;
  if (s.phase === 'setup') return s.players[me].ready ? null : setup(s, me, legal);
  if (s.current !== me) return null;
  return turn(s, me, legal);
}
