import { browser } from 'wxt/browser';
import { APP_PAGE, inExtension } from '@/lib/tabs';

/**
 * Вкладки приложения переживают обновление: перед перезагрузкой расширения service worker
 * запоминает маршрут, место и фильтры альбома каждой, закрывает их, а после перезагрузки
 * открывает там же. Запись лежит в chrome.storage.local: session перезагрузка чистит,
 * а sessionStorage вкладки (фильтры альбома, `binder:library`) умирает вместе с ней.
 */
const KEY = 'updateRestore';
/** Запись старше — от прошлого раза: вкладки уже не открываем. */
const FRESH = 5 * 60_000;
const LIBRARY_KEY = 'binder:library';
const SNAPSHOT_WAIT = 1500;
const MAX_ROUTE = 500;
const MAX_LIBRARY = 20_000;
/** Больше вкладок не запоминаем: запись не должна расти без предела. */
export const MAX_TABS = 12;
/** Параметр адреса, по которому открытая заново вкладка находит свою запись: `app.html?restore=2#/library`. */
export const RESTORE_PARAM = 'restore';

export const SNAPSHOT_MESSAGE = 'update/snapshot';

export type RestoreTab = {
  /** Маршрут после #, «/card/sv03-125» */
  route: string;
  /** Содержимое `binder:library` из sessionStorage вкладки, как было */
  library: string | null;
  /** Вкладка была перед глазами в своём окне */
  active: boolean;
  windowId: number | null;
  index: number | null;
};

export type RestoreRecord = {
  tabs: RestoreTab[];
  at: number;
  /** Вкладки уже открыли заново: service worker просыпается много раз */
  reopened: boolean;
};

export type Snapshot = { route: string; library: string | null };

function routeOrHome(value: unknown): string {
  return typeof value === 'string' && value.startsWith('/') && value.length <= MAX_ROUTE ? value : '/home';
}

function libraryOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length <= MAX_LIBRARY ? value : null;
}

/** Маршрут из адреса страницы: `…/app.html#/library` → `/library`. */
export function routeOfUrl(url: string | undefined): string {
  const at = url?.indexOf('#') ?? -1;
  return routeOrHome(at >= 0 ? url!.slice(at + 1) : null);
}

export function parseSnapshot(value: unknown): Snapshot | null {
  if (typeof value !== 'object' || value === null) return null;
  const { route, library } = value as Record<string, unknown>;
  if (typeof route !== 'string') return null;
  return { route: routeOrHome(route), library: libraryOrNull(library) };
}

function parseTab(value: unknown): RestoreTab | null {
  if (typeof value !== 'object' || value === null) return null;
  const { route, library, active, windowId, index } = value as Record<string, unknown>;
  if (typeof route !== 'string') return null;
  return {
    route: routeOrHome(route),
    library: libraryOrNull(library),
    active: active === true,
    windowId: typeof windowId === 'number' ? windowId : null,
    index: typeof index === 'number' ? index : null,
  };
}

export function parseRecord(value: unknown): RestoreRecord | null {
  if (typeof value !== 'object' || value === null) return null;
  const { tabs, at, reopened } = value as Record<string, unknown>;
  if (typeof at !== 'number' || !Array.isArray(tabs)) return null;
  const parsed = tabs.slice(0, MAX_TABS).map(parseTab);
  if (parsed.length === 0 || parsed.some((tab) => tab === null)) return null;
  return { tabs: parsed as RestoreTab[], at, reopened: reopened === true };
}

export function isFresh(record: RestoreRecord, now: number): boolean {
  return now >= record.at && now - record.at <= FRESH;
}

/**
 * В каком порядке открывать: по окнам, внутри окна слева направо. Тогда каждая вкладка встаёт
 * на своё прежнее место: вкладки левее неё уже открыты.
 */
export function inOpeningOrder(tabs: readonly RestoreTab[]): RestoreTab[] {
  return [...tabs].sort((a, b) => (a.windowId ?? 0) - (b.windowId ?? 0) || (a.index ?? Number.MAX_SAFE_INTEGER) - (b.index ?? Number.MAX_SAFE_INTEGER));
}

/** Адрес открываемой заново вкладки: номер записи идёт параметром до #, маршрут после него. */
export function restoreUrl(page: string, order: number, route: string): string {
  return `${page}?${RESTORE_PARAM}=${order}#${routeOrHome(route)}`;
}

/** Номер записи из адреса вкладки; нет параметра или он не число — null. */
export function restoreOrderOf(search: string): number | null {
  const value = new URLSearchParams(search).get(RESTORE_PARAM);
  return value !== null && /^\d{1,3}$/.test(value) ? Number(value) : null;
}

async function appTabs() {
  const page = browser.runtime.getURL(APP_PAGE);
  const contexts = await browser.runtime.getContexts({ contextTypes: [browser.runtime.ContextType.TAB] });
  return contexts.filter((context) => context.documentUrl?.startsWith(page) && context.tabId !== -1);
}

