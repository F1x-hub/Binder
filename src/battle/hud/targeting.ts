/**
 * Ввод боя «как в Hearthstone» без React и сцены: куда можно положить карту руки, куда
 * направить стрелку активного, попадание курсора по зонам стола и автомат «тащу / держу
 * кликом». Что допустимо, берётся только из `legalActions` движка (и одной пробы `apply`
 * для тренеров, которые после розыгрыша спрашивают цель): правил здесь нет.
 *
 * Зоны стола называются ключами экранных точек сцены (`Anchors`): `active:p1`,
 * `bench:p2:3`, `stadium`. Камера во время игры неподвижна, поэтому попадание считается
 * по проекции прямоугольников зон на экран, без raycast. Особый ключ `table` — «куда
 * угодно на стол, мимо руки» (Item и Supporter без цели).
 */
import type { BattleAction, BattleCard, InstanceId, LegalAction, PlayerId, Prompt } from '../contract';
import type { ApplyResult, GameState } from '../engine';

/** Что из состояния движка нужно планировщику (тестам хватает заглушки). */
export type TableState = Pick<GameState, 'phase' | 'players' | 'cards' | 'prompt' | 'afterAttack'>;

/** Один вариант действия на цели; `then` — ответ на запрос, который действие откроет. */
export interface Choice {
  action: BattleAction;
  then?: BattleAction;
  /** Подпись в меню выбора (несколько атак на одну цель). */
  label: string;
  /** Урон для меню атак. */
  damage?: string;
}

export interface DropTarget {
  /** Где подсвечивать: ключ экранной точки или `table`. */
  key: string;
  /** Какие зоны считаются попаданием (у скамейки — весь ряд, карта встанет в первый пустой карман). */
  hit: string[];
  /** Подсказка у курсора: «На скамейку», «Эволюция», «Атака». */
  label: string;
  choices: Choice[];
}

export type DragSource = { kind: 'hand'; card: InstanceId } | { kind: 'active'; player: PlayerId };

export interface DragPlan {
  source: DragSource;
  /** `card` — карта едет за курсором; `arrow` — за пределами руки карта становится стрелкой. */
  mode: 'card' | 'arrow';
  targets: DropTarget[];
  /** Причины отказа по зонам: что сказать, если курсор над этой зоной. */
  refusals: Record<string, string>;
  /** Общая причина, если сыграть карту нельзя никуда (показывается над столом). */
  reason?: string;
}

export interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Экранная точка зоны (как `ScreenAnchor` сцены). */
export interface AnchorLike {
  x: number;
  top: number;
  bottom: number;
  w: number;
}

/* ───────────── Где что лежит ───────────── */

/** Ключ зоны покемона в игре: `active:p1`, `bench:p2:3`; null — не в игре. */
export function slotKeyOf(s: TableState, id: InstanceId): string | null {
  for (const pl of ['p1', 'p2'] as const) {
    const p = s.players[pl];
    if (p.active?.top === id) return `active:${pl}`;
    const i = p.bench.findIndex((b) => b?.top === id);
    if (i >= 0) return `bench:${pl}:${i}`;
  }
  return null;
}

function cardOf(s: TableState, id: InstanceId): BattleCard | undefined {
  return s.cards[id]?.card;
}

function nameOf(s: TableState, id: InstanceId): string {
  return cardOf(s, id)?.name ?? id;
}

function benchKeys(player: PlayerId): string[] {
  return [0, 1, 2, 3, 4].map((i) => `bench:${player}:${i}`);
}

/** Первый пустой карман скамейки: туда движок кладёт покемона. */
export function landingSlot(s: TableState, player: PlayerId): number {
  return s.players[player].bench.findIndex((b) => b === null);
}

/* ───────────── Главное действие карты ───────────── */

type HandKind = 'placeActive' | 'placeBench' | 'playBasic' | 'evolve' | 'attachEnergy' | 'playTrainer';

/** Какое действие для карты «главное»: его причину и показываем, если сыграть нельзя. */
export function mainKind(s: TableState, card: BattleCard | undefined): HandKind {
  if (card?.category === 'Energy') return 'attachEnergy';
  if (card?.category === 'Trainer') return 'playTrainer';
  if (s.phase === 'setup') return 'placeActive';
  return card?.stage && card.stage !== 'Basic' ? 'evolve' : 'playBasic';
}

function forCard(legal: LegalAction[], id: InstanceId): LegalAction[] {
  return legal.filter((e) => 'card' in e.action && e.action.card === id);
}

