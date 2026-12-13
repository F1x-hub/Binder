/**
 * Перетаскивание в бою «как в Hearthstone»: карта руки отрывается от веера и едет за курсором
 * с наклоном по скорости, допустимые места подсвечены, под курсором — сильнее; карта с целью
 * за пределами руки становится стрелкой; от своего активного тянется стрелка атаки или
 * отступления. Клик-клик, клавиатура (Tab, Enter, Esc) и касание работают тем же автоматом
 * (`step` в targeting.ts).
 *
 * Карта под курсором — DOM поверх холста, не меш сцены: рука уже DOM, картинка уже загружена,
 * наклон и тень — дешёвые CSS-преобразования, а сцене не нужно знать про ввод. Попадание по
 * зонам — по экранным прямоугольникам зон (`Anchors`), которые сцена считает проекцией
 * раскладки: камера неподвижна, raycast не нужен.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import type { BattleAction, InstanceId, PlayerId } from '../contract';
import type { Anchors } from '../scene/battle-scene';
import {
  anchorRect,
  arrowPath,
  heldCard,
  hitTest,
  isPlayable,
  planActive,
  planHandCard,
  promptTargets,
  step,
  tiltFor,
  type Choice,
  type DragPlan,
  type DropTarget,
  type Hit,
  type InputEvent,
  type InputState,
  type Point,
  type Rect,
} from './targeting';
import type { PlayHudProps } from './PlayControls';
import styles from './Drag.module.css';
import hud from './Hud.module.css';

const IDLE: InputState = { mode: 'idle' };

interface Origin {
  card: InstanceId;
  /** Прямоугольник карты в веере (координаты корня интерфейса). */
  rect: Rect;
}

export interface Returning {
  key: number;
  card: InstanceId;
  from: Point;
  to: Rect;
}

export interface BattleInput {
  state: InputState;
  enabled: boolean;
  /** Карты руки, которые сейчас можно сыграть (рамка). */
  playable: ReadonlySet<InstanceId>;
  held: InstanceId | null;
  returning: Returning | null;
  /** Курсор над рукой (верх веера). */
  overHand(p: Point): boolean;
  hit: Hit | null;
  tilt: { z: number; x: number };
  /** Где карта со стрелкой вышла из руки. */
  exit: Point | null;
  origin: Origin | null;
  rootPoint(e: { clientX: number; clientY: number }): Point;
  onCardDown(id: InstanceId, e: ReactPointerEvent<HTMLElement>): void;
  onCardKey(id: InstanceId): void;
  onActiveDown(e: ReactPointerEvent<HTMLElement>): void;
  onActiveKey(): void;
  /** Кнопки меню атак: взять стрелку с готовым планом. */
  hold(plan: DragPlan): void;
  dispatch(ev: InputEvent): void;
}

