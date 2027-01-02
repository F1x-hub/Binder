import { describe, expect, it } from 'vitest';
import type { HubState } from '@/lib/hub-client';
import { HUB_BANNER_PAUSE, hubCanUpdate, hubDownload, hubLine, ofThisVersion, updateBanner, updateErrorText, updateStatus, LOCAL_BUILD_DETAIL } from '@/lib/update-view';

const NOW = Date.UTC(2026, 11, 13, 12, 0);

/** Спокойное состояние релизной сборки: хаб отвечает, папка подключена, версия последняя. */
function state(change: Partial<HubState> = {}, hub: Partial<HubState['hub']> = {}): HubState {
  return {
    schema: 1,
    productId: 'binder',
    clientVersion: '2.0.0',
    runningVersion: '0.2.0',
    enabled: true,
    autoUpdate: true,
    hub: { status: 'ok', version: '2.0.0', latestVersion: '2.0.0', updateAvailable: false, requiredVersion: null, feedError: null, update: null, ...hub },
    connected: true,
    bindingVerified: true,
    folderMismatch: false,
    installedVersion: '0.2.0',
    diskVersion: '0.2.0',
    latestVersion: '0.2.0',
    updateAvailable: false,
    skippedVersion: null,
    notes: null,
    publishedAt: null,
    size: null,
    feedStale: false,
    feedError: null,
    checkedAt: NOW - 10 * 60_000,
    operation: null,
    components: {},
    phase: 'idle',
    waitingFor: [],
    lastUpdate: null,
    releaseWithoutHub: null,
    error: null,
    updatedAt: NOW,
    ...change,
  };
}

const operation = (change: Partial<NonNullable<HubState['operation']>> = {}): NonNullable<HubState['operation']> => ({
  operationId: 'op-1',
  status: 'failed',
  version: '0.3.0',
  errorCode: null,
  previousVersion: '0.2.0',
  canRollback: false,
  rollbackVersion: null,
  ...change,
});

