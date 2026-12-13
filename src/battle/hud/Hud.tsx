/**
 * Интерфейс поверх стола (вариант «поверх стола», `final_hud.png`): обычный DOM над холстом.
 * Рука веером внизу, меню атак рядом со своей активной картой, сверху строка хода с таймером,
 * в углу журнал, настройки и сдача. Цвета — свои переменные `--battle-*`, темы приложения
 * здесь не действуют.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import type { EnergyType, InstanceId, PlayerId } from '../contract';
import type { Board } from '../scene/board';
import type { Anchors, SceneStats } from '../scene/battle-scene';
import { ENERGY_COLOR, ENERGY_NAME_RU } from '../scene/palette';
import type { Speed } from '../scene/timing';
import {
  attackOptions,
  cardOf,
  energiesOf,
  energyDotSize,
  hpFontSize,
  hpOf,
  placeHp,
  placeMenu,
  retreatState,
  visibleHand,
  type AttackOption,
  type CardBook,
  type HpPlace,
} from './derive';
import { IconChevron, IconClose, IconFlag, IconGear, IconLog } from './Icons';
import { PlayControls, type PlayHudProps } from './PlayControls';
import { AbilityBadges, ActiveGrip, DragLayer, useBattleInput, type BattleInput } from './DragLayer';
import styles from './Hud.module.css';

export interface Popup {
  key: number;
  x: number;
  y: number;
  text: string;
  kind: 'damage' | 'heal' | 'weak';
}

export interface Banner {
  key: number;
  title: string;
  sub?: string;
}

export interface HudProps {
  book: CardBook;
  me: PlayerId;
  names: Record<PlayerId, string>;
  opponentInitial: string;
  /** Стол после начала текущего события и после последнего доигравшего. */
  start: Board;
  end: Board;
  anchors: Anchors | null;
  introDone: boolean;
  waiting: null | 'attack' | 'endTurn';
  popups: Popup[];
  banner: Banner | null;
  speed: Speed;
  reducedMotion: boolean;
  stats: SceneStats | null;
  showFps: boolean;
  /** Конец партии: заголовок и пояснение (в демо — только победа или поражение). */
  gameOver: { win: boolean; title?: string; sub?: string } | null;
  zoom: string | null;
  /** Настоящая партия на движке; без него — демо по сценарию. */
  play?: PlayHudProps;
  /** Выбор колод заново (настоящая партия). */
  onChangeDecks?(): void;
  onZoom(docId: string | null): void;
  onSpeed(s: Speed): void;
  onToggleFps(): void;
  onAttack(opt: AttackOption): void;
  onEndTurn(): void;
  onRestart(): void;
  onOutro(win: boolean): void;
  onConcede(): void;
  onExit(): void;
}

