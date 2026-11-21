/**
 * Ящик инструментов ручного режима: то, что эффект карты делает, а движок
 * не умеет. Каждое действие идёт в журнал, соперник видит его событием.
 * Ручные действия делает только тот, чей ход.
 */
import type { InstanceId, ManualOp, PlayerId, Zone } from '../contract';
import {
  addCondition,
  coin,
  detach,
  draw,
  findSlot,
  heal,
  log,
  moveEvent,
  newSlot,
  ownerOf,
  placeDamage,
  reject,
  removeCondition,
  shuffleDeck,
  slotZone,
  zoneOf,
  cardOf,
  type Game,
  type SlotRef,
} from './core';

function mustSlot(g: Game, id: InstanceId): SlotRef {
  const ref = findSlot(g.s, id);
  if (!ref) reject('Этого покемона нет в игре.');
  return ref;
}

/** Снять верхнюю карту с покемона: под ней прежняя стадия — она становится верхней; иначе покемон уходит из игры, прикреплённое — в сброс. */
function liftTop(g: Game, ref: SlotRef): void {
  const p = g.s.players[ref.owner];
  const sl = ref.slot;
  if (sl.under.length > 0) {
    sl.top = sl.under.pop()!;
    sl.conditions = [];
    delete sl.paralyzedTurn;
    return;
  }
  if (ref.where === 'active') p.active = null;
  else p.bench[ref.where] = null;
  for (const id of [...sl.energy, ...sl.tools]) {
    p.discard.push(id);
    moveEvent(g, id, { kind: 'attached', to: sl.top, as: sl.energy.includes(id) ? 'energy' : 'tool' }, { kind: 'discard', player: ref.owner }, true);
  }
}

function zonePlayer(zone: Zone): PlayerId | null {
  return 'player' in zone ? zone.player : null;
}

function manualMove(g: Game, id: InstanceId, to: Zone): void {
  const s = g.s;
  const owner = ownerOf(s, id);
  const from = zoneOf(s, id);
  if (!from) reject('Карта сейчас нигде не лежит.');
  const zp = zonePlayer(to);
  if (zp && zp !== owner) reject('Карту можно положить только в зоны её хозяина.');
  const card = cardOf(s, id);
  const p = s.players[owner];

  // Проверить место назначения до того, как карта уйдёт со старого места.
  if (to.kind === 'active' && p.active) reject('Место активного покемона занято.');
  if (to.kind === 'bench' && (to.slot < 0 || to.slot >= p.benchSize || p.bench[to.slot])) reject('Это место на скамейке занято.');
  if ((to.kind === 'active' || to.kind === 'bench') && card.category !== 'Pokemon') reject('В игру так выкладывают только покемонов.');
  if (to.kind === 'prize' && (to.slot < 0 || to.slot >= p.prizes.length || p.prizes[to.slot])) reject('Эта ячейка призов занята.');
  if (to.kind === 'stadium' && card.trainerType !== 'Stadium') reject('Это не стадион.');
  const target = to.kind === 'attached' ? mustSlot(g, to.to) : null;
  if (target && slotOfCard(g, id)?.slot === target.slot) reject('Карта уже на этом покемоне.');

  const ref = findSlot(s, id);
  if (ref && ref.slot.top === id) liftTop(g, ref);
  else detach(s, id);

  switch (to.kind) {
    case 'deck':
      p.deck.unshift(id);
      break;
    case 'hand':
      p.hand.push(id);
      break;
    case 'discard':
      p.discard.push(id);
      break;
    case 'lostZone':
      p.lostZone.push(id);
      break;
    case 'prize':
      p.prizes[to.slot] = id;
      break;
    case 'active':
      p.active = newSlot(id, s.turn);
      break;
    case 'bench':
      p.bench[to.slot] = newSlot(id, s.turn);
      break;
    case 'stadium':
      if (s.stadium) {
        const old = s.stadium;
        s.stadium = null;
        s.players[old.owner].discard.push(old.id);
        moveEvent(g, old.id, { kind: 'stadium' }, { kind: 'discard', player: old.owner }, true);
      }
      s.stadium = { id, owner };
      break;
    case 'attached': {
      const t = target!;
      if (to.as === 'energy') t.slot.energy.push(id);
      else if (to.as === 'tool') t.slot.tools.push(id);
      else {
        // «Эволюция» руками: карта ложится сверху, прежняя верхняя уходит под неё.
        t.slot.under.push(t.slot.top);
        t.slot.top = id;
        t.slot.conditions = [];
        delete t.slot.paralyzedTurn;
      }
      break;
    }
  }
  const shown: Zone = to.kind === 'bench' || to.kind === 'active' ? slotZone(findSlot(s, id)!) : to;
  moveEvent(g, id, from, shown);
}

function slotOfCard(g: Game, id: InstanceId): SlotRef | null {
  return findSlot(g.s, id) ?? allSlotsWith(g, id);
}

function allSlotsWith(g: Game, id: InstanceId): SlotRef | null {
  const z = zoneOf(g.s, id);
  return z?.kind === 'attached' ? findSlot(g.s, z.to) : null;
}

export function applyManual(g: Game, by: PlayerId, op: ManualOp): void {
  switch (op.op) {
    case 'addDamage': {
      const ref = mustSlot(g, op.target);
      if (!Number.isInteger(op.amount) || op.amount === 0) reject('Урон — целое число, не ноль.');
      if (op.amount > 0) placeDamage(g, ref, op.amount);
      else heal(g, ref, -op.amount);
      log(g, `Вручную: ${op.amount > 0 ? 'урон' : 'лечение'} ${Math.abs(op.amount)}.`);
      return;
    }
    case 'move':
      manualMove(g, op.card, op.to);
      log(g, 'Вручную: карта перемещена.');
      return;
    case 'condition': {
      const ref = mustSlot(g, op.target);
      if (!op.add && !op.remove) reject('Не указано, какое состояние наложить или снять.');
      if (op.add && ref.where !== 'active') reject('Особые состояния бывают только у активного покемона.');
      if (op.remove) removeCondition(g, ref, op.remove);
      if (op.add) addCondition(g, ref, op.add);
      return;
    }
    case 'flip':
      coin(g, by, 'effect');
      return;
    case 'shuffle':
      shuffleDeck(g, by);
      return;
    case 'draw': {
      if (!Number.isInteger(op.count) || op.count < 1) reject('Сколько карт взять — целое число от 1.');
      draw(g, by, op.count);
      return;
    }
  }
}