describe('строка раздела «Обновления»', () => {
  it('пока состояния нет — «Проверяем»', () => {
    expect(updateStatus(null, NOW)).toMatchObject({ tone: 'info', title: 'Проверяем обновления…', action: null });
    expect(updateStatus(state({}, { status: 'unknown' }), NOW).title).toBe('Проверяем обновления…');
  });

  it('последняя версия: когда проверено и что сведения прошлые', () => {
    // Между числом и словом у timeAgo неразрывный пробел
    expect(updateStatus(state(), NOW)).toEqual({ tone: 'ok', title: 'Стоит последняя версия', detail: expect.stringMatching(/^Проверено 10\sминут назад$/), action: null, actionLabel: null });
    expect(updateStatus(state({ feedStale: true }), NOW).detail).toMatch(/^Проверено 10\sминут назад\. GitHub не ответил, сведения прошлые$/);
    expect(updateStatus(state({ checkedAt: null }), NOW).detail).toBeNull();
  });

  it('вышла версия: ставится сама, ждёт занятую страницу или ждёт кнопку', () => {
    const available = { updateAvailable: true, latestVersion: '0.3.0' };
    expect(updateStatus(state(available), NOW)).toMatchObject({ tone: 'action', title: 'Доступна версия 0.3.0', detail: 'Поставится сама в ближайшие минуты.', action: 'update', actionLabel: 'Обновить' });
    expect(updateStatus(state({ ...available, autoUpdate: false }), NOW).detail).toBeNull();
    expect(updateStatus(state({ ...available, waitingFor: [{ id: 'scan' }, { id: 'battle' }] }), NOW).detail).toBe(
      'Поставится сама, когда Binder освободится: в сканере есть карты, которые ещё не добавлены в альбом; идёт партия.',
    );
    expect(updateStatus(state({ ...available, skippedVersion: '0.3.0' }), NOW).detail).toBe('Ты вернул прежнюю версию в хабе, поэтому эта сама не ставится.');
  });

  it('локальная сборка видит новую версию, но кнопки у неё нет', () => {
    expect(updateStatus(state({ enabled: false, updateAvailable: true, latestVersion: '0.3.0' }), NOW)).toMatchObject({ tone: 'action', title: 'Вышла версия 0.3.0', action: null, detail: LOCAL_BUILD_DETAIL });
    // Хаб работает, а сборка локальная: главной строкой, а не «Стоит последняя версия»
    expect(updateStatus(state({ enabled: false }), NOW)).toMatchObject({ tone: 'action', title: 'Эта сборка сама не обновляется', action: null, detail: LOCAL_BUILD_DETAIL });
  });

  it('идёт установка', () => {
    expect(updateStatus(state({ phase: 'updating', operation: operation({ status: 'downloading' }) }), NOW)).toMatchObject({ tone: 'info', title: 'Ставится версия 0.3.0…', action: null });
  });

  it('файлы уже в папке: перезапуск сам, с причиной ожидания, или руками в локальной сборке', () => {
    const pending = { phase: 'reload_pending' as const, diskVersion: '0.3.0' };
    expect(updateStatus(state(pending), NOW)).toMatchObject({ title: 'Версия 0.3.0 уже в папке', detail: 'Binder перезапустится сам в ближайшую минуту.', action: 'reload', actionLabel: 'Перезапустить сейчас' });
    expect(updateStatus(state({ ...pending, waitingFor: [{ id: 'unsaved-writes' }] }), NOW).detail).toBe('Binder перезапустится сам, когда освободится: изменения ещё не записаны в облако.');
    expect(updateStatus(state({ ...pending, enabled: false }), NOW)).toMatchObject({ action: null, detail: 'Нажми «Обновить» у Binder на chrome://extensions, чтобы Chrome её подхватил.' });
  });

  it('сбой: причина словами, повтор — только если версия ещё доступна', () => {
    const failed = { phase: 'failed' as const, operation: operation({ errorCode: 'UPDATE_SIGNATURE_INVALID' }) };
    expect(updateStatus(state({ ...failed, updateAvailable: true, latestVersion: '0.3.0' }), NOW)).toMatchObject({
      tone: 'problem',
      title: 'Версия 0.3.0 не поставилась',
      detail: 'Подпись релиза не сошлась. Хаб ничего не поставил.',
      action: 'update',
      actionLabel: 'Попробовать ещё раз',
    });
    expect(updateStatus(state(failed), NOW).action).toBeNull();
    expect(updateStatus(state({ phase: 'needs_hub' }), NOW)).toMatchObject({ tone: 'problem', title: 'Обновление прервалось', action: null });
  });

  it('хаба нет: ссылка на установщик, с версией релиза, если она известна', () => {
    expect(updateStatus(state({}, { status: 'missing', version: null }), NOW)).toMatchObject({ tone: 'action', title: 'Binder не обновляется сам', action: 'hub-download', actionLabel: 'Скачать Extension Hub' });
    expect(updateStatus(state({ releaseWithoutHub: { version: '0.3.0', checkedAt: NOW } }, { status: 'missing' }), NOW).title).toBe('Вышла версия 0.3.0');
  });

  it('хаб чужой, молчит или устарел', () => {
    expect(updateStatus(state({}, { status: 'forbidden' }), NOW)).toMatchObject({ title: 'Extension Hub не знает этот Binder', action: 'hub-download' });
    expect(updateStatus(state({}, { status: 'failing' }), NOW)).toMatchObject({ tone: 'problem', title: 'Extension Hub не отвечает', action: null });
    expect(updateStatus(state({}, { status: 'outdated', requiredVersion: '2.1.0' }), NOW)).toMatchObject({ detail: 'Этой версии Binder нужен хаб 2.1.0 или новее.', action: 'hub-update', actionLabel: 'Обновить хаб' });
    expect(updateStatus(state({ enabled: false }, { status: 'outdated' }), NOW).action).toBe('hub-download');
  });

  it('папка не подключена, чужая или ещё не проверена', () => {
    expect(updateStatus(state({ connected: false }), NOW)).toMatchObject({ tone: 'action', title: 'Папка Binder не подключена к хабу', action: null });
    expect(updateStatus(state({ folderMismatch: true }), NOW).title).toBe('Chrome загрузил Binder из другой папки');
    expect(updateStatus(state({ bindingVerified: false }), NOW).title).toBe('Хаб ещё не проверил папку Binder');
    // Локальная сборка папку не подтверждает: ей говорят, что она сама не обновляется
    expect(updateStatus(state({ bindingVerified: false, enabled: false }), NOW).title).toBe('Эта сборка сама не обновляется');
  });

  it('сбой важнее состояния хаба, состояние хаба важнее новой версии', () => {
    expect(updateStatus(state({ phase: 'needs_hub', updateAvailable: true, latestVersion: '0.3.0' }, { status: 'missing' }), NOW).title).toBe('Обновление прервалось');
    expect(updateStatus(state({ updateAvailable: true, latestVersion: '0.3.0', connected: false }), NOW).title).toBe('Папка Binder не подключена к хабу');
  });
});