export function Hud(p: HudProps) {
  const { start, end, me, book } = p;
  const opp: PlayerId = me === 'p1' ? 'p2' : 'p1';
  const myTurn = start.current === me;
  // Во вступлении и в концовке камера летит: подписи на столе и рука прячутся.
  const shown = p.introDone && !p.gameOver;
  const [logOpen, setLogOpen] = useState(false);
  const handPlayer = p.play?.handPlayer ?? me;
  const rootRef = useRef<HTMLDivElement>(null);
  const input = useBattleInput({ play: shown ? p.play : undefined, anchors: p.anchors, rootRef, reducedMotion: p.reducedMotion });
  const pl = p.play;
  const plActor = pl?.actor ?? null;
  // Ручка активного и значки способностей: ход человека, сцена свободна, запроса нет
  const tableInput =
    shown && !!pl && !!plActor && !!p.anchors && pl.state.phase === 'play' && !pl.busy && !pl.state.afterAttack && pl.state.prompt === null;

  return (
    <div ref={rootRef} className={styles.root} data-intro={shown ? 'done' : 'running'} data-input={input.state.mode}>
      {!p.introDone && <IntroTitle opponent={p.names[opp]} />}

      <TopBar {...p} opp={opp} myTurn={myTurn} logOpen={logOpen} onLog={() => setLogOpen(!logOpen)} />

      {shown && p.anchors && (
        <>
          <TableBadges board={start} settled={end} book={book} anchors={p.anchors} me={me} opp={opp} />
          {!p.play && myTurn && p.waiting !== null && (
            <AttackMenu
              board={start}
              book={book}
              me={me}
              anchor={p.anchors[`active:${me}`]}
              deck={p.anchors[`deck:${me}`]}
              bench={p.anchors[`bench:${me}:4`]}
              ceiling={p.anchors[`active:${opp}`]}
              onAttack={p.onAttack}
              onEndTurn={p.onEndTurn}
            />
          )}
        </>
      )}

      {shown && pl && <DragLayer input={input} play={pl} anchors={p.anchors} reducedMotion={p.reducedMotion} onZoom={(d) => p.onZoom(d)} />}

      {tableInput && pl && plActor && p.anchors && input.state.mode === 'idle' && <AbilityBadges play={pl} anchors={p.anchors} />}
      {tableInput && pl && plActor && p.anchors && pl.state.players[plActor].active && (
        <ActiveGrip
          input={input}
          anchors={p.anchors}
          actor={plActor}
          label={`${pl.state.cards[pl.state.players[plActor].active!.top]?.card.name ?? 'Активный'}: тяните к цели — атака или отступление`}
          onZoom={() => {
            const d = pl.state.cards[pl.state.players[plActor].active!.top]?.card.docId;
            if (d) p.onZoom(d);
          }}
        />
      )}

      {shown && (
        <Hand
          board={start}
          settled={end}
          book={book}
          me={handPlayer}
          label={handPlayer !== me ? `Рука: ${p.names[handPlayer]}` : undefined}
          input={pl ? input : undefined}
          onPick={(_id, docId) => {
            if (docId) p.onZoom(docId);
          }}
        />
      )}

      {shown && pl && <PlayControls {...pl} anchors={p.anchors} inputActive={input.state.mode !== 'idle'} onHold={input.hold} />}

      {p.popups.map((pop) => (
        <div
          key={pop.key}
          className={styles.popup}
          data-kind={pop.kind}
          data-reduced={p.reducedMotion || undefined}
          style={{ left: pop.x, top: pop.y } as CSSProperties}
          aria-hidden="true"
        >
          {pop.text}
        </div>
      ))}

      {p.banner && (
        <div key={p.banner.key} className={styles.banner} data-reduced={p.reducedMotion || undefined}>
          <div className={styles.bannerTitle}>{p.banner.title}</div>
          {p.banner.sub && <div className={styles.bannerSub}>{p.banner.sub}</div>}
        </div>
      )}

      {p.introDone && <LogPanel lines={start.log.map((l) => withNames(l, p.names))} open={logOpen} onToggle={() => setLogOpen(!logOpen)} />}

      {p.gameOver && (
        <div className={styles.gameOver} role="dialog" aria-label="Конец партии">
          <div className={styles.gameOverTitle}>{p.gameOver.title ?? (p.gameOver.win ? 'Победа' : 'Поражение')}</div>
          {p.gameOver.sub && <div className={styles.gameOverSub}>{p.gameOver.sub}</div>}
          <div className={styles.menuRow}>
            <button type="button" className={styles.primary} onClick={p.onRestart}>
              Сыграть ещё
            </button>
            {p.onChangeDecks && (
              <button type="button" className={styles.secondary} onClick={p.onChangeDecks}>
                Другие колоды
              </button>
            )}
          </div>
        </div>
      )}

      {p.showFps && p.stats && (
        <div className={styles.fps} aria-hidden="true">
          {p.stats.fps.toFixed(0)} к/с · {p.stats.frameMs.toFixed(1)} мс · {p.stats.calls} выз. · {p.stats.particles} част.
        </div>
      )}

      {p.zoom && <CardZoom docId={p.zoom} book={book} onClose={() => p.onZoom(null)} />}

      <div className={styles.srOnly} role="status" aria-live="polite">
        {withNames(start.log[start.log.length - 1] ?? '', p.names)}
      </div>
    </div>
  );
}

/* ───────────── Вступление ───────────── */

function IntroTitle({ opponent }: { opponent: string }) {
  return (
    <div className={styles.introTitle} aria-live="polite">
      <span>{opponent}</span>
      <span className={styles.introVs}>против</span>
      <span>тебя</span>
    </div>
  );
}

/* ───────────── Верхняя строка ───────────── */

