/**
 * Демо-бой: холст сцены, интерфейс поверх и режиссёр со сценарием.
 * Без движка правил и без сети — всё на подменённых данных из `fixture.ts` и `script.ts`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BattleEvent } from '../contract';
import { Hud, type Banner, type Popup } from '../hud/Hud';
import { anchorKeyOf, type AttackOption } from '../hud/derive';
import { BattleScene, type Anchors, type SceneStats } from '../scene/battle-scene';
import { emptyBoard, type Board } from '../scene/board';
import type { PlaybackMode, Speed } from '../scene/timing';
import { DemoDirector, type Waiting } from './director';
import { DEMO_BOOK, DEMO_PLAYERS } from './fixture';
import { gameOverEvents } from './script';
import styles from './DemoBattle.module.css';

const SEAT = { me: DEMO_PLAYERS.me.id };
const NAMES = { p1: DEMO_PLAYERS.me.name, p2: DEMO_PLAYERS.opponent.name };
const SPEED_KEY = 'binder:battle-speed';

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

export function DemoBattle({ onExit }: { onExit(): void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<BattleScene | null>(null);
  const directorRef = useRef<DemoDirector | null>(null);
  const reducedMotion = useReducedMotion();
  const [speed, setSpeed] = useState<Speed>(readSpeed);
  const mode: PlaybackMode = useMemo(() => ({ speed, reducedMotion }), [speed, reducedMotion]);
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const [start, setStart] = useState<Board>(emptyBoard);
  const [end, setEnd] = useState<Board>(emptyBoard);
  const [anchors, setAnchors] = useState<Anchors | null>(null);
  const anchorsRef = useRef<Anchors | null>(null);
  const [introDone, setIntroDone] = useState(false);
  const [waiting, setWaiting] = useState<Waiting>(null);
  const [popups, setPopups] = useState<Popup[]>([]);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [gameOver, setGameOver] = useState<{ win: boolean } | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);
  const [showFps, setShowFps] = useState(() => new URLSearchParams(location.search).has('fps'));
  const [stats, setStats] = useState<SceneStats | null>(null);
  const keyRef = useRef(0);

  const addPopup = useCallback((ev: Extract<BattleEvent, { t: 'damage' | 'heal' }>, board: Board) => {
    const key = anchorKeyOf(board, ev.target);
    const a = key ? anchorsRef.current?.[key] : undefined;
    if (!a) return;
    const y = (a.top + a.bottom) / 2;
    const items: Popup[] = [
      { key: ++keyRef.current, x: a.x + a.w * 0.9, y, text: ev.t === 'damage' ? `−${ev.amount}` : `+${ev.amount}`, kind: ev.t === 'damage' ? 'damage' : 'heal' },
    ];
    if (ev.t === 'damage' && ev.weakness) items.push({ key: ++keyRef.current, x: a.x + a.w * 0.9, y: y + 46, text: 'слабость ×2', kind: 'weak' });
    setPopups((p) => [...p, ...items]);
    const keys = new Set(items.map((i) => i.key));
    setTimeout(() => setPopups((p) => p.filter((x) => !keys.has(x.key))), 1300);
  }, []);

  const showBanner = useCallback((title: string, sub?: string) => {
    const key = ++keyRef.current;
    setBanner({ key, title, sub });
    setTimeout(() => setBanner((b) => (b?.key === key ? null : b)), 1100);
  }, []);

  // Сцена живёт, пока смонтирована страница
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const scene = new BattleScene(canvas, {
      seat: SEAT,
      cards: DEMO_BOOK,
      mode: modeRef.current,
      callbacks: {
        onEventStart: (ev, board) => {
          setStart(board);
          if (ev.t === 'damage' || ev.t === 'heal') addPopup(ev, board);
          if (ev.t === 'turnStart') showBanner(ev.player === SEAT.me ? 'Твой ход' : `Ход: ${NAMES[ev.player]}`, `Ход ${ev.turn}`);
          if (ev.t === 'coinFlip') showBanner(ev.heads ? 'Орёл' : 'Решка', ev.reason === 'firstTurn' ? `Первым ходит: ${NAMES[ev.heads ? ev.player : ev.player === 'p1' ? 'p2' : 'p1']}` : undefined);
          if (ev.t === 'takePrize' && ev.player === SEAT.me) showBanner('Приз', `Осталось ${6 - board.players[ev.player].prizesTaken}`);
          if (ev.t === 'gameOver') setGameOver({ win: ev.winner === SEAT.me });
        },
        onEventEnd: (_ev, board) => {
          setEnd(board);
          setStart(board);
          if (!scene.busy) directorRef.current?.onQueueIdle();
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
    // Отладка: с ?fps сцена доступна из консоли (замер scene.benchmark())
    if (new URLSearchParams(location.search).has('fps')) (window as unknown as { __binderBattle?: BattleScene }).__binderBattle = scene;
    const director = new DemoDirector(scene, () => modeRef.current, setWaiting);
    directorRef.current = director;

    const ro = new ResizeObserver(() => {
      const r = canvas.getBoundingClientRect();
      scene.resize(r.width, r.height);
    });
    ro.observe(canvas);
    const r = canvas.getBoundingClientRect();
    scene.resize(r.width, r.height);

    setIntroDone(false);
    director.start();

    const statsTimer = setInterval(() => setStats({ ...scene.stats() }), 500);
    return () => {
      clearInterval(statsTimer);
      ro.disconnect();
      director.dispose();
      scene.dispose();
      sceneRef.current = null;
      directorRef.current = null;
    };
  }, [addPopup, showBanner]);

  useEffect(() => {
    sceneRef.current?.setMode(mode);
  }, [mode]);

  const restart = useCallback(() => {
    setGameOver(null);
    setIntroDone(false);
    setStart(emptyBoard());
    setEnd(emptyBoard());
    setPopups([]);
    directorRef.current?.start();
  }, []);

  const onSpeed = useCallback((s: Speed) => {
    setSpeed(s);
    try {
      localStorage.setItem(SPEED_KEY, String(s));
    } catch {
      /* без хранилища скорость просто не запомнится */
    }
  }, []);

  const onAttack = useCallback((o: AttackOption) => {
    directorRef.current?.attack(o.attack.name, o.attack.damage, o.attack.text);
  }, []);

  return (
    <div className={styles.stage}>
      <canvas ref={canvasRef} className={styles.canvas} aria-label="Стол боя" />
      <Hud
        book={DEMO_BOOK}
        me={SEAT.me}
        names={NAMES}
        opponentInitial={DEMO_PLAYERS.opponent.initial}
        start={start}
        end={end}
        anchors={anchors}
        introDone={introDone}
        waiting={waiting}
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
        onAttack={onAttack}
        onEndTurn={() => directorRef.current?.endTurn()}
        onRestart={restart}
        onOutro={(win) => {
          directorRef.current?.dispose();
          sceneRef.current?.push(gameOverEvents(win));
        }}
        onConcede={() => {
          directorRef.current?.dispose();
          sceneRef.current?.push(gameOverEvents(false));
        }}
        onExit={onExit}
      />
    </div>
  );
}