/** Можно ли сейчас что-то сделать этой картой руки (рамка «играется»). */
export function isPlayable(legal: LegalAction[], id: InstanceId): boolean {
  return forCard(legal, id).some((e) => e.ok);
}

/** Тренер без цели в действии, который после розыгрыша спрашивает цель на столе (Potion, Switch, Boss's Orders). */
export function promptTargetsAfter(s: TableState, r: ApplyResult | null, actor: PlayerId): Prompt | null {
  if (!r || !r.ok) return null;
  const pr = r.prompt;
  if (!pr || pr.player !== actor || pr.kind !== 'chooseTarget' || pr.min !== 1 || pr.max !== 1 || pr.options.length === 0) return null;
  return pr.options.every((o) => slotKeyOf(s, o)) ? pr : null;
}

/* ───────────── Планы ───────────── */

function keyedRefusals(s: TableState, entries: LegalAction[], targetOf: (a: BattleAction) => InstanceId | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of entries) {
    if (e.ok || !e.reason) continue;
    const t = targetOf(e.action);
    const key = t ? slotKeyOf(s, t) : null;
    if (key && !(key in out)) out[key] = e.reason;
  }
  return out;
}

function firstReason(entries: LegalAction[]): string | undefined {
  return entries.find((e) => !e.ok && e.reason)?.reason;
}

/**
 * План для карты руки. `simulate` — проба действия без последствий (`apply` движка):
 * так узнаём, спросит ли тренер цель на столе, и превращаем его в стрелку.
 */
export function planHandCard(
  s: TableState,
  actor: PlayerId,
  legal: LegalAction[],
  card: InstanceId,
  simulate: (a: BattleAction) => ApplyResult | null = () => null,
): DragPlan {
  const c = cardOf(s, card);
  const mine = forCard(legal, card);
  const ok = mine.filter((e) => e.ok);
  const targets: DropTarget[] = [];
  let mode: DragPlan['mode'] = 'card';
  const push = (t: DropTarget) => {
    const same = targets.find((x) => x.key === t.key);
    if (same) same.choices.push(...t.choices);
    else targets.push(t);
  };

  for (const e of ok) {
    const a = e.action;
    switch (a.a) {
      case 'placeActive':
        push({ key: `active:${actor}`, hit: [`active:${actor}`], label: 'Активным', choices: [{ action: a, label: 'Активным' }] });
        break;
      case 'placeBench':
      case 'playBasic': {
        const slot = landingSlot(s, actor);
        if (slot >= 0) push({ key: `bench:${actor}:${slot}`, hit: benchKeys(actor), label: 'На скамейку', choices: [{ action: a, label: 'На скамейку' }] });
        break;
      }
      case 'evolve': {
        const key = slotKeyOf(s, a.target);
        if (key) push({ key, hit: [key], label: `Эволюция: ${nameOf(s, a.target)}`, choices: [{ action: a, label: 'Эволюция' }] });
        break;
      }
      case 'attachEnergy': {
        const key = slotKeyOf(s, a.target);
        if (key) push({ key, hit: [key], label: `Энергия: ${nameOf(s, a.target)}`, choices: [{ action: a, label: 'Прикрепить' }] });
        break;
      }
      case 'playTrainer': {
        const t = a.targets?.[0];
        if (t) {
          const key = slotKeyOf(s, t);
          if (key) push({ key, hit: [key], label: `Инструмент: ${nameOf(s, t)}`, choices: [{ action: a, label: 'Прикрепить' }] });
        } else if (c?.trainerType === 'Stadium') {
          push({ key: 'stadium', hit: ['stadium', 'table'], label: 'Стадион', choices: [{ action: a, label: 'Стадион' }] });
        } else {
          const pr = promptTargetsAfter(s, simulate(a), actor);
          if (pr) {
            mode = 'arrow';
            for (const o of pr.options) {
              const key = slotKeyOf(s, o)!;
              push({
                key,
                hit: [key],
                label: `${c?.name ?? 'Карта'}: ${nameOf(s, o)}`,
                choices: [{ action: a, then: { a: 'choose', promptId: pr.id, picks: [o] }, label: c?.name ?? 'Сыграть' }],
              });
            }
          } else {
            push({ key: 'table', hit: ['table'], label: `Сыграть ${c?.name ?? 'карту'}`, choices: [{ action: a, label: 'Сыграть' }] });
          }
        }
        break;
      }
      default:
        break;
    }
  }

  const kind = mainKind(s, c);
  const main = mine.filter((e) => e.action.a === kind || (kind === 'placeActive' && e.action.a === 'placeBench'));
  const refusals = keyedRefusals(s, main, (a) => (a.a === 'evolve' || a.a === 'attachEnergy' ? a.target : a.a === 'playTrainer' ? a.targets?.[0] : undefined));
  const reason = targets.length === 0 ? (firstReason(main) ?? firstReason(mine) ?? 'Эту карту сейчас не сыграть.') : undefined;
  return { source: { kind: 'hand', card }, mode, targets, refusals, ...(reason ? { reason } : {}) };
}

