import { afterEach, describe, expect, it, vi } from 'vitest';

// Код входа ждёт в chrome.storage.session: хранилище в памяти
const session: Record<string, unknown> = {};
vi.mock('wxt/browser', () => ({
  browser: {
    storage: {
      session: {
        get: async (key: string) => (key in session ? { [key]: session[key] } : {}),
        set: async (items: Record<string, unknown>) => void Object.assign(session, structuredClone(items)),
        remove: async (key: string) => void delete session[key],
      },
    },
  },
}));

const { blockerLabel, blockersText, heldBlockers, holdUpdates, whileBlocking } = await import('@/lib/update-blockers');
const { forgetInvite, inviteIsWaiting, rememberInvite, takeInvite } = await import('@/lib/pending-invite');
const { hasUnsavedWrites } = await import('@/lib/update-page');
const { MAX_TABS, inOpeningOrder, isFresh, parseRecord, parseSnapshot, restoreOrderOf, restoreUrl, routeOfUrl } = await import('@/lib/update-restore');

afterEach(() => {
  for (const key of Object.keys(session)) delete session[key];
  vi.useRealTimers();
});

describe('причины занятости', () => {
  it('причина держится, пока её не отпустили; повторы сливаются', () => {
    expect(heldBlockers()).toEqual([]);
    const first = holdUpdates('scan');
    const second = holdUpdates('scan');
    const battle = holdUpdates('battle');
    expect(heldBlockers().map((reason) => reason.id)).toEqual(['scan', 'battle']);
    first();
    expect(heldBlockers().map((reason) => reason.id)).toEqual(['scan', 'battle']);
    second();
    // Отпустить дважды — не отпустить чужую
    first();
    expect(heldBlockers().map((reason) => reason.id)).toEqual(['battle']);
    battle();
    expect(heldBlockers()).toEqual([]);
  });

  it('у причины есть подпись для человека', () => {
    const release = holdUpdates('profile');
    expect(heldBlockers()).toEqual([{ id: 'profile', label: 'профиль изменён и не сохранён' }]);
    release();
  });

  it('whileBlocking держит причину, пока идёт задача, и отпускает при ошибке', async () => {
    let inside: string[] = [];
    await whileBlocking('sign-in', async () => {
      inside = heldBlockers().map((reason) => reason.id);
    });
    expect(inside).toEqual(['sign-in']);
    expect(heldBlockers()).toEqual([]);
    await expect(whileBlocking('sign-in', async () => Promise.reject(new Error('окно закрыли')))).rejects.toThrow('окно закрыли');
    expect(heldBlockers()).toEqual([]);
  });

  it('подписи: свои, причины клиента, чужая подпись, сам идентификатор', () => {
    expect(blockerLabel({ id: 'scan' })).toBe('в сканере есть карты, которые ещё не добавлены в альбом');
    expect(blockerLabel({ id: 'page-silent' })).toBe('открытая страница Binder не отвечает');
    expect(blockerLabel({ id: 'something', label: 'что-то ещё' })).toBe('что-то ещё');
    expect(blockerLabel({ id: 'something' })).toBe('something');
    expect(blockersText([{ id: 'scan' }, { id: 'battle' }, { id: 'scan' }])).toBe('в сканере есть карты, которые ещё не добавлены в альбом; идёт партия');
  });
});

describe('код приглашения ждёт входа', () => {
  const NOW = Date.UTC(2026, 11, 13, 12, 0);

  it('свежий код держит обновление, брошенный — нет', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    expect(await inviteIsWaiting()).toBe(false);
    await rememberInvite('ABCD-EFGH');
    expect(await inviteIsWaiting(NOW + 60_000)).toBe(true);
    expect(await inviteIsWaiting(NOW + 14 * 60_000)).toBe(true);
    expect(await inviteIsWaiting(NOW + 15 * 60_000)).toBe(false);
  });

  it('забранный и забытый код больше не ждёт', async () => {
    await rememberInvite('ABCD-EFGH');
    expect(await takeInvite()).toBe('ABCD-EFGH');
    expect(await takeInvite()).toBeNull();
    expect(await inviteIsWaiting()).toBe(false);
    await rememberInvite('ABCD-EFGH');
    await forgetInvite();
    expect(await inviteIsWaiting()).toBe(false);
  });

  it('код, записанный строкой до 0.2.0, читается и обновление не держит', async () => {
    session.pendingInvite = 'ABCD-EFGH';
    expect(await inviteIsWaiting(NOW)).toBe(false);
    expect(await takeInvite()).toBe('ABCD-EFGH');
    session.pendingInvite = { code: '', at: NOW };
    expect(await inviteIsWaiting(NOW)).toBe(false);
    session.pendingInvite = 42;
    expect(await takeInvite()).toBeNull();
  });
});

describe('несохранённые записи Firestore', () => {
  it('всё записано — не занято', async () => {
    expect(await hasUnsavedWrites(async () => undefined, true, 50)).toBe(false);
  });

  it('запись не дошла за срок — занято', async () => {
    vi.useFakeTimers();
    const result = hasUnsavedWrites(() => new Promise<void>(() => undefined), true, 10_000);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await result).toBe(true);
  });

  it('без сети ждёт секунду, а не десять', async () => {
    vi.useFakeTimers();
    let settled: boolean | null = null;
    void hasUnsavedWrites(() => new Promise<void>(() => undefined), false).then((value) => {
      settled = value;
    });
    await vi.advanceTimersByTimeAsync(999);
    expect(settled).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
  });

  it('отказ Firestore — тоже «занято»: страница, которая не знает, не отпускает', async () => {
    expect(await hasUnsavedWrites(() => Promise.reject(new Error('сменился пользователь')), true, 50)).toBe(true);
  });
});

