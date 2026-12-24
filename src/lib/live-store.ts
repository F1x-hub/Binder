import { useCallback, useSyncExternalStore } from 'react';

/** Почему данные не обновляются: code — код ошибки Firestore (`unavailable`, `permission-denied`…), если он есть. */
export type Problem = { message: string; code?: string };

/**
 * live — данные пришли с сервера и дальше обновляются сами; иначе это копия с прошлого раза,
 * а problem говорит, почему свежих пока нет (null — ещё подключаемся).
 */
export type Live<T> =
  | { status: 'loading' }
  | { status: 'ready'; value: T; live: boolean; problem: Problem | null }
  | { status: 'error'; problem: Problem };

export type LiveSource<T> = {
  /** Живая подписка; cached — Firestore ответил из своей памяти, а не с сервера */
  listen: (key: string, next: (value: T, cached: boolean) => void, fail: (problem: Problem) => void) => () => void;
  /** Копия с прошлого раза: сразу или из IndexedDB */
  saved?: (key: string) => T | undefined | Promise<T | undefined>;
  save?: (key: string, value: T) => void;
  /** Большую копию пишут не на каждое изменение, а раз в столько миллисекунд */
  saveAfter?: number;
  /** Стереть копию: человек вышел из Binder */
  drop?: (key: string) => void;
  /** Новый снимок с прежними объектами там, где ничего не поменялось: экран их не перерисовывает */
  join?: (before: T, next: T) => T;
};

/** Источник, который читается запросом, а не подпиской: ответ один, опоздавший никого не трогает. */
export function once<T>(load: (key: string) => Promise<T>): LiveSource<T>['listen'] {
  return (key, next, fail) => {
    let open = true;
    load(key).then(
      (value) => open && next(value, false),
      (error: Problem) => open && fail(error),
    );
    return () => {
      open = false;
    };
  };
}

/** Запись не прошла, потому что свежих данных нет. */
export class NotLiveError extends Error {
  readonly code: string | undefined;
  constructor(problem: Problem) {
    super(problem.message);
    this.name = 'NotLiveError';
    this.code = problem.code;
  }
}

const LOADING: Live<never> = { status: 'loading' };
const NO_CONNECTION: Problem = { message: 'нет связи с базой', code: 'unavailable' };
/** Столько запись ждёт, пока данные придут с сервера. */
const WAIT = 10_000;
/** Столько следующая запись ждёт, пока предыдущая покажется в данных. */
const TURN = 1_000;

type Entry<T> = {
  state: Live<T>;
  stop: (() => void) | null;
  /** Когда сервер ответил в последний раз; 0 — ответа ещё ждём */
  at: number;
  saving: ReturnType<typeof setTimeout> | null;
  listeners: Set<() => void>;
  /** Когда предыдущая запись уже видна в данных */
  turn: Promise<unknown>;
};

/**
 * Свои данные из Firestore, которые страница показывает сразу: сначала то, что этот браузер знал
 * в прошлый раз, потом снимок с сервера и все его изменения. Подписка одна на страницу, сколько бы мест
 * ни смотрело на данные, и живёт до выхода: переход по разделам ничего не перечитывает.
 *
 * Копия могла устареть, поэтому решать по ней, что записать, нельзя: для этого есть `write` и `fresh`.
 */
export class LiveStore<T> {
  readonly #source: LiveSource<T>;
  readonly #entries = new Map<string, Entry<T>>();

  constructor(source: LiveSource<T>) {
    this.#source = source;
  }

  /** Что известно сейчас. Первый вопрос начинает читать копию с прошлого раза. */
  now(key: string): Live<T> {
    return this.#entry(key).state;
  }

  /** freshFor — для данных, которые читаются запросом (once): те, что старше, читаются заново. */
  subscribe(key: string, listener: () => void, freshFor = Number.POSITIVE_INFINITY): () => void {
    const entry = this.#entry(key);
    entry.listeners.add(listener);
    if (entry.at && Date.now() - entry.at > freshFor) this.#close(entry);
    this.#listen(key, entry);
    return () => entry.listeners.delete(listener);
  }

  /** «Обновить»: подписка открывается заново. */
  retry(key: string): void {
    const entry = this.#entry(key);
    this.#close(entry);
    this.#set(entry, entry.state.status === 'ready' ? { ...entry.state, problem: null } : LOADING);
    this.#listen(key, entry);
  }

  /** Данные с сервера: сразу, если они уже есть, иначе ждёт. Нет связи — ошибка, а не старая копия. */
  fresh(key: string, wait = WAIT): Promise<T> {
    const entry = this.#entry(key);
    this.#listen(key, entry);
    return new Promise((resolve, reject) => {
      const finish = (done: () => void) => {
        clearTimeout(timer);
        entry.listeners.delete(check);
        done();
      };
      const check = () => {
        const { state } = entry;
        if (state.status === 'ready' && state.live) finish(() => resolve(state.value));
        else if (state.status !== 'loading' && state.problem) finish(() => reject(new NotLiveError(state.problem!)));
      };
      const timer = setTimeout(() => finish(() => reject(new NotLiveError(NO_CONNECTION))), wait);
      entry.listeners.add(check);
      check();
    });
  }

