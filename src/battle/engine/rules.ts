/** Правила без побочных эффектов: оплата энергией, слабость, сопротивление. */
import type { BattleAttack, BattleCard, EnergyType, InstanceId } from '../contract';
import type { GameState } from './state';

/**
 * Единицы энергии карты. Каждый элемент `provides` — одна единица
 * (Double Turbo — две бесцветные). Карта без `provides` даёт одну бесцветную.
 */
export function unitsOf(card: BattleCard): EnergyType[] {
  return card.provides?.length ? card.provides : ['Colorless'];
}

/** Хватает ли энергии на стоимость: цветные — своим типом, бесцветные — любой. */
export function canPay(cost: EnergyType[], units: EnergyType[]): boolean {
  const have = new Map<EnergyType, number>();
  for (const u of units) have.set(u, (have.get(u) ?? 0) + 1);
  let colorless = 0;
  for (const c of cost) {
    if (c === 'Colorless') {
      colorless++;
      continue;
    }
    const n = have.get(c) ?? 0;
    if (n === 0) return false;
    have.set(c, n - 1);
  }
  let left = 0;
  for (const n of have.values()) left += n;
  return left >= colorless;
}

export function attachedUnits(s: GameState, energy: InstanceId[]): EnergyType[] {
  return energy.flatMap((id) => unitsOf(s.cards[id]!.card));
}

export function canPayAttack(s: GameState, attack: BattleAttack, energy: InstanceId[]): boolean {
  return canPay(attack.cost, attachedUnits(s, energy));
}

/** '×2', 'x2', '+20' → функция урона. */
function parseWeakness(value: string): (n: number) => number {
  const v = value.replace(/\s/g, '').replace('×', 'x');
  const mul = /^x(\d+)$/i.exec(v);
  if (mul) return (n) => n * Number(mul[1]);
  const add = /^\+(\d+)$/.exec(v);
  if (add) return (n) => n + Number(add[1]);
  return (n) => n * 2;
}

function parseResistance(value: string): number {
  const m = /(\d+)/.exec(value);
  return m ? Number(m[1]) : 30;
}

export interface DamageResult {
  amount: number;
  weakness: boolean;
  resistance: boolean;
}

/** Урон по активному: слабость, потом сопротивление (книга, с. 20). */
export function applyWeaknessResistance(base: number, attacker: BattleCard, defender: BattleCard): DamageResult {
  if (base <= 0) return { amount: 0, weakness: false, resistance: false };
  const types = attacker.types ?? [];
  let amount = base;
  const weak = (defender.weakness ?? []).find((w) => types.includes(w.type));
  if (weak) amount = parseWeakness(weak.value)(amount);
  const res = (defender.resistance ?? []).find((r) => types.includes(r.type));
  if (res) amount -= parseResistance(res.value);
  return { amount: Math.max(0, amount), weakness: !!weak, resistance: !!res };
}

export function isGxAttack(attack: BattleAttack): boolean {
  return /[-\s]GX$/i.test(attack.name.trim()) || /gx attack in a game/i.test(attack.text);
}

export function isVstarText(text: string | undefined): boolean {
  return /vstar power/i.test(text ?? '');
}

export function isOncePerTurn(text: string | undefined): boolean {
  return /once during your turn/i.test(text ?? '');
}