function attackChoice(s: TableState, actor: PlayerId, e: LegalAction): Choice | null {
  if (e.action.a !== 'attack') return null;
  const atk = cardOf(s, s.players[actor].active?.top ?? '')?.attacks?.[e.action.index];
  const damage = atk && atk.damage > 0 ? `${atk.damage}${atk.damageMod ?? ''}` : undefined;
  return { action: e.action, label: atk?.name ?? 'Атака', ...(damage ? { damage } : {}) };
}

/**
 * План стрелки от своего активного: атака по активному соперника (или по скамейке, если
 * атака бьёт по ней) и отступление на своего покемона скамейки. `only` сужает план до одной
 * атаки или только отступления (кнопки меню атак).
 */
export function planActive(
  s: TableState,
  actor: PlayerId,
  legal: LegalAction[],
  only?: { attack: number } | { retreat: true },
): DragPlan {
  const opp: PlayerId = actor === 'p1' ? 'p2' : 'p1';
  const targets: DropTarget[] = [];
  const refusals: Record<string, string> = {};
  const add = (key: string, label: string, choice: Choice) => {
    const t = targets.find((x) => x.key === key);
    if (t) t.choices.push(choice);
    else targets.push({ key, hit: [key], label, choices: [choice] });
  };
  const wantAttacks = !only || 'attack' in only;
  const wantRetreat = !only || 'retreat' in only;

  if (wantAttacks) {
    const attacks = legal.filter((e) => e.action.a === 'attack' && (!only || !('attack' in only) || e.action.index === only.attack));
    for (const e of attacks.filter((x) => x.ok)) {
      const choice = attackChoice(s, actor, e);
      if (!choice || e.action.a !== 'attack') continue;
      const t = e.action.targets?.[0];
      const key = t ? slotKeyOf(s, t) : `active:${opp}`;
      if (key) add(key, t ? `Атака: ${nameOf(s, t)}` : 'Атака', choice);
    }
    if (!targets.length) {
      const r = firstReason(attacks);
      if (r) refusals[`active:${opp}`] = r;
    }
  }
  if (wantRetreat) {
    const retreats = legal.filter((e) => e.action.a === 'retreat');
    for (const e of retreats.filter((x) => x.ok)) {
      if (e.action.a !== 'retreat' || !e.action.to) continue;
      const key = slotKeyOf(s, e.action.to);
      if (key) add(key, `Отступить: ${nameOf(s, e.action.to)}`, { action: e.action, label: 'Отступить' });
    }
    if (!retreats.some((e) => e.ok)) {
      const r = firstReason(retreats);
      if (r) for (const k of benchKeys(actor)) refusals[k] = r;
    }
  }
  // Подсказка у курсора называет атаку и урон; несколько атак — выбор после броска
  for (const t of targets) {
    if (!t.choices.every((c) => c.action.a === 'attack')) continue;
    const who = t.key === `active:${opp}` ? nameOf(s, s.players[opp].active?.top ?? '') : t.label.replace(/^Атака: /, '');
    const c = t.choices[0]!;
    t.label = t.choices.length === 1 ? `${c.label}${c.damage ? ` · ${c.damage}` : ''} → ${who}` : `Атака → ${who}: выбор из ${t.choices.length}`;
  }
  const reason = targets.length === 0 ? (Object.values(refusals)[0] ?? 'Сейчас этим покемоном ничего не сделать.') : undefined;
  return { source: { kind: 'active', player: actor }, mode: 'arrow', targets, refusals, ...(reason ? { reason } : {}) };
}

