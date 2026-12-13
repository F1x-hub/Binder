/**
 * Настоящая партия на движке: холст сцены, интерфейс поверх и партия `GameSession`.
 * Движок считает сразу, сцена проигрывает события очередью; нажатия ждут, пока очередь
 * пуста. Бот ходит с паузой после того, как доиграла анимация его прошлого действия.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useUpdateBlocker } from '@/lib/useUpdateBlocker';
import type { BattleAction, BattleCard, BattleEvent, PlayerId } from '../contract';
import { apply, registerStandardScripts } from '../engine';
import { Hud, type Banner, type Popup } from '../hud/Hud';
import { anchorKeyOf } from '../hud/derive';
import type { Notice } from '../hud/PlayControls';
import { BattleScene, type Anchors, type SceneStats } from '../scene/battle-scene';
import { emptyBoard, type Board } from '../scene/board';
import { eventDuration, type PlaybackMode, type Speed } from '../scene/timing';
import { TEST_DECKS, type TestDeckId } from '../test-decks/decks';
import { deckCards } from '../test-decks/load';
import { GameSession, type Opponent } from './session';
import styles from '../demo/DemoBattle.module.css';

const SPEED_KEY = 'binder:battle-speed';
/** Пауза бота перед действием, мс (при ×2 — вдвое меньше). */
const BOT_PAUSE = 700;

type GameOverEvent = Extract<BattleEvent, { t: 'gameOver' }>;

/** Почему кончилась партия, словами игрока: против бота «ты», за обоих — имена. */
function reasonText(ev: GameOverEvent, opponent: Opponent, names: Record<PlayerId, string>): string {
  if (ev.winner === null) return 'Оба выиграли одновременно: по правилам нужна новая партия (тай-брейк).';
  const loser: PlayerId = ev.winner === 'p1' ? 'p2' : 'p1';
  const you = opponent === 'bot';
  const who = (pl: PlayerId) => (you && pl === 'p1' ? 'ты' : you ? 'бот' : names[pl]);
  switch (ev.reason) {
    case 'prizes':
      return `${who(ev.winner)} — все призы взяты.`.replace(/^./, (c) => c.toUpperCase());
    case 'noPokemon':
      return you && loser === 'p1' ? 'У тебя не осталось покемонов в игре.' : `Не осталось покемонов в игре: ${who(loser)}.`;
    case 'deckOut':
      return you && loser === 'p1' ? 'В начале хода тебе нечего взять из колоды.' : `В начале хода нечего взять из колоды: ${who(loser)}.`;
    case 'concede':
      return you && loser === 'p1' ? 'Партия сдана.' : `Партию сдал игрок: ${who(loser)}.`;
    default:
      return '';
  }
}

function readSpeed(): Speed {
  try {
    const v = localStorage.getItem(SPEED_KEY);
    return v === '2' ? 2 : v === 'result' ? 'result' : 1;
  } catch {
    return 1;
  }
}

function useReducedMotion(): boolean {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduced, setReduced] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setReduced(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return reduced;
}

export interface PlayBattleProps {
  book: ReadonlyMap<string, BattleCard>;
  decks: Record<PlayerId, TestDeckId>;
  opponent: Opponent;
  onChangeDecks(): void;
  onExit(): void;
}