describe('вкладка приложения после обновления', () => {
  const NOW = Date.UTC(2026, 11, 13, 12, 0);

  it('маршрут из адреса страницы', () => {
    expect(routeOfUrl('chrome-extension://abc/app.html#/card/sv03-125')).toBe('/card/sv03-125');
    expect(routeOfUrl('chrome-extension://abc/app.html#/library')).toBe('/library');
    expect(routeOfUrl('chrome-extension://abc/app.html')).toBe('/home');
    expect(routeOfUrl('chrome-extension://abc/app.html#')).toBe('/home');
    expect(routeOfUrl(undefined)).toBe('/home');
    expect(routeOfUrl(`chrome-extension://abc/app.html#/${'x'.repeat(600)}`)).toBe('/home');
  });

  it('ответ вкладки: маршрут и фильтры альбома, мусор отбрасывается', () => {
    expect(parseSnapshot({ route: '/decks/abc', library: '{"view":"grid"}' })).toEqual({ route: '/decks/abc', library: '{"view":"grid"}' });
    expect(parseSnapshot({ route: 'javascript:alert(1)', library: 7 })).toEqual({ route: '/home', library: null });
    expect(parseSnapshot({ route: '/library', library: 'x'.repeat(20_001) })).toEqual({ route: '/library', library: null });
    expect(parseSnapshot({ library: '{}' })).toBeNull();
    expect(parseSnapshot('строка')).toBeNull();
    expect(parseSnapshot(null)).toBeNull();
  });

  it('запись: вкладки с маршрутом, местом и фильтрами; недостающее получает безопасные значения', () => {
    const tab = { route: '/library', library: '{"view":"grid"}', active: true, windowId: 3, index: 5 };
    expect(parseRecord({ tabs: [tab], at: NOW, reopened: false })).toEqual({ tabs: [tab], at: NOW, reopened: false });
    expect(parseRecord({ tabs: [{ route: '/card/sv03-125' }], at: NOW })).toEqual({
      tabs: [{ route: '/card/sv03-125', library: null, active: false, windowId: null, index: null }],
      at: NOW,
      reopened: false,
    });
    expect(parseRecord({ tabs: [{ route: 'https://example.com', library: 5 }], at: NOW })!.tabs[0]).toMatchObject({ route: '/home', library: null });
  });

  it('запись без вкладок, без времени, с мусором или прошлого вида не читается', () => {
    expect(parseRecord({ tabs: [], at: NOW })).toBeNull();
    expect(parseRecord({ tabs: [{ route: '/home' }] })).toBeNull();
    expect(parseRecord({ tabs: [{ route: '/home' }, 'мусор'], at: NOW })).toBeNull();
    expect(parseRecord({ tabs: [{ library: '{}' }], at: NOW })).toBeNull();
    // До исправления запись была об одной вкладке
    expect(parseRecord({ route: '/library', library: null, active: true, windowId: 3, index: 5, at: NOW, reopened: false })).toBeNull();
    expect(parseRecord(undefined)).toBeNull();
  });

  it('запоминается не больше двенадцати вкладок', () => {
    const tabs = Array.from({ length: 20 }, (_, index) => ({ route: `/card/${index}` }));
    expect(parseRecord({ tabs, at: NOW })!.tabs).toHaveLength(MAX_TABS);
  });

  it('запись старше пяти минут и запись из будущего — не от этого обновления', () => {
    const record = parseRecord({ tabs: [{ route: '/home' }], at: NOW })!;
    expect(isFresh(record, NOW)).toBe(true);
    expect(isFresh(record, NOW + 5 * 60_000)).toBe(true);
    expect(isFresh(record, NOW + 5 * 60_000 + 1)).toBe(false);
    expect(isFresh(record, NOW - 1)).toBe(false);
  });

  it('вкладки открываются по окнам слева направо: каждая встаёт на прежнее место', () => {
    const tab = (route: string, windowId: number | null, index: number | null) => ({ route, library: null, active: false, windowId, index });
    const ordered = inOpeningOrder([tab('/c', 2, 4), tab('/a', 1, 7), tab('/d', 2, 1), tab('/b', 1, 2), tab('/e', 1, null)]);
    expect(ordered.map((item) => item.route)).toEqual(['/b', '/a', '/e', '/d', '/c']);
  });

  it('у открытой заново вкладки номер записи в адресе до #, маршрут после', () => {
    const page = 'chrome-extension://abc/app.html';
    expect(restoreUrl(page, 2, '/library')).toBe('chrome-extension://abc/app.html?restore=2#/library');
    expect(restoreUrl(page, 0, 'мусор')).toBe('chrome-extension://abc/app.html?restore=0#/home');
    expect(routeOfUrl(restoreUrl(page, 2, '/card/sv03-125'))).toBe('/card/sv03-125');
    expect(restoreOrderOf('?restore=2')).toBe(2);
    expect(restoreOrderOf('?restore=0')).toBe(0);
    expect(restoreOrderOf('')).toBeNull();
    expect(restoreOrderOf('?restore=')).toBeNull();
    expect(restoreOrderOf('?restore=-1')).toBeNull();
    expect(restoreOrderOf('?restore=2x')).toBeNull();
    expect(restoreOrderOf('?other=2')).toBeNull();
  });
});