/** Спрашивает у одной вкладки её маршрут и фильтры альбома; молчит — null. */
async function askSnapshot(tabId: number): Promise<Snapshot | null> {
  const asked = browser.tabs.sendMessage(tabId, { type: SNAPSHOT_MESSAGE }).then(parseSnapshot, () => null);
  const late = new Promise<null>((resolve) => setTimeout(() => resolve(null), SNAPSHOT_WAIT));
  return Promise.race([asked, late]);
}

/**
 * Service worker, прямо перед chrome.runtime.reload(): запоминает вкладки приложения и закрывает их.
 * Вкладок нет — запись стирается, и после перезагрузки ничего не откроется.
 */
export async function rememberAppTabs(): Promise<void> {
  const contexts = (await appTabs()).slice(0, MAX_TABS);
  if (contexts.length === 0) {
    await browser.storage.local.remove(KEY);
    return;
  }
  // Каждая вкладка отвечает за себя: общий вопрос вернул бы ответ одной, первой успевшей
  const tabs = await Promise.all(
    contexts.map(async (context): Promise<RestoreTab> => {
      const [snapshot, tab] = await Promise.all([askSnapshot(context.tabId), browser.tabs.get(context.tabId).catch(() => null)]);
      return {
        route: snapshot?.route ?? routeOfUrl(context.documentUrl),
        library: snapshot?.library ?? null,
        active: tab ? tab.active : false,
        windowId: tab ? tab.windowId : null,
        index: tab ? tab.index : null,
      };
    }),
  );
  await browser.storage.local.set({ [KEY]: { tabs: inOpeningOrder(tabs), at: Date.now(), reopened: false } satisfies RestoreRecord });
  // Перезагрузка расширения закрыла бы вкладки и сама; закрываем явно, чтобы ни одна не осталась на старых файлах
  await Promise.all(contexts.map((context) => browser.tabs.remove(context.tabId).catch(() => undefined)));
}

/** Service worker, при каждом старте: открывает запомненные вкладки, один раз. */
export async function reopenAppTabs(): Promise<void> {
  const record = parseRecord((await browser.storage.local.get(KEY))[KEY]);
  if (!record) {
    // Запись другого вида (от прошлой версии) или мусор: она никому не нужна
    await browser.storage.local.remove(KEY);
    return;
  }
  if (!isFresh(record, Date.now())) {
    await browser.storage.local.remove(KEY);
    return;
  }
  if (record.reopened) return;
  await browser.storage.local.set({ [KEY]: { ...record, reopened: true } satisfies RestoreRecord });
  // Вкладка пережила перезагрузку или человек уже открыл её сам
  if ((await appTabs()).length > 0) return;
  const page = browser.runtime.getURL(APP_PAGE);
  for (const [order, tab] of record.tabs.entries()) {
    const url = restoreUrl(page, order, tab.route);
    try {
      await browser.tabs.create({
        url,
        active: tab.active,
        ...(tab.windowId !== null ? { windowId: tab.windowId } : {}),
        ...(tab.index !== null ? { index: tab.index } : {}),
      });
    } catch {
      // Окна уже нет: открываем в текущем
      await browser.tabs.create({ url, active: tab.active }).catch(() => undefined);
    }
  }
}

/** Вкладка приложения: отвечает service worker, где она и что в фильтрах альбома. */
export function answerSnapshots(): void {
  browser.runtime.onMessage.addListener((message: unknown, _sender, sendResponse: (snapshot: Snapshot) => void) => {
    if (typeof message !== 'object' || message === null || (message as { type?: unknown }).type !== SNAPSHOT_MESSAGE) return false;
    let library: string | null = null;
    try {
      library = sessionStorage.getItem(LIBRARY_KEY);
    } catch {
      // Хранилище закрыто: вернётся без фильтров
    }
    sendResponse({ route: routeOfUrl(window.location.href), library });
    return false;
  });
}

/**
 * Вкладка приложения, до первой отрисовки: если её открыли заново после обновления
 * (`?restore=N` в адресе), возвращает фильтры альбома, которые были до него, и убирает параметр
 * из адреса, чтобы «Обновить страницу» не вернуло их ещё раз.
 */
export async function restoreLibraryState(): Promise<void> {
  if (!inExtension()) return;
  const order = restoreOrderOf(window.location.search);
  if (order === null) return;
  try {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.hash}`);
    const record = parseRecord((await browser.storage.local.get(KEY))[KEY]);
    const tab = record?.tabs[order];
    if (!record || !tab || !isFresh(record, Date.now()) || tab.library === null) return;
    if (sessionStorage.getItem(LIBRARY_KEY) === null) sessionStorage.setItem(LIBRARY_KEY, tab.library);
  } catch {
    // Без записи альбом просто откроется без прежних фильтров
  }
}