/** Вход интерфейса боя: состояние автомата, слушатели окна, действие по отпусканию. */
export function useBattleInput(o: {
  play: PlayHudProps | undefined;
  anchors: Anchors | null;
  rootRef: RefObject<HTMLDivElement | null>;
  reducedMotion: boolean;
}): BattleInput {
  const { play, anchors, rootRef, reducedMotion } = o;
  const [state, setState] = useState<InputState>(IDLE);
  const stRef = useRef<InputState>(IDLE);
  const [returning, setReturning] = useState<Returning | null>(null);
  const [tilt, setTilt] = useState({ z: 0, x: 0 });
  const [exit, setExit] = useState<Point | null>(null);
  const originRef = useRef<Origin | null>(null);
  const handTopRef = useRef<number>(Infinity);
  const velRef = useRef({ x: 0, y: 0, t: 0, px: 0, py: 0 });
  const tiltTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keyRef = useRef(0);
  const playRef = useRef(play);
  playRef.current = play;
  const anchorsRef = useRef(anchors);
  anchorsRef.current = anchors;
  const reducedRef = useRef(reducedMotion);
  reducedRef.current = reducedMotion;

  const actor = play?.actor ?? null;
  const prompt = play && actor && play.state.prompt?.player === actor ? play.state.prompt : null;
  const enabled = !!play && !!actor && !play.busy && !prompt && play.state.phase !== 'over';
  const handEnabled = enabled && play?.handPlayer === actor;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const playable = useMemo(() => {
    const out = new Set<InstanceId>();
    if (!play || !handEnabled) return out;
    for (const id of play.state.players[play.handPlayer].hand) if (isPlayable(play.legal, id)) out.add(id);
    return out;
  }, [play, handEnabled]);

  const rootPoint = useCallback(
    (e: { clientX: number; clientY: number }): Point => {
      const r = rootRef.current?.getBoundingClientRect();
      return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
    },
    [rootRef],
  );

  const overHand = useCallback((p: Point) => p.y > handTopRef.current, []);

  const computeHandTop = useCallback(() => {
    const root = rootRef.current;
    const card = root?.querySelector<HTMLElement>('[data-hand-card]');
    const h = root?.clientHeight ?? 0;
    // offsetHeight не зависит от поворотов и подъёма карты при наведении
    handTopRef.current = card ? h - card.offsetHeight * 0.79 - 12 : h;
  }, [rootRef]);

  const apply = useCallback(
    (ev: InputEvent) => {
      const before = stRef.current;
      const r = step(before, ev);
      stRef.current = r.state;
      setState(r.state);
      if (r.state.mode === 'idle') {
        setExit(null);
        setTilt({ z: 0, x: 0 });
      }
      const eff = r.effect;
      if (!eff) return;
      if (eff.kind === 'act') {
        const p = playRef.current;
        const by = p?.actor;
        if (!p || !by) return;
        p.act(by, eff.choice.action);
        if (eff.choice.then) p.act(by, eff.choice.then);
        return;
      }
      // Возврат карты в веер; стрелка активного просто гаснет
      const src = before.mode === 'idle' ? null : before.plan.source;
      const origin = originRef.current;
      if (src?.kind === 'hand' && origin && origin.card === src.card && !reducedRef.current) {
        const key = ++keyRef.current;
        setReturning({ key, card: src.card, from: eff.from, to: origin.rect });
        setTimeout(() => setReturning((cur) => (cur?.key === key ? null : cur)), 260);
      }
    },
    [],
  );

  const currentHit = useCallback((s: InputState, p: Point): Hit => {
    const a = anchorsRef.current;
    if (s.mode === 'idle' || !a) return { target: null };
    return hitTest(s.plan, a, p, s.plan.source.kind === 'hand' && p.y > handTopRef.current);
  }, []);

  // Слушатели окна живут всё время: автомат сам решает, что значит событие
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const s = stRef.current;
      if (s.mode === 'idle' || s.mode === 'pick') return;
      const p = rootPoint(e);
      // Скорость для наклона карты: сглаженная, в пикселях за миллисекунду
      const v = velRef.current;
      const now = performance.now();
      const dt = Math.max(1, now - v.t);
      if (v.t) {
        v.x = v.x * 0.6 + ((p.x - v.px) / dt) * 0.4;
        v.y = v.y * 0.6 + ((p.y - v.py) / dt) * 0.4;
      }
      v.t = now;
      v.px = p.x;
      v.py = p.y;
      if (!reducedRef.current) {
        setTilt(tiltFor(v.x, v.y));
        if (tiltTimer.current) clearTimeout(tiltTimer.current);
        tiltTimer.current = setTimeout(() => {
          velRef.current.x = 0;
          velRef.current.y = 0;
          setTilt({ z: 0, x: 0 });
        }, 90);
      }
      // Карта со стрелкой: запомнить, где она вышла из руки
      if (s.plan.mode === 'arrow' && s.plan.source.kind === 'hand') {
        const out = p.y <= handTopRef.current;
        setExit((cur) => (out ? (cur ?? p) : null));
      }
      apply({ e: 'move', at: p });
    };
    const onUp = (e: PointerEvent) => {
      const s = stRef.current;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (s.mode === 'pressed' || s.mode === 'drag') {
        const p = rootPoint(e);
        apply({ e: 'up', at: p, hit: s.mode === 'drag' ? currentHit(s, p) : { target: null } });
        return;
      }
      if (s.mode === 'hold') {
        // Клик по столу (слой-ловушка) — положить или отменить; кнопки интерфейса работают сами
        const t = e.target instanceof Element ? e.target : null;
        if (!t?.closest('[data-capture]')) return;
        const p = rootPoint(e);
        apply({ e: 'up', at: p, hit: currentHit(s, p) });
      }
    };
    const onDown = (e: PointerEvent) => {
      if (stRef.current.mode !== 'idle' && e.button === 2) apply({ e: 'cancel' });
    };
    const onCancel = () => {
      if (stRef.current.mode === 'pressed' || stRef.current.mode === 'drag') apply({ e: 'cancel' });
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && stRef.current.mode !== 'idle') {
        e.preventDefault();
        apply({ e: 'cancel' });
      }
    };
    const onContext = (e: MouseEvent) => {
      if (stRef.current.mode !== 'idle') e.preventDefault();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey);
    window.addEventListener('contextmenu', onContext, true);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('contextmenu', onContext, true);
      if (tiltTimer.current) clearTimeout(tiltTimer.current);
    };
  }, [apply, currentHit, rootPoint]);

  // Ход сменился, сцена занята или пришёл запрос — взятая карта возвращается
  useEffect(() => {
    if (!enabled && stRef.current.mode !== 'idle') apply({ e: 'cancel' });
  }, [enabled, apply]);

  const planFor = useCallback((id: InstanceId): DragPlan | null => {
    const p = playRef.current;
    if (!p?.actor) return null;
    const by = p.actor;
    return planHandCard(p.state, by, p.legal, id, (a: BattleAction) => p.simulate?.(by, a) ?? null);
  }, []);

  const onCardDown = useCallback(
    (id: InstanceId, e: ReactPointerEvent<HTMLElement>) => {
      if (!enabledRef.current || playRef.current?.handPlayer !== playRef.current?.actor) return;
      if (e.button !== 0) return;
      const plan = planFor(id);
      if (!plan) return;
      const root = rootRef.current?.getBoundingClientRect();
      const r = e.currentTarget.getBoundingClientRect();
      const ox = root?.left ?? 0;
      const oy = root?.top ?? 0;
      originRef.current = { card: id, rect: { left: r.left - ox, right: r.right - ox, top: r.top - oy, bottom: r.bottom - oy } };
      computeHandTop();
      velRef.current = { x: 0, y: 0, t: 0, px: 0, py: 0 };
      apply({ e: 'down', plan, at: rootPoint(e) });
    },
    [apply, computeHandTop, planFor, rootPoint, rootRef],
  );

  const onCardKey = useCallback(
    (id: InstanceId) => {
      if (!enabledRef.current) return;
      const plan = planFor(id);
      if (plan) apply({ e: 'hold', plan });
    },
    [apply, planFor],
  );

  const activePlan = useCallback((): DragPlan | null => {
    const p = playRef.current;
    if (!p?.actor) return null;
    return planActive(p.state, p.actor, p.legal);
  }, []);

  const onActiveDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (!enabledRef.current || e.button !== 0) return;
      const plan = activePlan();
      if (!plan) return;
      computeHandTop();
      apply({ e: 'down', plan, at: rootPoint(e) });
    },
    [activePlan, apply, computeHandTop, rootPoint],
  );

  const onActiveKey = useCallback(() => {
    const plan = activePlan();
    if (plan && enabledRef.current) apply({ e: 'hold', plan });
  }, [activePlan, apply]);

  const hold = useCallback(
    (plan: DragPlan) => {
      computeHandTop();
      apply({ e: 'hold', plan });
    },
    [apply, computeHandTop],
  );

  const pos = state.mode === 'drag' || state.mode === 'hold' ? state.pos : null;
  const hit = pos ? currentHit(state, pos) : null;

  return {
    state,
    enabled: handEnabled,
    playable,
    held: heldCard(state),
    returning,
    overHand,
    hit,
    tilt,
    exit,
    origin: originRef.current,
    rootPoint,
    onCardDown,
    onCardKey,
    onActiveDown,
    onActiveKey,
    hold,
    dispatch: apply,
  };
}