/** Цели запроса движка прямо на столе (новый активный, цель эффекта): только если все варианты — покемоны в игре. */
export function promptTargets(s: TableState, prompt: Prompt | null): DropTarget[] {
  if (!prompt || prompt.max !== 1 || prompt.options.length === 0) return [];
  if (!prompt.options.every((o) => slotKeyOf(s, o))) return [];
  return prompt.options.map((o) => {
    const key = slotKeyOf(s, o)!;
    return { key, hit: [key], label: nameOf(s, o), choices: [{ action: { a: 'choose', promptId: prompt.id, picks: [o] }, label: nameOf(s, o) }] };
  });
}

/* ───────────── Попадание ───────────── */

/** Прямоугольник зоны на экране с запасом `pad` (карта в перспективе чуть уже сверху). */
export function anchorRect(a: AnchorLike, pad = 8): Rect {
  return { left: a.x - a.w / 2 - pad, right: a.x + a.w / 2 + pad, top: a.top - pad, bottom: a.bottom + pad };
}

export function inRect(r: Rect, p: Point): boolean {
  return p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom;
}

export type Hit = { target: DropTarget; reason?: undefined } | { target: null; reason?: string };

/**
 * Что под курсором: допустимая цель, причина отказа или ничего. `overHand` — курсор над
 * рукой (отпускание там — отмена, причину не показываем).
 */
export function hitTest(plan: DragPlan, anchors: Record<string, AnchorLike>, p: Point, overHand: boolean): Hit {
  if (overHand) return { target: null };
  const under = Object.keys(anchors).filter((k) => {
    const a = anchors[k];
    return a ? inRect(anchorRect(a), p) : false;
  });
  // Сначала точные зоны (покемон, стадион), потом «весь стол»
  for (const t of plan.targets) if (t.hit.some((h) => under.includes(h))) return { target: t };
  for (const t of plan.targets) if (t.hit.includes('table')) return { target: t };
  for (const k of under) if (plan.refusals[k]) return { target: null, reason: plan.refusals[k] };
  if (plan.targets.length === 0 && plan.reason) return { target: null, reason: plan.reason };
  return { target: null };
}

/* ───────────── «Завершить ход» светится ───────────── */

/**
 * Кроме конца хода делать нечего: ни карты сыграть, ни атаковать, ни способности.
 * Отступление не считается: оно не двигает ход, а с энергией доступно почти всегда.
 */
export function onlyEndTurnLeft(legal: LegalAction[], end: 'endTurn' | 'ready' = 'endTurn'): boolean {
  if (!legal.some((e) => e.ok && e.action.a === end)) return false;
  return !legal.some((e) => e.ok && e.action.a !== end && e.action.a !== 'concede' && e.action.a !== 'retreat');
}

/* ───────────── Автомат ввода ───────────── */

/** Сколько пикселей нужно сдвинуть зажатую карту, чтобы это было перетаскивание, а не клик. */
export const DRAG_THRESHOLD = 6;

export type InputState =
  | { mode: 'idle' }
  /** Зажали, но ещё не сдвинули: может быть клик. `wasHeld` — эта же карта уже была «в руке курсора». */
  | { mode: 'pressed'; plan: DragPlan; start: Point; wasHeld: boolean }
  | { mode: 'drag'; plan: DragPlan; pos: Point }
  /** Клик-клик: карта взята, ждём клика по месту. `pos` — курсор, если он двигался. */
  | { mode: 'hold'; plan: DragPlan; pos: Point | null }
  /** Отпустили на цели с несколькими вариантами (две атаки по одному покемону). */
  | { mode: 'pick'; plan: DragPlan; target: DropTarget; pos: Point };

export type InputEvent =
  | { e: 'down'; plan: DragPlan; at: Point }
  | { e: 'move'; at: Point }
  /** Отпустили или кликнули по столу; `hit` — что под курсором (считает вызывающий). */
  | { e: 'up'; at: Point; hit: Hit }
  /** Нажали подсвеченную цель (кнопкой, Enter или касанием). */
  | { e: 'target'; target: DropTarget; at: Point }
  | { e: 'pick'; choice: Choice }
  /** Клик по карте с клавиатуры: сразу «в руку курсора». */
  | { e: 'hold'; plan: DragPlan }
  | { e: 'cancel' };

export type InputEffect =
  | { kind: 'act'; choice: Choice }
  /** Карта плавно возвращается в руку с этой точки. */
  | { kind: 'return'; from: Point };

export interface Step {
  state: InputState;
  effect?: InputEffect;
}

