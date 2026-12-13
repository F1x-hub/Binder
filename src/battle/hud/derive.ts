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
import { hpBonusOf } from '../engine/effects/passive';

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

/**
 * Остаток и полный HP покемона; null — HP неизвестен (нет данных карты).
 * Полный HP — у верхней стадии плюс прибавка инструментов (если стадион их не выключил),
 * как считает движок; остаток — полный минус накопленный урон.
 */
export function hpOf(board: Board, book: CardBook, id: InstanceId | null | undefined): Hp | null {
  const card = cardOf(board, book, id);
  if (!id || !card?.hp) return null;
  const tools = (board.attached[id] ?? [])
    .filter((sub) => {
      const z = board.cards[sub]?.zone;
      return z?.kind === 'attached' && z.as === 'tool';
    })
    .map((sub) => cardOf(board, book, sub))
    .filter((c): c is BattleCard => !!c);
  const max = card.hp + hpBonusOf(card, tools, cardOf(board, book, board.stadium));
  return { left: Math.max(0, max - (board.damage[id] ?? 0)), max };
}

/** Энергия, прицепленная к покемону, по типам (что каждая карта даёт). */
export function energiesOf(board: Board, book: CardBook, id: InstanceId | null | undefined): EnergyType[] {
  if (!id) return [];
  const out: EnergyType[] = [];
  for (const sub of board.attached[id] ?? []) {
    const z = board.cards[sub]?.zone;
    if (z?.kind !== 'attached' || z.as !== 'energy') continue;
    const card = cardOf(board, book, sub);
    // Единица «любой из типов» рисуется первым типом списка
    for (const unit of card?.provides?.length ? card.provides : ['Colorless' as const]) out.push(Array.isArray(unit) ? (unit[0] ?? 'Colorless') : unit);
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

/* ───────────── Раскладка подписей на экране ───────────── */

/** Экранная точка карты (как `ScreenAnchor` сцены). */
export interface Box {
  x: number;
  top: number;
  bottom: number;
  w: number;
}

/** Размер шрифта подписи HP от ширины карты на экране. */
export function hpFontSize(cardW: number): number {
  return Math.round(Math.min(19, Math.max(12, cardW * 0.13)));
}

/** Высота подписи HP: строка числа и полоса под ней. */
export function hpHeight(cardW: number): number {
  return Math.ceil(hpFontSize(cardW) * 1.25) + 9;
}

/** Размер точки энергии активной карты; точки стоят на нижнем крае карты, наполовину на ней. */
export function energyDotSize(cardW: number): number {
  return Math.round(Math.min(20, Math.max(12, cardW * 0.14)));
}

export type HpPlace = { x: number; y: number; w: number; mode: 'above' } | { x: number; y: number; w: number; mode: 'side'; side: 'left' | 'right' };

/**
 * Где поставить подпись HP активной карты. Над картой, если между её верхом и тем, что
 * над ней (`obstacleBottom` — низ карты выше вместе с её точками энергии), хватает места;
 * иначе — сбоку от карты на уровне её верха (своя — слева, там стадион далеко; у соперника —
 * справа). `y` — верх подписи.
 */
export function placeHp(card: Box, obstacleBottom: number | null, side: 'left' | 'right'): HpPlace {
  const h = hpHeight(card.w);
  const w = Math.max(84, Math.round(card.w * 1.05));
  const gap = obstacleBottom === null ? Infinity : card.top - obstacleBottom;
  if (gap >= h + 8) return { mode: 'above', x: card.x, y: card.top - 4 - h, w };
  const sw = Math.max(72, Math.round(card.w * 0.8));
  const x = side === 'left' ? card.x - card.w / 2 - 10 - sw / 2 : card.x + card.w / 2 + 10 + sw / 2;
  return { mode: 'side', side, x, y: card.top, w: sw };
}

export interface MenuPlace {
  left: number;
  top: number;
  width: number;
  /** Сжатый вид: строки ниже, шрифт мельче — когда по высоте тесно. */
  compact: boolean;
}

/**
 * Меню атак — справа от своей активной карты, между ней и колодой: ширина — сколько
 * помещается до колоды (не больше 360). По высоте меню начинается у верха карты; если
 * так оно залезло бы на скамью, оно поднимается (не выше `ceiling` — низа активной
 * соперника) и при нужде сжимается.
 */
export function placeMenu(active: Box, deckLeft: number, benchTop: number, rows: number, ceiling = -Infinity): MenuPlace {
  const left = active.x + active.w / 2 + 14;
  const width = Math.max(200, Math.min(360, deckLeft - 14 - left));
  const full = 16 + rows * 54 + 56;
  const small = 10 + rows * 46 + 50;
  const floor = benchTop - 6;
  const compact = floor - Math.max(ceiling, -Infinity) < full && Math.min(active.top, floor - full) < ceiling + 4;
  const height = compact ? small : full;
  const top = Math.max(ceiling + 4, Math.min(active.top, floor - height));
  return { left, top, width, compact };
}