/* ───────────── Слой поверх стола ───────────── */

function rectOf(key: string, anchors: Anchors, actor: PlayerId): Rect | null {
  if (key === 'table') {
    // «Куда угодно на стол»: середина между активными, по ширине скамьи
    const opp: PlayerId = actor === 'p1' ? 'p2' : 'p1';
    const top = anchors[`active:${actor === 'p1' ? opp : actor}`];
    const bottom = anchors[`active:${actor === 'p1' ? actor : opp}`];
    const l = anchors[`bench:${opp}:0`];
    const r = anchors[`bench:${opp}:4`];
    if (!top || !bottom || !l || !r) return null;
    return { left: l.x - l.w / 2, right: r.x + r.w / 2, top: top.top, bottom: bottom.bottom };
  }
  const a = anchors[key];
  return a ? anchorRect(a, 4) : null;
}

function boxStyle(r: Rect): CSSProperties {
  return { left: r.left, top: r.top, width: r.right - r.left, height: r.bottom - r.top };
}

function HandFaceImg({ id, play }: { id: InstanceId; play: PlayHudProps }) {
  const card = play.state.cards[id]?.card;
  const [failed, setFailed] = useState(false);
  if (!card?.image || failed) return <span className={hud.plate}>{card?.name ?? '?'}</span>;
  return <img src={card.image.low} alt="" draggable={false} onError={() => setFailed(true)} />;
}