export function PlayBattle({ book, decks, opponent, onChangeDecks, onExit }: PlayBattleProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<BattleScene | null>(null);
  const sessionRef = useRef<GameSession | null>(null);
  const reducedMotion = useReducedMotion();
  const [speed, setSpeed] = useState<Speed>(readSpeed);
  const mode: PlaybackMode = useMemo(() => ({ speed, reducedMotion }), [speed, reducedMotion]);
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const names = useMemo<Record<PlayerId, string>>(
    () =>
      opponent === 'bot'
        ? { p1: 'Ты', p2: `Бот · ${TEST_DECKS[decks.p2].name}` }
        : { p1: `Игрок 1 · ${TEST_DECKS[decks.p1].name}`, p2: `Игрок 2 · ${TEST_DECKS[decks.p2].name}` },
    [decks, opponent],
  );
  const namesRef = useRef(names);
  namesRef.current = names;

  const [start, setStart] = useState<Board>(emptyBoard);
  const [end, setEnd] = useState<Board>(emptyBoard);
  const [anchors, setAnchors] = useState<Anchors | null>(null);
  const anchorsRef = useRef<Anchors | null>(null);
  const [introDone, setIntroDone] = useState(false);
  const [popups, setPopups] = useState<Popup[]>([]);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);
  const [showFps, setShowFps] = useState(() => new URLSearchParams(location.search).has('fps'));
  const [stats, setStats] = useState<SceneStats | null>(null);
  const [busy, setBusy] = useState(true);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [gameOver, setGameOver] = useState<{ win: boolean; title: string; sub: string } | null>(null);
  // Партия живёт в памяти вкладки: пока она идёт, Binder не перезагружается на новую версию
  useUpdateBlocker('battle', gameOver === null);
  /** Номер хода состояния: React перерисовывает интерфейс после каждого действия. */
  const [, setVersion] = useState(0);
  const keyRef = useRef(0);
  const botTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const addPopup = useCallback((ev: Extract<BattleEvent, { t: 'damage' | 'heal' }>, board: Board) => {
    const key = anchorKeyOf(board, ev.target);
    const a = key ? anchorsRef.current?.[key] : undefined;
    if (!a) return;
    const y = (a.top + a.bottom) / 2;
    const items: Popup[] = [
      { key: ++keyRef.current, x: a.x + a.w * 0.9, y, text: ev.t === 'damage' ? `−${ev.amount}` : `+${ev.amount}`, kind: ev.t === 'damage' ? 'damage' : 'heal' },
    ];
    if (ev.t === 'damage' && ev.weakness) items.push({ key: ++keyRef.current, x: a.x + a.w * 0.9, y: y + 46, text: 'слабость', kind: 'weak' });
    if (ev.t === 'damage' && ev.resistance) items.push({ key: ++keyRef.current, x: a.x + a.w * 0.9, y: y + 46, text: 'сопротивление', kind: 'weak' });
    setPopups((p) => [...p, ...items]);
    const keys = new Set(items.map((i) => i.key));
    setTimeout(() => setPopups((p) => p.filter((x) => !keys.has(x.key))), 1300);
  }, []);

  const showBanner = useCallback((title: string, sub?: string) => {
    const key = ++keyRef.current;
    setBanner({ key, title, sub });
    setTimeout(() => setBanner((b) => (b?.key === key ? null : b)), 1100);
  }, []);

  /** Ход бота, если он сейчас должен действовать и сцена доиграла. */
  const scheduleBotRef = useRef<() => void>(() => {});

  /**
   * Отдать события сцене. При «только итог» сцена доигрывает их сразу, внутри push:
   * поэтому «занята» читается после, а не ставится заранее.
   */
  const pushEvents = useCallback((events: BattleEvent[]) => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.push(events);
    const b = scene.busy;
    setBusy(b);
    if (!b) queueMicrotask(() => scheduleBotRef.current());
  }, []);

  const scheduleBot = useCallback(() => {
    const session = sessionRef.current;
    const scene = sceneRef.current;
    if (!session || !scene || botTimer.current || scene.busy) return;
    if (!session.botMove()) return;
    const pause = modeRef.current.speed === 'result' ? 0 : modeRef.current.speed === 2 ? BOT_PAUSE / 2 : BOT_PAUSE;
    botTimer.current = setTimeout(() => {
      botTimer.current = null;
      const s = sessionRef.current;
      const action = s?.botMove();
      if (!s || !action) return;
      const r = s.act('p2', action);
      if (!r.ok) {
        // Бот выбирает только из допустимых действий: отказ — ошибка движка или бота
        setError(`Бот: ${r.error}`);
        return;
      }
      setVersion((v) => v + 1);
      pushEvents(r.shown);
    }, pause);
  }, [pushEvents]);
  scheduleBotRef.current = scheduleBot;

  const startGame = useCallback(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (botTimer.current) clearTimeout(botTimer.current);
    botTimer.current = null;
    const session = new GameSession({ decks: { p1: deckCards(decks.p1, book), p2: deckCards(decks.p2, book) }, opponent });
    sessionRef.current = session;
    setGameOver(null);
    setNotices([]);
    setError(null);
    setIntroDone(false);
    setStart(emptyBoard());
    setEnd(emptyBoard());
    setPopups([]);
    setVersion((v) => v + 1);
    scene.reset();
    scene.toGameCamera();
    const intro = session.intro;
    const m: PlaybackMode = { ...modeRef.current, speed: 1 };
    scene.startIntro(intro.reduce((sum, ev) => sum + eventDuration(ev, m), 0) + 300);
    pushEvents(intro);
  }, [book, decks, opponent, pushEvents]);

  // Сцена живёт, пока смонтирована страница
  useEffect(() => {
    registerStandardScripts();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const scene = new BattleScene(canvas, {
      seat: { me: 'p1' },
      cards: book,
      mode: modeRef.current,
      callbacks: {
        onEventStart: (ev, board) => {
          setStart(board);
          const n = namesRef.current;
          if (ev.t === 'damage' || ev.t === 'heal') addPopup(ev, board);
          if (ev.t === 'turnStart') showBanner(opponent === 'bot' && ev.player === 'p1' ? 'Твой ход' : `Ход: ${n[ev.player]}`, `Ход ${ev.turn}`);
          if (ev.t === 'coinFlip') showBanner(ev.heads ? 'Орёл' : 'Решка', ev.reason === 'firstTurn' ? `Очерёдность выбирает: ${n[ev.heads ? 'p1' : 'p2']}` : undefined);
          if (ev.t === 'takePrize') showBanner('Приз', `${n[ev.player]}: осталось ${6 - board.players[ev.player].prizesTaken}`);
          if (ev.t === 'manualEffect') {
            const session = sessionRef.current;
            const title = session?.state.cards[ev.source]?.card.name ?? 'эффект карты';
            setNotices((list) => [...list, { key: ++keyRef.current, title, text: ev.text }]);
          }
          if (ev.t === 'gameOver') {
            const win = ev.winner === 'p1';
            const title =
              ev.winner === null ? 'Ничья' : opponent === 'bot' ? (win ? 'Победа' : 'Поражение') : `Победил ${n[ev.winner]}`;
            setGameOver({ win, title, sub: reasonText(ev, opponent, n) });
          }
        },
        onEventEnd: (_ev, board) => {
          setEnd(board);
          setStart(board);
          if (!scene.busy) {
            setBusy(false);
            scheduleBot();
          }
        },
        onLayout: (a) => {
          anchorsRef.current = a;
          setAnchors(a);
        },
        onIntroDone: () => setIntroDone(true),
        onCardClick: (_id, docId) => docId && setZoom(docId),
      },
    });
    sceneRef.current = scene;
    if (new URLSearchParams(location.search).has('fps')) (window as unknown as { __binderBattle?: BattleScene }).__binderBattle = scene;
    const ro = new ResizeObserver(() => {
      const r = canvas.getBoundingClientRect();
      scene.resize(r.width, r.height);
    });
    ro.observe(canvas);
    const r = canvas.getBoundingClientRect();
    scene.resize(r.width, r.height);
    startGame();
    const statsTimer = setInterval(() => setStats({ ...scene.stats() }), 500);
    return () => {
      clearInterval(statsTimer);
      if (botTimer.current) clearTimeout(botTimer.current);
      botTimer.current = null;
      ro.disconnect();
      scene.dispose();
      sceneRef.current = null;
    };
  }, [addPopup, showBanner, scheduleBot, startGame, book, opponent]);

  useEffect(() => {
    sceneRef.current?.setMode(mode);
  }, [mode]);

  const act = useCallback((by: PlayerId, action: BattleAction) => {
    const session = sessionRef.current;
    if (!session) return;
    const r = session.act(by, action);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setError(null);
    if (action.a === 'endTurn') setNotices([]);
    setVersion((v) => v + 1);
    pushEvents(r.shown);
  }, [pushEvents]);

  const onSpeed = useCallback((s: Speed) => {
    setSpeed(s);
    try {
      localStorage.setItem(SPEED_KEY, String(s));
    } catch {
      /* без хранилища скорость просто не запомнится */
    }
  }, []);

  const session = sessionRef.current;
  const actor = session?.humanActor() ?? null;
  const state = session?.state;
  const legal = useMemo(() => (session && actor ? session.legal(actor) : []), [session, actor, state]); // eslint-disable-line react-hooks/exhaustive-deps
  const handPlayer: PlayerId = opponent === 'self' && actor ? actor : 'p1';
  const botThinking = !!session && opponent === 'bot' && !!session.botMove() && session.state.phase !== 'over';

  return (
    <div className={styles.stage}>
      <canvas ref={canvasRef} className={styles.canvas} aria-label="Стол боя" />
      <Hud
        book={book}
        me="p1"
        names={names}
        opponentInitial={opponent === 'bot' ? 'Б' : '2'}
        start={start}
        end={end}
        anchors={anchors}
        introDone={introDone}
        waiting={null}
        popups={popups}
        banner={banner}
        speed={speed}
        reducedMotion={reducedMotion}
        stats={stats}
        showFps={showFps}
        gameOver={gameOver}
        zoom={zoom}
        onZoom={setZoom}
        onSpeed={onSpeed}
        onToggleFps={() => setShowFps((v) => !v)}
        onAttack={() => {}}
        onEndTurn={() => {}}
        onRestart={startGame}
        onOutro={() => {}}
        onConcede={() => {
          const who = actor ?? 'p1';
          act(who, { a: 'concede' });
        }}
        onExit={onExit}
        onChangeDecks={onChangeDecks}
        play={
          state
            ? {
                state,
                actor: state.phase === 'over' ? null : actor,
                handPlayer,
                legal,
                busy,
                botThinking: botThinking && !busy,
                names,
                notices,
                error,
                onDismissNotice: (key) => setNotices((list) => list.filter((n) => n.key !== key)),
                onDismissError: () => setError(null),
                act,
                simulate: (by, a) => {
                  const st = sessionRef.current?.state;
                  return st ? apply(st, by, a) : null;
                },
              }
            : undefined
        }
      />
    </div>
  );
}