describe('состояние прошлой версии', () => {
  it('сразу после перезагрузки страница не показывает состояние, записанное прошлым процессом', () => {
    const stale = state({ runningVersion: '0.2.1', lastUpdate: { version: '0.2.1', previousVersion: '0.2.0', at: NOW } });
    expect(ofThisVersion(stale, '0.2.2')).toBeUndefined();
    expect(ofThisVersion(stale, '0.2.1')).toBe(stale);
    expect(ofThisVersion(null, '0.2.2')).toBeNull();
    expect(ofThisVersion(undefined, '0.2.2')).toBeUndefined();
    // Вне расширения версии страницы нет: состояние берётся как есть
    expect(ofThisVersion(stale, null)).toBe(stale);
  });
});

describe('ошибки словами', () => {
  it('известный код объясняется, неизвестный остаётся кодом', () => {
    expect(updateErrorText('NETWORK_UNAVAILABLE')).toBe('Нет связи с интернетом.');
    expect(updateErrorText('SOMETHING_NEW')).toBe('Код ошибки: SOMETHING_NEW.');
    expect(updateErrorText(null)).toBe('Причина неизвестна.');
  });
});

describe('строка про хаб', () => {
  it('версия и состояние', () => {
    expect(hubLine(null)).toBe('Extension Hub: проверяем…');
    expect(hubLine(state())).toBe('Extension Hub 2.0.0 работает');
    expect(hubLine(state({}, { updateAvailable: true, latestVersion: '2.1.0' }))).toBe('Extension Hub 2.0.0 работает, вышел 2.1.0');
    expect(hubLine(state({}, { status: 'missing', version: null }))).toBe('Extension Hub не установлен');
    expect(hubLine(state({}, { status: 'outdated', version: '1.2.2', requiredVersion: '2.0.0' }))).toBe('Extension Hub 1.2.2 устарел, нужен 2.0.0');
    expect(hubLine(state({}, { update: { operationId: 'h', status: 'downloading', version: '2.1.0', errorCode: null } }))).toBe('Extension Hub обновляется до 2.1.0…');
    // Законченное обновление хаба строку не занимает
    expect(hubLine(state({}, { update: { operationId: 'h', status: 'succeeded', version: '2.0.0', errorCode: null } }))).toBe('Extension Hub 2.0.0 работает');
  });

  it('кнопка «Обновить хаб» — только когда он отвечает, вышла версия и он не обновляется', () => {
    const fresh = { updateAvailable: true, latestVersion: '2.1.0' };
    expect(hubCanUpdate(state({}, fresh))).toBe(true);
    expect(hubCanUpdate(state({ enabled: false }, fresh))).toBe(false);
    expect(hubCanUpdate(state({}, { ...fresh, status: 'failing' }))).toBe(false);
    expect(hubCanUpdate(state({}, { ...fresh, update: { operationId: 'h', status: 'queued', version: '2.1.0', errorCode: null } }))).toBe(false);
    expect(hubCanUpdate(state())).toBe(false);
    expect(hubCanUpdate(null)).toBe(false);
  });
});

