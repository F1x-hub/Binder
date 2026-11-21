/**
 * Допустимые действия игрока. Кандидаты перебираются широко, а оставляются
 * только те, что `apply` принимает: список и проверка не могут разойтись.
 * Ручные действия (`manual`) сюда не входят — их набор открытый.
 * У отступления перечисляется по одному способу оплаты на каждого покемона
 * скамейки: какую именно энергию сбросить, игрок выбирает сам.
 */
import type { BattleAction, InstanceId, LegalAction, PlayerId } from '../contract';
import { inPlay } from './core';
import { attackEffectFor } from './effects/registry';
import { apply } from './engine';
import { unitsOf } from './rules';
import { other, type GameState } from './state';

function retreatPayment(s: GameState, energy: InstanceId[], cost: number): InstanceId[] | null {
  const picked: InstanceId[] = [];
  let units = 0;
  // Сначала карты на одну единицу, чтобы не переплачивать двойной энергией.
  const sorted = [...energy].sort((a, b) => unitsOf(s.cards[a]!.card).length - unitsOf(s.cards[b]!.card).length);
  for (const id of sorted) {
    if (units >= cost) break;
    picked.push(id);
    units += unitsOf(s.cards[id]!.card).length;
  }
  return units >= cost ? picked : null;
}

function candidates(s: GameState, player: PlayerId): BattleAction[] {
  const out: BattleAction[] = [{ a: 'concede' }];
  if (s.phase === 'over') return [];
  if (s.prompt) {
    if (s.prompt.player !== player) return out;
    const { id, options, min, max } = s.prompt;
    if (max === 1) {
      if (min === 0) out.push({ a: 'choose', promptId: id, picks: [] });
      for (const o of options) out.push({ a: 'choose', promptId: id, picks: [o] });
    } else out.push({ a: 'choose', promptId: id, picks: options.slice(0, Math.max(min, Math.min(max, options.length))) });
    return out;
  }
  const p = s.players[player];
  if (s.phase === 'setup') {
    for (const id of p.hand) {
      out.push({ a: 'placeActive', card: id }, { a: 'placeBench', card: id });
    }
    out.push({ a: 'ready' });
    return out;
  }
  if (s.current !== player) return out;
  out.push({ a: 'endTurn' });
  const mine = inPlay(s, player);
  for (const id of p.hand) {
    out.push({ a: 'playBasic', card: id });
    const card = s.cards[id]!.card;
    const tool = card.trainerType === 'Tool' || card.trainerType === 'Technical Machine';
    if (!tool) out.push({ a: 'playTrainer', card: id });
    for (const r of mine) {
      out.push({ a: 'evolve', card: id, target: r.slot.top });
      out.push({ a: 'attachEnergy', card: id, target: r.slot.top });
      if (tool) out.push({ a: 'playTrainer', card: id, targets: [r.slot.top] });
    }
  }
  for (const r of mine) {
    const abilities = s.cards[r.slot.top]!.card.abilities ?? [];
    abilities.forEach((_, index) => out.push({ a: 'useAbility', source: r.slot.top, index }));
  }
  if (p.active) {
    const cost = s.cards[p.active.top]!.card.retreat ?? 0;
    // Не хватает энергии — кандидат всё равно есть: apply откажет с причиной для интерфейса
    const pay = retreatPayment(s, p.active.energy, cost) ?? [...p.active.energy];
    const bench = mine.filter((r) => r.where !== 'active');
    for (const r of bench) out.push({ a: 'retreat', to: r.slot.top, discard: pay });
    if (bench.length === 0) out.push({ a: 'retreat', to: '', discard: [] });
    const attacks = s.cards[p.active.top]!.card.attacks ?? [];
    attacks.forEach((atk, index) => {
      const effect = attackEffectFor(atk);
      if (effect?.needs === 'opponentBench') {
        const bench = inPlay(s, other(player)).filter((r) => r.where !== 'active');
        if (bench.length === 0) out.push({ a: 'attack', index });
        for (const r of bench) out.push({ a: 'attack', index, targets: [r.slot.top] });
      } else {
        out.push({ a: 'attack', index });
      }
    });
  }
  return out;
}

/**
 * Действия игрока с доступностью: недоступное — с причиной по-русски (её даёт сам `apply`).
 * Интерфейс берёт отсюда, что можно нажать и почему нельзя; ничего не считает сам.
 */
export function legalActions(s: GameState, player: PlayerId): LegalAction[] {
  return candidates(s, player).map((action) => {
    const r = apply(s, player, action);
    return r.ok ? { action, ok: true } : { action, ok: false, reason: r.error };
  });
}

/** Только допустимые действия (для бота и тестов). */
export function allowedActions(s: GameState, player: PlayerId): BattleAction[] {
  return candidates(s, player).filter((a) => apply(s, player, a).ok);
}