/** Карта возвращается в веер: Web Animations от точки отпускания до места в руке. */
function ReturningCard({ r, play }: { r: Returning; play: PlayHudProps }) {
  const ref = useRef<HTMLDivElement>(null);
  const w = r.to.right - r.to.left;
  const h = r.to.bottom - r.to.top;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const from = `translate(${r.from.x - w / 2}px, ${r.from.y - h / 2}px) scale(0.72)`;
    const to = `translate(${r.to.left}px, ${r.to.top}px) scale(1)`;
    el.animate([{ transform: from }, { transform: to }], { duration: 240, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)', fill: 'forwards' });
  }, [r, w, h]);
  return (
    <div ref={ref} className={styles.ghost} style={{ width: w, height: h, transform: `translate(${r.from.x - w / 2}px, ${r.from.y - h / 2}px) scale(0.72)` }} aria-hidden="true">
      <HandFaceImg id={r.card} play={play} />
    </div>
  );
}

export function DragLayer({
  input,
  play,
  anchors,
  reducedMotion,
  onZoom,
}: {
  input: BattleInput;
  play: PlayHudProps;
  anchors: Anchors | null;
  reducedMotion: boolean;
  onZoom(docId: string): void;
}) {
  const s = input.state;
  const actor = play.actor;
  const firstTarget = useRef<HTMLButtonElement>(null);
  const holdKey = s.mode === 'hold' ? JSON.stringify(s.plan.source) : null;
  const keyboardHold = s.mode === 'hold' && s.pos === null;

  // Клик с клавиатуры: фокус на первое допустимое место
  useEffect(() => {
    if (keyboardHold) firstTarget.current?.focus({ preventScroll: true });
  }, [holdKey, keyboardHold]);

  if (!anchors || !actor) return <>{input.returning && <ReturningCard r={input.returning} play={play} />}</>;

  const active = s.mode !== 'idle';
  const plan = active ? s.plan : null;
  const pos = s.mode === 'drag' || s.mode === 'hold' ? s.pos : s.mode === 'pick' ? s.pos : null;
  const hit = input.hit;
  const hand = plan?.source.kind === 'hand' ? plan.source.card : null;
  const handCard = hand ? play.state.cards[hand]?.card : undefined;

  // Цели запроса движка прямо на столе (новый активный, цель эффекта)
  const prompt = play.state.prompt?.player === actor ? play.state.prompt : null;
  const pTargets = !active && !play.busy ? promptTargets(play.state, prompt) : [];

  // Стрелка: от активного или от места, где карта с целью вышла из руки
  let arrowFrom: Point | null = null;
  if (plan && pos && s.mode !== 'pick' && plan.mode === 'arrow') {
    if (plan.source.kind === 'active') {
      const a = anchors[`active:${plan.source.player}`];
      if (a) arrowFrom = { x: a.x, y: (a.top + a.bottom) / 2 };
    } else if (input.exit && !input.overHand(pos)) {
      arrowFrom = { x: input.exit.x, y: input.exit.y - 40 };
    }
  }
  const showGhost = !!hand && !!pos && s.mode !== 'pick' && (plan?.mode === 'card' || !arrowFrom);
  const parked = !!hand && !!arrowFrom && input.exit;
  const w = input.origin ? input.origin.rect.right - input.origin.rect.left : 150;
  const h = input.origin ? input.origin.rect.bottom - input.origin.rect.top : 210;
  const overTarget = !!hit?.target;

  const targetButtons = (targets: DropTarget[], onPick: (t: DropTarget) => void, strongKey: string | null, kind: 'move' | 'prompt') =>
    targets.map((t, i) => {
      const r = rectOf(t.key, anchors, actor);
      if (!r) return null;
      return (
        <button
          key={t.key}
          ref={i === 0 ? firstTarget : undefined}
          type="button"
          className={t.key === 'table' ? styles.tableTarget : styles.target}
          data-strong={strongKey === t.key || undefined}
          data-kind={kind}
          data-reduced={reducedMotion || undefined}
          style={boxStyle(r)}
          aria-label={t.label}
          onClick={() => onPick(t)}
        />
      );
    });

  return (
    <>
      {/* Ловушка кликов по столу в режиме «карта в руке курсора»: положить или отменить */}
      {s.mode === 'hold' && <div className={styles.capture} data-capture="" aria-hidden="true" />}

      {plan && s.mode !== 'pick' &&
        targetButtons(
          plan.targets,
          (t) => input.dispatch({ e: 'target', target: t, at: pos ?? { x: 0, y: 0 } }),
          hit?.target?.key ?? null,
          'move',
        )}

      {pTargets.length > 0 &&
        targetButtons(
          pTargets,
          (t) => {
            const c = t.choices[0];
            if (c) play.act(actor, c.action);
          },
          null,
          'prompt',
        )}

      {(arrowFrom || parked) && pos && (
        <svg className={styles.arrowLayer} aria-hidden="true">
          {arrowFrom && <Arrow from={arrowFrom} to={pos} on={overTarget} />}
        </svg>
      )}

      {parked && input.exit && (
        <div
          className={styles.ghost}
          data-parked=""
          style={{ width: w * 0.62, height: h * 0.62, transform: `translate(${input.exit.x - w * 0.31}px, ${input.exit.y - h * 0.62 - 20}px)` }}
          aria-hidden="true"
        >
          {hand && <HandFaceImg id={hand} play={play} />}
        </div>
      )}

      {showGhost && pos && hand && (
        <div
          className={styles.ghost}
          data-over={overTarget || undefined}
          data-reduced={reducedMotion || undefined}
          style={
            {
              width: w,
              height: h,
              '--tz': `${input.tilt.z}deg`,
              '--tx': `${input.tilt.x}deg`,
              // Над столом карта мельче, над допустимым местом — ещё мельче: видно, куда ляжет
              transform: `translate(${pos.x - w / 2}px, ${pos.y - h / 2}px) perspective(800px) rotateX(var(--tx)) rotateZ(var(--tz)) scale(${overTarget ? 0.56 : input.overHand(pos) ? 1 : 0.72})`,
            } as CSSProperties
          }
          aria-hidden="true"
        >
          <HandFaceImg id={hand} play={play} />
        </div>
      )}

      {pos && s.mode !== 'pick' && (hit?.target || hit?.reason) && (
        <div className={styles.cursorHint} data-kind={hit?.target ? 'ok' : 'no'} style={{ left: pos.x, top: pos.y }} role="status">
          {hit?.target ? hit.target.label : hit?.reason}
        </div>
      )}

      {s.mode === 'hold' && (
        <div className={styles.holdBar} role="group" aria-label="Карта в руке курсора">
          <div className={styles.holdText}>
            <strong>{handCard?.name ?? (plan?.source.kind === 'active' ? 'Активный покемон' : '')}</strong>
            <span>
              {plan && plan.targets.length > 0
                ? plan.source.kind === 'active'
                  ? 'Выберите цель стрелки.'
                  : 'Выберите место на столе.'
                : plan?.reason}
            </span>
          </div>
          {handCard?.docId && (
            <button type="button" className={hud.secondary} onClick={() => onZoom(handCard.docId)}>
              Крупно
            </button>
          )}
          <button type="button" className={hud.secondary} onClick={() => input.dispatch({ e: 'cancel' })}>
            Отмена
          </button>
        </div>
      )}

      {s.mode === 'pick' && <PickMenu target={s.target} at={s.pos} onPick={(c) => input.dispatch({ e: 'pick', choice: c })} onCancel={() => input.dispatch({ e: 'cancel' })} />}

      {input.returning && <ReturningCard r={input.returning} play={play} />}
    </>
  );
}