  /**
   * Запись, которая решает по свежим данным. Записи идут по одной: следующая ждёт, пока предыдущая
   * покажется в данных. Firestore показывает её сразу, до ответа сервера, поэтому ждать почти нечего,
   * а два быстрых нажатия «+» дают две копии, а не одну и ту же дважды.
   */
  write<R>(key: string, task: (value: T) => Promise<R>): Promise<R> {
    const entry = this.#entry(key);
    const started = entry.turn.then(async () => {
      const value = await this.fresh(key);
      let shown = () => {};
      const visible = new Promise<void>((resolve) => (shown = resolve));
      entry.listeners.add(shown);
      const timer = setTimeout(shown, TURN);
      const done = task(value);
      await Promise.race([visible, done.catch(() => undefined)]);
      clearTimeout(timer);
      entry.listeners.delete(shown);
      return { done };
    });
    entry.turn = started.catch(() => undefined);
    return started.then(({ done }) => done);
  }

  /** Выход из Binder: подписки закрываются, копии стираются. */
  forget(): void {
    for (const [key, entry] of this.#entries) {
      entry.stop?.();
      if (entry.saving) clearTimeout(entry.saving);
      this.#source.drop?.(key);
    }
    this.#entries.clear();
  }

  #entry(key: string): Entry<T> {
    const known = this.#entries.get(key);
    if (known) return known;
    const entry: Entry<T> = { state: LOADING, stop: null, at: 0, saving: null, listeners: new Set(), turn: Promise.resolve() };
    this.#entries.set(key, entry);
    const saved = this.#source.saved?.(key);
    if (saved instanceof Promise) void saved.then((value) => this.#restore(entry, value)).catch(() => undefined);
    else this.#restore(entry, saved);
    return entry;
  }

  #restore(entry: Entry<T>, value: T | undefined): void {
    // Пока копия читалась, могли прийти живые данные
    if (value === undefined || entry.state.status === 'ready') return;
    this.#set(entry, { status: 'ready', value, live: false, problem: entry.state.status === 'error' ? entry.state.problem : null });
  }

  #close(entry: Entry<T>): void {
    entry.stop?.();
    entry.stop = null;
    entry.at = 0;
  }

  #listen(key: string, entry: Entry<T>): void {
    if (entry.stop) return;
    // Ответ или отказ могли прийти ещё до того, как подписка вернула «закрыть»
    let failed = false;
    const stop = this.#source.listen(
      key,
      (value, cached) => this.#next(key, entry, value, cached),
      (problem) => {
        // После отказа Firestore подписку закрывает: следующий экран или «Обновить» откроют её заново
        failed = true;
        entry.stop = null;
        this.#set(
          entry,
          entry.state.status === 'ready' ? { ...entry.state, live: false, problem } : { status: 'error', problem },
        );
      },
    );
    if (!failed) entry.stop = stop;
  }

  #next(key: string, entry: Entry<T>, value: T, cached: boolean): void {
    const before = entry.state.status === 'ready' ? entry.state : null;
    if (cached && !before?.live) {
      // Связи нет, и память Firestore пуста: пустой ответ — не «альбом пуст» и не «не участник».
      // Подписка жива, со связью данные придут сами
      this.#set(entry, before ? { ...before, problem: NO_CONNECTION } : { status: 'error', problem: NO_CONNECTION });
      return;
    }
    entry.at = Date.now();
    const joined = before && this.#source.join ? this.#source.join(before.value, value) : value;
    if (before?.live && !before.problem && before.value === joined) return;
    this.#set(entry, { status: 'ready', value: joined, live: true, problem: null });
    if (joined !== before?.value) this.#save(key, entry);
  }

  #save(key: string, entry: Entry<T>): void {
    const { save, saveAfter } = this.#source;
    if (!save) return;
    const write = () => {
      entry.saving = null;
      if (entry.state.status === 'ready') save(key, entry.state.value);
    };
    if (!saveAfter) write();
    else entry.saving ??= setTimeout(write, saveAfter);
  }

  #set(entry: Entry<T>, state: Live<T>): void {
    entry.state = state;
    for (const listener of [...entry.listeners]) listener();
  }
}

/** Данные на экране; key null — смотреть пока не на что (не вошёл, поиск ещё не открывали). freshFor — как в subscribe. */
export function useLive<T>(store: LiveStore<T>, key: string | null, freshFor?: number): Live<T> {
  const subscribe = useCallback(
    (listener: () => void) => (key ? store.subscribe(key, listener, freshFor) : () => undefined),
    [store, key, freshFor],
  );
  return useSyncExternalStore(subscribe, () => (key ? store.now(key) : LOADING));
}

type StampLike = { seconds: number; nanoseconds: number };

const isStampLike = (value: object): value is StampLike =>
  typeof (value as Partial<StampLike>).seconds === 'number' && typeof (value as Partial<StampLike>).nanoseconds === 'number';

/** Одинаковы ли данные двух документов; отметки времени Firestore сравниваются по значению. */
export function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (isStampLike(a) || isStampLike(b)) {
    return isStampLike(a) && isStampLike(b) && a.seconds === b.seconds && a.nanoseconds === b.nanoseconds;
  }
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => sameData(a[key as never], b[key as never]));
}

/** Список, где у неизменных элементов прежние объекты; не поменялось ничего — прежний список. */
export function joinBy<T extends object>(before: T[], next: T[], id: (item: T) => string): T[] {
  const known = new Map(before.map((item) => [id(item), item]));
  const joined = next.map((item) => {
    const old = known.get(id(item));
    return old && sameData(old, item) ? old : item;
  });
  return joined.length === before.length && joined.every((item, at) => item === before[at]) ? before : joined;
}