function sameSource(a: DragSource, b: DragSource): boolean {
  return a.kind === b.kind && (a.kind === 'hand' ? b.kind === 'hand' && a.card === b.card : b.kind === 'active' && a.player === b.player);
}

function resolve(plan: DragPlan, target: DropTarget, at: Point): Step {
  if (target.choices.length === 1) return { state: { mode: 'idle' }, effect: { kind: 'act', choice: target.choices[0]! } };
  return { state: { mode: 'pick', plan, target, pos: at } };
}

const IDLE: InputState = { mode: 'idle' };

export function step(state: InputState, ev: InputEvent): Step {
  if (ev.e === 'cancel') {
    if (state.mode === 'drag') return { state: IDLE, effect: { kind: 'return', from: state.pos } };
    return { state: IDLE };
  }
  switch (state.mode) {
    case 'idle':
      if (ev.e === 'down') return { state: { mode: 'pressed', plan: ev.plan, start: ev.at, wasHeld: false } };
      if (ev.e === 'hold') return { state: { mode: 'hold', plan: ev.plan, pos: null } };
      return { state };
    case 'pressed':
      if (ev.e === 'move') {
        const dx = ev.at.x - state.start.x;
        const dy = ev.at.y - state.start.y;
        if (dx * dx + dy * dy < DRAG_THRESHOLD * DRAG_THRESHOLD) return { state };
        return { state: { mode: 'drag', plan: state.plan, pos: ev.at } };
      }
      if (ev.e === 'up') return state.wasHeld ? { state: IDLE } : { state: { mode: 'hold', plan: state.plan, pos: null } };
      return { state };
    case 'drag':
      if (ev.e === 'move') return { state: { ...state, pos: ev.at } };
      if (ev.e === 'up') return ev.hit.target ? resolve(state.plan, ev.hit.target, ev.at) : { state: IDLE, effect: { kind: 'return', from: ev.at } };
      return { state };
    case 'hold':
      if (ev.e === 'move') return { state: { ...state, pos: ev.at } };
      if (ev.e === 'target') return resolve(state.plan, ev.target, ev.at);
      if (ev.e === 'up') return ev.hit.target ? resolve(state.plan, ev.hit.target, ev.at) : { state: IDLE };
      if (ev.e === 'down') {
        // Та же карта ещё раз — снять; другая — взять её
        return { state: { mode: 'pressed', plan: ev.plan, start: ev.at, wasHeld: sameSource(ev.plan.source, state.plan.source) } };
      }
      if (ev.e === 'hold') return sameSource(ev.plan.source, state.plan.source) ? { state: IDLE } : { state: { mode: 'hold', plan: ev.plan, pos: null } };
      return { state };
    case 'pick':
      if (ev.e === 'pick') return { state: IDLE, effect: { kind: 'act', choice: ev.choice } };
      if (ev.e === 'down' || ev.e === 'hold') return step(IDLE, ev);
      return { state };
  }
}

/** Карта, которую сейчас держат (для руки: прячется из веера, веер смыкается). */
export function heldCard(state: InputState): InstanceId | null {
  if (state.mode === 'idle') return null;
  const src = state.plan.source;
  return src.kind === 'hand' ? src.card : null;
}

/* ───────────── Стрелка ───────────── */

/**
 * Дуга стрелки от `from` к `to`: квадратичная кривая, выгнутая вверх тем сильнее, чем
 * длиннее стрелка. Возвращает путь SVG и угол наконечника в градусах.
 */
export function arrowPath(from: Point, to: Point): { d: string; angle: number; control: Point } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  const bend = Math.min(160, len * 0.28);
  // Нормаль к отрезку, повёрнутая «вверх» по экрану
  let nx = -dy / (len || 1);
  let ny = dx / (len || 1);
  if (ny > 0) {
    nx = -nx;
    ny = -ny;
  }
  const control = { x: (from.x + to.x) / 2 + nx * bend, y: (from.y + to.y) / 2 + ny * bend };
  const angle = (Math.atan2(to.y - control.y, to.x - control.x) * 180) / Math.PI;
  return { d: `M ${from.x} ${from.y} Q ${control.x} ${control.y} ${to.x} ${to.y}`, angle, control };
}

/** Наклон карты за курсором по скорости (px/мс): вбок до ±18°, вперёд-назад до ±14°. */
export function tiltFor(vx: number, vy: number): { z: number; x: number } {
  const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
  return { z: clamp(vx * 14, 18), x: clamp(-vy * 10, 14) };
}