const TURN_SECONDS = 90;

function TopBar(p: HudProps & { opp: PlayerId; myTurn: boolean; logOpen: boolean; onLog(): void }) {
  const { start } = p;
  const [left, setLeft] = useState(TURN_SECONDS);
  const [menu, setMenu] = useState<null | 'settings' | 'concede'>(null);
  const turnKey = `${start.turn}-${start.current}`;

  // Таймер хода в демо — только картинка: правила времени появятся с сетью.
  useEffect(() => {
    setLeft(TURN_SECONDS);
    if (!start.current || p.gameOver) return;
    const id = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [turnKey, p.gameOver]); // eslint-disable-line react-hooks/exhaustive-deps

  const status = !p.introDone ? 'готовится' : p.myTurn ? 'ждёт хода' : start.current ? 'ходит' : '—';
  const turnTitle = start.current
    ? p.myTurn
      ? `Твой ход · ${start.turn}`
      : p.play
        ? `Ход: ${p.names[start.current]} · ${start.turn}`
        : `Ход соперника · ${start.turn}`
    : start.winner !== undefined
      ? 'Партия окончена'
      : 'Подготовка';
  const frac = left / TURN_SECONDS;
  const R = 17;
  const C = 2 * Math.PI * R;

  return (
    <>
      <div className={styles.opponent}>
        <div className={styles.avatar} aria-hidden="true">
          {p.opponentInitial}
        </div>
        <div>
          <div className={styles.oppName}>{p.names[p.opp]}</div>
          <div className={styles.oppStatus}>
            {status} · в руке {start.players[p.opp].hand.length}
          </div>
        </div>
      </div>

      <div className={styles.turn} data-mine={p.myTurn || undefined}>
        <div className={styles.turnTitle}>{turnTitle}</div>
        {start.current && !p.play && (
          <div className={styles.timer} role="timer" aria-label={`Осталось ${formatTime(left)}`}>
            <svg width="48" height="48" viewBox="0 0 48 48" aria-hidden="true">
              <circle cx="24" cy="24" r={R} className={styles.timerTrack} />
              <circle
                cx="24"
                cy="24"
                r={R}
                className={styles.timerRing}
                strokeDasharray={C}
                strokeDashoffset={C * (1 - frac)}
                transform="rotate(-90 24 24)"
              />
            </svg>
            <span>{formatTime(left)}</span>
          </div>
        )}
      </div>

      <div className={styles.corner}>
        <button type="button" className={styles.iconButton} aria-label="Журнал партии" aria-expanded={p.logOpen} onClick={p.onLog}>
          <IconLog />
        </button>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="Настройки боя"
          aria-expanded={menu === 'settings'}
          onClick={() => setMenu(menu === 'settings' ? null : 'settings')}
        >
          <IconGear />
        </button>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="Сдаться"
          aria-expanded={menu === 'concede'}
          onClick={() => setMenu(menu === 'concede' ? null : 'concede')}
        >
          <IconFlag />
        </button>
        {menu === 'settings' && <SettingsMenu {...p} onClose={() => setMenu(null)} />}
        {menu === 'concede' && (
          <div className={styles.menu} role="dialog" aria-label="Сдаться">
            <p className={styles.menuText}>Сдаться и закончить партию? Соперник получит победу.</p>
            <div className={styles.menuRow}>
              <button type="button" className={styles.secondary} onClick={() => setMenu(null)}>
                Играть дальше
              </button>
              <button
                type="button"
                className={styles.danger}
                onClick={() => {
                  setMenu(null);
                  p.onConcede();
                }}
              >
                Сдаться
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

function SettingsMenu(p: HudProps & { onClose(): void }) {
  const speeds: Array<[Speed, string]> = [
    [1, '×1'],
    [2, '×2'],
    ['result', 'Только итог'],
  ];
  return (
    <div className={styles.menu} role="dialog" aria-label="Настройки боя">
      <div className={styles.menuLabel} id="battle-speed">
        Скорость анимаций
      </div>
      <div className={styles.segmented} role="radiogroup" aria-labelledby="battle-speed">
        {speeds.map(([s, label]) => (
          <button key={String(s)} type="button" role="radio" aria-checked={p.speed === s} onClick={() => p.onSpeed(s)}>
            {label}
          </button>
        ))}
      </div>
      {p.reducedMotion && <p className={styles.menuHint}>В системе включено «уменьшить движение»: только короткие появления, без полёта и тряски.</p>}
      <label className={styles.check}>
        <input type="checkbox" checked={p.showFps} onChange={p.onToggleFps} />
        Показывать кадры в секунду
      </label>
      {p.play ? (
        <div className={styles.menuColumn}>
          <button
            type="button"
            className={styles.secondary}
            onClick={() => {
              p.onClose();
              p.onRestart();
            }}
          >
            Новая партия теми же колодами
          </button>
          {p.onChangeDecks && (
            <button type="button" className={styles.secondary} onClick={p.onChangeDecks}>
              Выбрать колоды заново
            </button>
          )}
          <button type="button" className={styles.secondary} onClick={p.onExit}>
            Выйти из боя
          </button>
        </div>
      ) : (
      <>
      <div className={styles.menuLabel}>Демо</div>
      <div className={styles.menuColumn}>
        <button
          type="button"
          className={styles.secondary}
          onClick={() => {
            p.onClose();
            p.onRestart();
          }}
        >
          Начать заново
        </button>
        <div className={styles.menuRow}>
          <button type="button" className={styles.secondary} onClick={() => p.onOutro(true)}>
            Концовка: победа
          </button>
          <button type="button" className={styles.secondary} onClick={() => p.onOutro(false)}>
            Поражение
          </button>
        </div>
        <button type="button" className={styles.secondary} onClick={p.onExit}>
          Выйти из боя
        </button>
      </div>
      </>
      )}
    </div>
  );
}

function formatTime(s: number): string {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/* ───────────── Подписи на столе: HP, энергия, счётчики ───────────── */

function TableBadges({
  board,
  settled,
  book,
  anchors,
  me,
  opp,
}: {
  board: Board;
  settled: Board;
  book: CardBook;
  anchors: Anchors;
  me: PlayerId;
  opp: PlayerId;
}) {
  const items: ReactElement[] = [];
  for (const player of [me, opp]) {
    const pb = board.players[player];
    const a = anchors[`active:${player}`];
    if (pb.active && a) {
      const hp = hpOf(board, book, pb.active);
      // Что над активной картой: у своей — активная соперника с точками энергии на её
      // нижнем крае, у соперника — средняя карта его скамьи.
      const aboveKey = player === me ? `active:${opp}` : `bench:${opp}:2`;
      const above = anchors[aboveKey];
      const aboveBottom = above ? above.bottom + energyDotSize(above.w) / 2 + 2 : null;
      const place = placeHp(a, aboveBottom, player === me ? 'left' : 'right');
      if (hp) items.push(<HpBar key={`hp-${player}`} hp={hp} place={place} font={hpFontSize(a.w)} ko={board.knockedOut.includes(pb.active)} />);
      items.push(<EnergyDots key={`en-${player}`} energies={energiesOf(settled, book, pb.active)} x={a.x} y={a.bottom} size={energyDotSize(a.w)} />);
    }
    pb.bench.forEach((id, i) => {
      const b = anchors[`bench:${player}:${i}`];
      if (!id || !b) return;
      const en = energiesOf(settled, book, id);
      if (en.length) items.push(<EnergyDots key={`ben-${player}-${i}`} energies={en} x={b.x} y={b.bottom} size={Math.max(10, energyDotSize(b.w) - 4)} />);
      const hp = hpOf(board, book, id);
      if (hp && hp.left < hp.max) items.push(<DamageTag key={`bd-${player}-${i}`} hp={hp} x={b.x + b.w / 2} y={b.top} />);
    });
    const d = anchors[`deck:${player}`];
    if (d && pb.deck > 0) {
      items.push(
        <div key={`deck-${player}`} className={styles.count} style={{ left: d.x + d.w * 0.32, top: d.bottom - 14 }} aria-label={`В колоде ${pb.deck}`}>
          {pb.deck}
        </div>,
      );
    }
    const ds = anchors[`discard:${player}`];
    if (ds && pb.discard.length > 0) {
      items.push(
        <div key={`disc-${player}`} className={styles.count} style={{ left: ds.x + ds.w * 0.32, top: ds.bottom - 14 }} aria-label={`В сбросе ${pb.discard.length}`}>
          {pb.discard.length}
        </div>,
      );
    }
  }
  return <>{items}</>;
}

function HpBar({ hp, place, font, ko }: { hp: { left: number; max: number }; place: HpPlace; font: number; ko: boolean }) {
  const frac = hp.max ? hp.left / hp.max : 0;
  const tone = frac > 0.5 ? 'good' : frac > 0.25 ? 'mid' : 'low';
  return (
    <div
      className={styles.hp}
      style={{ left: place.x, top: place.y, width: place.w, fontSize: font }}
      data-mode={place.mode}
      data-ko={ko || undefined}
    >
      <div className={styles.hpText}>
        {hp.left} / {hp.max}
      </div>
      <div className={styles.hpTrack} role="meter" aria-valuemin={0} aria-valuemax={hp.max} aria-valuenow={hp.left} aria-label="Здоровье">
        <div className={styles.hpFill} data-tone={tone} style={{ width: `${frac * 100}%` }} />
      </div>
    </div>
  );
}

function DamageTag({ hp, x, y }: { hp: { left: number; max: number }; x: number; y: number }) {
  return (
    <div className={styles.damageTag} style={{ left: x, top: y }} aria-label={`Урон ${hp.max - hp.left}`}>
      {hp.max - hp.left}
    </div>
  );
}

function EnergyDots({ energies, x, y, size }: { energies: EnergyType[]; x: number; y: number; size: number }) {
  if (!energies.length) return null;
  return (
    <div className={styles.energies} style={{ left: x, top: y - size / 2 }} aria-label={`Энергия: ${energies.map((e) => ENERGY_NAME_RU[e]).join(', ')}`}>
      {energies.map((e, i) => (
        <span key={i} className={styles.energy} style={{ background: ENERGY_COLOR[e], width: size, height: size }} />
      ))}
    </div>
  );
}

/* ───────────── Меню атак ───────────── */

function AttackMenu({
  board,
  book,
  me,
  anchor,
  deck,
  bench,
  ceiling,
  onAttack,
  onEndTurn,
}: {
  board: Board;
  book: CardBook;
  me: PlayerId;
  anchor: Anchors[string] | undefined;
  deck: Anchors[string] | undefined;
  bench: Anchors[string] | undefined;
  ceiling: Anchors[string] | undefined;
  onAttack(o: AttackOption): void;
  onEndTurn(): void;
}) {
  const active = board.players[me].active;
  const card = cardOf(board, book, active);
  const energies = energiesOf(board, book, active);
  const options = attackOptions(card, energies, true);
  const retreat = retreatState(board, book, me);
  if (!anchor) return null;
  // Рамка колоды шире карты: отступ до неё берём с запасом
  const deckLeft = deck ? deck.x - deck.w * 0.8 : anchor.x + anchor.w / 2 + 400;
  const place = placeMenu(anchor, deckLeft, bench?.top ?? Infinity, options.length, ceiling ? ceiling.bottom + energyDotSize(ceiling.w) / 2 : -Infinity);
  return (
    <div
      className={styles.attackMenu}
      data-compact={place.compact || undefined}
      style={{ left: place.left, top: place.top, width: place.width }}
      role="group"
      aria-label="Действия активного покемона"
    >
      {options.map((o) => {
        const usable = o.usable;
        return (
          <button
            key={o.index}
            type="button"
            className={styles.attack}
            disabled={!usable}
            aria-disabled={!usable}
            onClick={() => usable && onAttack(o)}
            aria-label={`${o.attack.name}${o.damageLabel ? `, урон ${o.damageLabel}` : ''}${o.reason ? `: ${o.reason}` : ''}`}
          >
            <span className={styles.cost} aria-hidden="true">
              {o.attack.cost.map((c, i) => (
                <span key={i} className={styles.energy} style={{ background: ENERGY_COLOR[c] }} />
              ))}
            </span>
            <span className={styles.attackName}>
              <span title={o.attack.name}>{o.attack.name}</span>
              {o.reason && <span className={styles.attackReason}>{o.reason}</span>}
            </span>
            <span className={styles.attackDamage}>{o.damageLabel}</span>
          </button>
        );
      })}
      {!options.length && <p className={styles.menuText}>У карты нет данных об атаках — эффект разыгрывается руками.</p>}
      <div className={styles.attackActions}>
        <button type="button" className={styles.secondary} disabled={!retreat.usable} title={retreat.reason}>
          Отступить
        </button>
        <button type="button" className={styles.primary} onClick={onEndTurn}>
          Завершить ход
        </button>
      </div>
    </div>
  );
}

/* ───────────── Рука ───────────── */

/** Сдвиг соседей наведённой карты: ближние расходятся сильнее. */
function pushOf(j: number, hover: number | null): number {
  if (hover === null || j === hover) return 0;
  const d = j - hover;
  return Math.sign(d) * (24 / Math.abs(d));
}

function Hand({
  board,
  settled,
  book,
  me,
  label,
  input,
  onPick,
}: {
  board: Board;
  settled: Board;
  book: CardBook;
  me: PlayerId;
  label?: string;
  /** Ввод настоящей партии; без него (демо) клик открывает карту крупно. */
  input?: BattleInput;
  onPick(id: InstanceId, docId: string | undefined): void;
}) {
  const ids = visibleHand(board, settled, me);
  const [hover, setHover] = useState<InstanceId | null>(null);
  const s = input?.state;
  const held = input?.held ?? null;
  const pos = s && (s.mode === 'drag' || s.mode === 'hold') ? s.pos : null;
  // Карта, которую тащат, уходит из веера, и он смыкается; возвращаемая занимает место невидимой
  const gone = held && s && (s.mode === 'drag' || s.mode === 'pick' || (s.mode === 'hold' && pos)) ? held : null;
  const lifted = held && s && (s.mode === 'pressed' || (s.mode === 'hold' && !pos)) ? held : null;
  const layout = ids.filter((id) => id !== gone);
  const n = layout.length;
  const busyInput = !!s && s.mode !== 'idle' && s.mode !== 'pressed';
  const hoverIndex = !busyInput && hover ? layout.indexOf(hover) : -1;
  const focusIndex = lifted ? layout.indexOf(lifted) : hoverIndex;
  return (
    <div
      className={styles.hand}
      style={{ '--n': n } as CSSProperties}
      aria-label={`${label ?? 'Рука'}: ${ids.length} карт`}
      role="list"
      data-busy={busyInput || undefined}
    >
      {label && <div className={styles.handLabel}>{label}</div>}
      {ids.map((id, i) => {
        const j = layout.indexOf(id);
        const off = (j < 0 ? i : j) - (n - 1) / 2;
        const docId = board.cards[id]?.docId;
        const card = docId ? book.get(docId) : undefined;
        const playable = input?.playable.has(id) ?? false;
        const push = pushOf(j, focusIndex >= 0 ? focusIndex : null);
        return (
          <button
            key={id}
            type="button"
            role="listitem"
            data-hand-card=""
            className={styles.handCard}
            data-playable={playable || undefined}
            data-lifted={lifted === id || undefined}
            data-gone={gone === id || input?.returning?.card === id || undefined}
            aria-pressed={held ? held === id : undefined}
            aria-description={input ? (playable ? 'Можно сыграть: перетащите на стол или нажмите и выберите место' : undefined) : undefined}
            style={
              {
                '--off': off,
                '--push': `${push}px`,
                '--rot': `${off * 3.5}deg`,
                '--lift': `${off * off}px`,
                zIndex: i,
              } as CSSProperties
            }
            onPointerEnter={() => setHover(id)}
            onPointerLeave={() => setHover((cur) => (cur === id ? null : cur))}
            onPointerDown={(e) => {
              if (input?.enabled) input.onCardDown(id, e);
            }}
            onClick={(e) => {
              if (!input) return onPick(id, docId);
              // Мышь и касание ведёт автомат (pointer events); здесь — клавиатура и «не твой ход»
              if (!input.enabled) return onPick(id, docId);
              if (e.detail === 0) input.onCardKey(id);
            }}
            onContextMenu={(e) => {
              if (!input || input.state.mode !== 'idle') return;
              e.preventDefault();
              onPick(id, docId);
            }}
            aria-label={card ? card.name : 'Скрытая карта'}
          >
            <HandFace id={id} docId={docId} book={book} />
          </button>
        );
      })}
    </div>
  );
}

function HandFace({ docId, book }: { id: InstanceId; docId?: string; book: CardBook }) {
  const card = docId ? book.get(docId) : undefined;
  const [failed, setFailed] = useState(false);
  if (!card) return <span className={styles.cardBack} aria-hidden="true" />;
  if (!card.image || failed)
    return (
      <span className={styles.plate}>
        <span>{card.name}</span>
        {card.hp && <span className={styles.plateHp}>HP {card.hp}</span>}
      </span>
    );
  return <img src={card.image.low} alt="" draggable={false} onError={() => setFailed(true)} />;
}

/* ───────────── Журнал ───────────── */

/** Журнал движка общий для обоих игроков и называет их p1/p2; здесь — имена, как в шапке. */
function withNames(text: string, names: Record<PlayerId, string>): string {
  return text.replace(/p([12])/g, (_, n: string) => names[`p${n}` as PlayerId]);
}

function LogPanel({ lines, open, onToggle }: { lines: string[]; open: boolean; onToggle(): void }) {
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (open) listRef.current?.lastElementChild?.scrollIntoView({ block: 'nearest' });
  }, [open, lines.length]);
  const last = lines[lines.length - 1];
  return (
    <div className={styles.log} data-open={open || undefined}>
      {open && (
        <ol className={styles.logList} ref={listRef} aria-label="Журнал партии">
          {lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ol>
      )}
      <button type="button" className={styles.logToggle} aria-expanded={open} onClick={onToggle} aria-label={open ? 'Свернуть журнал' : 'Открыть журнал'}>
        <IconLog size={18} />
        <span className={styles.logLast}>{open ? 'Журнал' : (last ?? 'Журнал пуст')}</span>
        <IconChevron up={!open} />
      </button>
    </div>
  );
}

/* ───────────── Увеличенная карта ───────────── */

/** Увеличение — отдельный слой поверх стола, камера при этом не двигается. */
function CardZoom({ docId, book, onClose }: { docId: string; book: CardBook; onClose(): void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const card = book.get(docId);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  const facts = useMemo(() => {
    if (!card) return [];
    const out: string[] = [];
    if (card.hp) out.push(`HP ${card.hp}`);
    if (card.stage) out.push(card.stage);
    if (card.trainerType) out.push(card.trainerType);
    if (card.retreat !== undefined) out.push(`отступление ${card.retreat}`);
    if (card.source === 'none') out.push('данных для боя нет — играется руками');
    return out;
  }, [card]);
  return (
    <dialog
      ref={ref}
      className={styles.zoom}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) ref.current?.close();
      }}
      aria-label={card?.name ?? 'Карта'}
    >
      <div className={styles.zoomBody}>
        <div className={styles.zoomImage}>
          {card?.image && !failed ? (
            <img src={card.image.high} alt={card.name} onError={() => setFailed(true)} />
          ) : (
            <span className={styles.plate}>{card?.name ?? docId}</span>
          )}
        </div>
        <div className={styles.zoomInfo}>
          <h2 className={styles.zoomTitle}>{card?.name ?? docId}</h2>
          {card?.printedName && (
            <div className={styles.zoomSub} lang="ja">
              {card.printedName}
            </div>
          )}
          <div className={styles.zoomSub}>{facts.join(' · ')}</div>
          {card?.attacks?.map((a, i) => (
            <div key={i} className={styles.zoomAttack}>
              <span className={styles.cost} aria-label={`Стоимость: ${a.cost.map((c) => ENERGY_NAME_RU[c]).join(', ')}`}>
                {a.cost.map((c, j) => (
                  <span key={j} className={styles.energy} style={{ background: ENERGY_COLOR[c] }} />
                ))}
              </span>
              <span className={styles.attackName}>
                {a.name}
                {a.text && <span className={styles.attackText}>{a.text}</span>}
              </span>
              <span className={styles.attackDamage}>{a.damage > 0 ? `${a.damage}${a.damageMod ?? ''}` : ''}</span>
            </div>
          ))}
          {card?.text && <p className={styles.attackText}>{card.text}</p>}
        </div>
        <button type="button" className={styles.zoomClose} onClick={() => ref.current?.close()} aria-label="Закрыть">
          <IconClose />
        </button>
      </div>
    </dialog>
  );
}
