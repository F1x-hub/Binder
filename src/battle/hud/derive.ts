/**
 * Что показать в интерфейсе по модели стола: HP, энергия, доступность атак.
 * Чистые функции, без React.
 *
 * Доступность атак здесь — подсказка для интерфейса прототипа: контракт пока не даёт
 * от движка список допустимых действий (см. отчёт о правках контракта). Когда движок
 * будет отдавать «атака N доступна / почему нет», интерфейс возьмёт это у него.
 */
import type { BattleAttack, BattleCard, EnergyType, InstanceId, PlayerId } from '../contract';
import type { Board } from '../scene/board';

export type CardBook = ReadonlyMap<string, BattleCard>;

export function cardOf(board: Board, book: CardBook, id: InstanceId | null | undefined): BattleCard | undefined {
  if (!id) return undefined;
  const docId = board.cards[id]?.docId;
  return docId ? book.get(docId) : undefined;
}

export interface Hp {
  left: number;
  max: number;
}

/** Остаток и полный HP покемона; null — HP неизвестен (нет данных карты). */
export function hpOf(board: Board, book: CardBook, id: InstanceId | null | undefined): Hp | null {
  const card = cardOf(board, book, id);
  if (!id || !card?.hp) return null;
  const left = board.hpLeft[id] ?? card.hp;
  return { left: Math.max(0, left), max: card.hp };
}

/** Энергия, прицепленная к покемону, по типам (что каждая карта даёт). */
export function energiesOf(board: Board, book: CardBook, id: InstanceId | null | undefined): EnergyType[] {
  if (!id) return [];
  const out: EnergyType[] = [];
  for (const sub of board.attached[id] ?? []) {
    const z = board.cards[sub]?.zone;
    if (z?.kind !== 'attached' || z.as !== 'energy') continue;
    const card = cardOf(board, book, sub);
    out.push(...(card?.provides?.length ? card.provides : ['Colorless' as const]));
  }
  return out;
}

/** Сколько энергии не хватает на стоимость. Бесцветную оплачивает любая. */
export function missingEnergy(cost: readonly EnergyType[], have: readonly EnergyType[]): number {
  const pool = [...have];
  let missing = 0;
  for (const c of cost) {
    if (c === 'Colorless') continue;
    const i = pool.indexOf(c);
    if (i >= 0) pool.splice(i, 1);
    else missing++;
  }
  const colorless = cost.filter((c) => c === 'Colorless').length;
  missing += Math.max(0, colorless - pool.length);
  return missing;
}

export interface AttackOption {
  index: number;
  attack: BattleAttack;
  usable: boolean;
  /** Почему нельзя, по-русски. */
  reason?: string;
  /** Урон строкой, как на карте: «30», «180+», «20×». Пусто — без урона. */
  damageLabel: string;
}

export function attackOptions(card: BattleCard | undefined, energies: readonly EnergyType[], canAttack: boolean, notAllowed?: string): AttackOption[] {
  return (card?.attacks ?? []).map((attack, index) => {
    const missing = missingEnergy(attack.cost, energies);
    let reason: string | undefined;
    if (!canAttack) reason = notAllowed ?? 'сейчас нельзя атаковать';
    else if (missing > 0) reason = `нужна ещё ${missing} ${plural(missing, 'энергия', 'энергии', 'энергий')}`;
    return {
      index,
      attack,
      usable: !reason,
      reason,
      damageLabel: attack.damage > 0 ? `${attack.damage}${attack.damageMod ?? ''}` : '',
    };
  });
}

/** Хватает ли энергии на отступление и есть ли кем заменить. */
export function retreatState(board: Board, book: CardBook, player: PlayerId): { usable: boolean; reason?: string } {
  const p = board.players[player];
  const active = p.active;
  if (!active) return { usable: false, reason: 'нет активного покемона' };
  if (!p.bench.some(Boolean)) return { usable: false, reason: 'на скамье никого нет' };
  const cost = cardOf(board, book, active)?.retreat ?? 0;
  const have = energiesOf(board, book, active).length;
  if (have < cost) return { usable: false, reason: `нужна ещё ${cost - have} ${plural(cost - have, 'энергия', 'энергии', 'энергий')}` };
  return { usable: true };
}

/** Русское множественное число: 1 энергия, 2 энергии, 5 энергий. */
export function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

/** Ключ экранной точки (см. `Anchors` в сцене) для зоны карты. */
export function anchorKeyOf(board: Board, id: InstanceId): string | null {
  const z = board.cards[id]?.zone;
  if (!z) return null;
  switch (z.kind) {
    case 'active':
      return `active:${z.player}`;
    case 'bench':
      return `bench:${z.player}:${z.slot}`;
    case 'prize':
      return `prize:${z.player}:${z.slot}`;
    case 'discard':
    case 'lostZone':
      return `discard:${z.player}`;
    case 'deck':
      return `deck:${z.player}`;
    case 'stadium':
      return 'stadium';
    case 'attached':
      return anchorKeyOf(board, z.to);
    case 'hand':
      return null;
  }
}

/** Карты своей руки, которые уже долетели (новая карта видна, когда кончилась анимация). */
export function visibleHand(start: Board, end: Board, player: PlayerId): InstanceId[] {
  const settled = new Set(end.players[player].hand);
  return start.players[player].hand.filter((id) => settled.has(id));
}