function Arrow({ from, to, on }: { from: Point; to: Point; on: boolean }) {
  const { d, angle } = arrowPath(from, to);
  return (
    <g className={styles.arrow} data-on={on || undefined}>
      <path d={d} className={styles.arrowShadow} />
      <path d={d} className={styles.arrowLine} />
      <g transform={`translate(${to.x} ${to.y}) rotate(${angle})`}>
        <circle r="17" className={styles.reticle} />
        <path d="M -8 0 H 8 M 0 -8 V 8" className={styles.reticleCross} />
      </g>
    </g>
  );
}

function PickMenu({ target, at, onPick, onCancel }: { target: DropTarget; at: Point; onPick(c: Choice): void; onCancel(): void }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus({ preventScroll: true }), []);
  return (
    <div className={styles.pick} style={{ left: `min(${at.x + 16}px, calc(100% - 300px))`, top: Math.max(70, at.y - 40) }} role="menu" aria-label="Какой атакой">
      <div className={hud.menuLabel}>{target.label}</div>
      {target.choices.map((c, i) => (
        <button key={i} ref={i === 0 ? first : undefined} type="button" role="menuitem" className={hud.attack} onClick={() => onPick(c)}>
          <span />
          <span className={hud.attackName}>{c.label}</span>
          <span className={hud.attackDamage}>{c.damage ?? ''}</span>
        </button>
      ))}
      <button type="button" className={hud.secondary} onClick={onCancel}>
        Отмена
      </button>
    </div>
  );
}