describe('баннер поп-апа', () => {
  it('когда всё само — баннера нет', () => {
    expect(updateBanner(null, 0, NOW)).toBeNull();
    expect(updateBanner(state(), 0, NOW)).toBeNull();
    expect(updateBanner(state({ updateAvailable: true, latestVersion: '0.3.0' }), 0, NOW)).toBeNull();
    expect(updateBanner(state({ phase: 'updating' }), 0, NOW)).toBeNull();
    expect(updateBanner(state({ phase: 'reload_pending' }), 0, NOW)).toBeNull();
    expect(updateBanner(state({}, { status: 'unknown' }), 0, NOW)).toBeNull();
    expect(updateBanner(state({}, { status: 'failing' }), 0, NOW)).toBeNull();
  });

  it('обычная неудача без баннера: клиент повторит сам', () => {
    expect(updateBanner(state({ phase: 'failed', operation: operation({ errorCode: 'NETWORK_UNAVAILABLE' }) }), 0, NOW)).toBeNull();
  });

  it('один раз после обновления, и в локальной сборке тоже', () => {
    const updated = { lastUpdate: { version: '0.3.0', previousVersion: '0.2.0', at: NOW } };
    expect(updateBanner(state(updated), 0, NOW)).toEqual({ kind: 'updated', text: 'Binder обновлён до 0.3.0', dismiss: 'last-update' });
    expect(updateBanner(state({ ...updated, enabled: false }), 0, NOW)?.kind).toBe('updated');
  });

  it('хаба нет: баннер закрывается и молчит 30 дней', () => {
    const missing = state({}, { status: 'missing', version: null });
    expect(updateBanner(missing, 0, NOW)).toEqual({ kind: 'action', text: 'Binder не обновляется сам: нужен Extension Hub', dismiss: 'hub-missing' });
    expect(updateBanner(missing, NOW + HUB_BANNER_PAUSE, NOW)).toBeNull();
    expect(updateBanner(missing, NOW + HUB_BANNER_PAUSE, NOW + HUB_BANNER_PAUSE)).not.toBeNull();
  });

  it('локальная сборка к хабу не зовёт', () => {
    expect(updateBanner(state({ enabled: false }, { status: 'missing' }), 0, NOW)).toBeNull();
    expect(updateBanner(state({ enabled: false, connected: false }), 0, NOW)).toBeNull();
  });

  it('нужно действие: прерванное обновление, не подхваченные файлы, старый хаб, папка', () => {
    expect(updateBanner(state({ phase: 'needs_hub' }), 0, NOW)).toMatchObject({ kind: 'problem', dismiss: null });
    expect(updateBanner(state({ phase: 'failed', operation: operation({ status: 'recovery_required' }) }), 0, NOW)?.kind).toBe('problem');
    expect(updateBanner(state({ error: { action: 'reload', code: 'RELOAD_NOT_APPLIED', message: '', at: NOW } }), 0, NOW)?.text).toContain('chrome://extensions');
    expect(updateBanner(state({}, { status: 'outdated' }), 0, NOW)?.text).toBe('Extension Hub устарел: обнови его');
    expect(updateBanner(state({}, { status: 'forbidden' }), 0, NOW)?.kind).toBe('action');
    expect(updateBanner(state({ connected: false }), 0, NOW)?.text).toBe('Папка Binder не подключена к Extension Hub');
    expect(updateBanner(state({ folderMismatch: true }), 0, NOW)?.kind).toBe('action');
  });
});

describe('hubDownload: какой файл хаба нужен компьютеру', () => {
  const release = 'https://github.com/F1x-hub/ExtensionHub/releases/latest';

  it('у Windows и Mac с процессором Apple свой файл', () => {
    expect(hubDownload({ os: 'win', arch: 'x86-64' })).toEqual({ url: `${release}/download/ExtensionHubSetup.exe`, hint: null });
    const mac = hubDownload({ os: 'mac', arch: 'arm64' });
    expect(mac.url).toBe(`${release}/download/ExtensionHub-mac-arm64.zip`);
    expect(mac.hint).toContain('Всё равно открыть');
    expect(hubDownload({ os: 'mac', arch: 'arm' })).toEqual(mac);
  });

  it('где хаб не работает, ведёт на страницу релиза', () => {
    expect(hubDownload()).toEqual({ url: release, hint: null });
    expect(hubDownload({ os: 'linux', arch: 'x86-64' }).url).toBe(release);
    expect(hubDownload({ os: 'mac', arch: 'x86-64' })).toMatchObject({ url: release, hint: expect.stringContaining('Intel') });
  });
});
