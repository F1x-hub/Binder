/**
 * Прокрутка при переходах внутри вкладки. Адрес меняется без загрузки страницы, и куда прокрутить новую, браузер
 * не знает: карта, открытая из середины альбома, показывалась бы уже прокрученной вниз. Новая страница открывается
 * сверху, а «назад» и «вперёд» возвращают туда, где она была.
 */
const STORED = 'binder:scroll';
/** Страница, на которую вернулись, рисуется не сразу: столько ждём, пока она станет достаточно высокой. */
const PATIENCE = 2000;
/** Человек сам трогает страницу: дальше прокрутка — его. */
const BY_HAND = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/** Запись истории: у каждого посещения страницы своя, и после перезагрузки она та же. */
const here = (): string => navigation.currentEntry?.key ?? location.hash;

function saved(): Array<[string, number]> {
  try {
    return Object.entries(JSON.parse(sessionStorage.getItem(STORED) ?? '{}') as Record<string, number>);
  } catch {
    return [];
  }
}

export function keepScroll(): void {
  const places = new Map(saved());
  /** Переход, после которого прокрутка ещё не встала на место */
  let moving: symbol | null = null;

  function restore(top: number) {
    const move = Symbol();
    const until = performance.now() + PATIENCE;
    moving = move;
    const attempt = () => {
      if (moving !== move) return;
      window.scrollTo({ top, behavior: 'instant' });
      if (window.scrollY >= top - 1 || performance.now() > until) moving = null;
      else requestAnimationFrame(attempt);
    };
    // К этому кадру новая страница уже нарисована (useHashLocation рисует её сразу), но ещё не показана
    requestAnimationFrame(attempt);
  }

  history.scrollRestoration = 'manual';
  const arrive = () => restore(places.get(here()) ?? 0);
  addEventListener('hashchange', arrive);
  addEventListener(
    'scroll',
    () => {
      if (!moving) places.set(here(), Math.round(window.scrollY));
    },
    { passive: true },
  );
  for (const type of BY_HAND) addEventListener(type, () => (moving = null), { passive: true, capture: true });
  addEventListener('pagehide', () => sessionStorage.setItem(STORED, JSON.stringify(Object.fromEntries(places))));
  arrive();
}