/** Ручка поверх своего активного: тянуть стрелку атаки или отступления. */
export function ActiveGrip({ input, anchors, actor, label, onZoom }: { input: BattleInput; anchors: Anchors; actor: PlayerId; label: string; onZoom(): void }) {
  const a = anchors[`active:${actor}`];
  if (!a) return null;
  const r = anchorRect(a, 0);
  const s = input.state;
  const on = s.mode !== 'idle' && s.plan.source.kind === 'active';
  return (
    <button
      type="button"
      className={styles.grip}
      data-on={on || undefined}
      style={boxStyle(r)}
      aria-label={label}
      onPointerDown={input.onActiveDown}
      onClick={(e) => {
        // Клик мышью уже обработан автоматом (клик-клик); здесь — только клавиатура
        if (e.detail === 0) input.onActiveKey();
      }}
      onContextMenu={(e) => {
        if (s.mode !== 'idle') return;
        e.preventDefault();
        onZoom();
      }}
    />
  );
}

/** Значок способности над своим покемоном: клик — использовать. */
export function AbilityBadges({ play, anchors }: { play: PlayHudProps; anchors: Anchors }) {
  const actor = play.actor;
  if (!actor) return null;
  const groups = new Map<string, { source: InstanceId; index: number; action: BattleAction }>();
  for (const e of play.legal) {
    if (!e.ok || e.action.a !== 'useAbility') continue;
    const k = `${e.action.source}:${e.action.index}`;
    if (!groups.has(k)) groups.set(k, { source: e.action.source, index: e.action.index, action: e.action });
  }
  const perSource = new Map<InstanceId, number>();
  return (
    <>
      {[...groups.values()].map((g) => {
        let key: string | null = null;
        const p = play.state.players[actor];
        if (p.active?.top === g.source) key = `active:${actor}`;
        const i = p.bench.findIndex((b) => b?.top === g.source);
        if (i >= 0) key = `bench:${actor}:${i}`;
        const a = key ? anchors[key] : undefined;
        if (!a) return null;
        const n = perSource.get(g.source) ?? 0;
        perSource.set(g.source, n + 1);
        const card = play.state.cards[g.source]?.card;
        const ability = card?.abilities?.[g.index];
        return (
          <button
            key={`${g.source}:${g.index}`}
            type="button"
            className={styles.ability}
            style={{ left: a.x, top: a.top + n * 34 }}
            title={ability?.text}
            aria-label={`Способность ${ability?.name ?? ''}: ${card?.name ?? ''}`}
            onClick={() => play.act(actor, g.action)}
          >
            {ability?.name ?? 'Способность'}
          </button>
        );
      })}
    </>
  );
}
