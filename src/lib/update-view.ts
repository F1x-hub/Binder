import { timeAgo } from '@/lib/format';
import type { HubState } from '@/lib/hub-client';
import { blockersText } from '@/lib/update-blockers';

/**
 * Что раздел «Обновления» и баннер поп-апа говорят человеку. Чистые функции от состояния,
 * которое клиент хаба держит в chrome.storage.local: без React и без chrome.
 */

/**
 * Состояние записано этим же процессом расширения. Сразу после перезагрузки в хранилище ещё лежит
 * состояние прошлой версии (её номер, её «обновлён до …»), пока клиент не перепишет его: такое
 * страница не показывает и ждёт следующего. `running` — версия из манифеста страницы.
 */
export function ofThisVersion<T extends { runningVersion: string }>(state: T | null | undefined, running: string | null): T | null | undefined {
  return state && running !== null && state.runningVersion !== running ? undefined : state;
}

/** ok — всё само; info — к сведению; action — нужно действие человека; problem — сбой. */
export type UpdateTone = 'ok' | 'info' | 'action' | 'problem';

/** Что предлагает главная кнопка раздела. */
export type UpdateAction = 'update' | 'reload' | 'hub-update' | 'hub-download' | null;

export type UpdateStatus = {
  title: string;
  detail: string | null;
  tone: UpdateTone;
  action: UpdateAction;
  /** Подпись главной кнопки */
  actionLabel: string | null;
};

/** Коды, у которых есть объяснение для человека; у остальных показывается сам код. */
const ERRORS: Record<string, string> = {
  HUB_MISSING: 'Extension Hub не установлен.',
  HUB_FORBIDDEN: 'Установленный Extension Hub не знает этот Binder: поставь последнюю версию хаба.',
  HUB_FAILING: 'Extension Hub не отвечает. Открой его и проверь, что он запускается.',
  HUB_OUTDATED: 'Extension Hub устарел: его нужно обновить.',
  HUB_TOO_OLD: 'Extension Hub устарел: его нужно обновить.',
  HUB_UPDATING: 'Extension Hub сейчас обновляется сам. Попробуй через минуту.',
  HUB_BUSY: 'Extension Hub занят другой установкой. Попробуй через минуту.',
  PRODUCT_BUSY: 'Хаб уже обновляет Binder. Попробуй через минуту.',
  UPDATE_IN_PROGRESS: 'Обновление уже идёт.',
  READ_ONLY: 'Это локальная сборка: она только показывает состояние хаба.',
  NOTHING_TO_DO: 'Новой версии нет.',
  NOT_CONNECTED: 'Папка Binder не подключена в Extension Hub.',
  PROOF_UNAVAILABLE: 'Хаб не смог убедиться, что Chrome загрузил Binder из его папки.',
  FOLDER_NOT_LOADED: 'Chrome загрузил Binder не из той папки, которую обновляет хаб.',
  RELOAD_NOT_APPLIED: 'Chrome не подхватил новые файлы. Нажми «Обновить» у Binder на chrome://extensions.',
  FEED_UNAVAILABLE: 'Не получилось узнать о релизах: GitHub не ответил.',
  NETWORK_UNAVAILABLE: 'Нет связи с интернетом.',
  NETWORK_SLOW: 'Связь слишком медленная: загрузка не уложилась в срок.',
  UPDATE_SIGNATURE_INVALID: 'Подпись релиза не сошлась. Хаб ничего не поставил.',
  RELEASE_METADATA_INVALID: 'Описание релиза испорчено. Хаб ничего не поставил.',
  UPDATE_REPLACEMENT_FAILED: 'Хаб не смог заменить файлы и вернул прежнюю версию.',
  ROLLED_BACK: 'Новая версия не запустилась, хаб вернул прежнюю.',
  RECOVERY_REQUIRED: 'Обновление прервалось. Открой Extension Hub: он доведёт его до конца.',
  CONFIRMATION_EXPIRED: 'Chrome не перезапустил Binder вовремя, хаб вернул прежнюю версию.',
  VERSION_SKIPPED: 'Эту версию ты вернул назад в хабе, сама она не ставится.',
  FOLDER_PROTECTED: 'Система не даёт хабу писать в папку Binder.',
  FOLDER_UNAVAILABLE: 'Папка Binder недоступна.',
};

const HUB_RELEASE = 'https://github.com/F1x-hub/ExtensionHub/releases/latest';

/**
 * Где этому компьютеру взять хаб и что сделать с файлом, если это не очевидно. Ответ
 * `runtime.getPlatformInfo()`; пока его нет и там, где хаб не работает, — страница релиза.
 */
export function hubDownload({ os, arch }: { os?: string; arch?: string } = {}): { url: string; hint: string | null } {
  if (os === 'win') return { url: `${HUB_RELEASE}/download/ExtensionHubSetup.exe`, hint: null };
  if (os === 'mac' && arch?.startsWith('arm')) {
    return {
      url: `${HUB_RELEASE}/download/ExtensionHub-mac-arm64.zip`,
      hint: 'Распакуй файл и открой Extension Hub. Если macOS не даст, зайди в «Системные настройки» → «Конфиденциальность и безопасность» и нажми «Всё равно открыть». Потом нажми «Установить хаб» в его окне.',
    };
  }
  return { url: HUB_RELEASE, hint: os === 'mac' ? 'Хаба для Mac с процессором Intel нет.' : null };
}

/** Объяснение ошибки хаба или клиента. Неизвестный код остаётся кодом: по нему ищут в отчёте. */
export function updateErrorText(code: string | null | undefined): string {
  if (!code) return 'Причина неизвестна.';
  return ERRORS[code] ?? `Код ошибки: ${code}.`;
}

/** Что сказать локальной сборке: обновления идут в папку хаба, а браузер грузит другую. */
export const LOCAL_BUILD_DETAIL =
  'Браузер загрузил Binder из папки локальной сборки, а хаб обновляет папку, которую ты подключил в нём. Чтобы обновления ставились сами, загрузи на chrome://extensions папку хаба («Загрузить распакованное»).';

function status(tone: UpdateTone, title: string, detail: string | null = null, action: UpdateAction = null, actionLabel: string | null = null): UpdateStatus {
  return { tone, title, detail, action, actionLabel };
}

function waitingText(state: HubState): string | null {
  return state.waitingFor.length > 0 ? blockersText(state.waitingFor) : null;
}

/** Главная строка раздела «Обновления»: что с версией Binder и что можно сделать. */
export function updateStatus(state: HubState | null, now = Date.now()): UpdateStatus {
  if (!state) return status('info', 'Проверяем обновления…');

  if (state.phase === 'updating') return status('info', `Ставится версия ${state.operation?.version ?? state.latestVersion ?? ''}`.trim() + '…', 'Binder перезапустится сам, когда файлы будут на месте.');

  if (state.phase === 'reload_pending') {
    const waiting = waitingText(state);
    const target = state.diskVersion ? `Версия ${state.diskVersion} уже в папке` : 'Новая версия уже в папке';
    if (!state.enabled) return status('action', target, 'Нажми «Обновить» у Binder на chrome://extensions, чтобы Chrome её подхватил.');
    return status(
      'action',
      target,
      waiting ? `Binder перезапустится сам, когда освободится: ${waiting}.` : 'Binder перезапустится сам в ближайшую минуту.',
      'reload',
      'Перезапустить сейчас',
    );
  }

  if (state.phase === 'needs_hub')
    return status('problem', 'Обновление прервалось', 'Открой Extension Hub: он доведёт установку до конца или вернёт прежнюю версию.');

  if (state.phase === 'failed') {
    const version = state.operation?.version;
    return status(
      'problem',
      version ? `Версия ${version} не поставилась` : 'Обновление не удалось',
      updateErrorText(state.operation?.errorCode ?? state.error?.code),
      state.enabled && state.updateAvailable ? 'update' : null,
      'Попробовать ещё раз',
    );
  }

  switch (state.hub.status) {
    case 'unknown':
      return status('info', 'Проверяем обновления…');
    case 'missing': {
      const release = state.releaseWithoutHub?.version;
      return status(
        'action',
        release ? `Вышла версия ${release}` : 'Binder не обновляется сам',
        release
          ? 'Чтобы она поставилась, нужен Extension Hub: он скачивает релизы и заменяет папку расширения.'
          : 'Обновления ставит Extension Hub: он скачивает релизы и заменяет папку расширения. Сейчас он не установлен.',
        'hub-download',
        'Скачать Extension Hub',
      );
    }
    case 'forbidden':
      return status('action', 'Extension Hub не знает этот Binder', 'Скорее всего, хаб старый. Поставь его последнюю версию поверх.', 'hub-download', 'Скачать Extension Hub');
    case 'failing':
      return status('problem', 'Extension Hub не отвечает', state.error ? updateErrorText(state.error.code) : 'Открой Extension Hub и проверь, что он запускается.');
    case 'outdated':
      return status(
        'action',
        'Extension Hub устарел',
        state.hub.requiredVersion ? `Этой версии Binder нужен хаб ${state.hub.requiredVersion} или новее.` : 'Его нужно обновить, чтобы Binder обновлялся дальше.',
        state.enabled ? 'hub-update' : 'hub-download',
        state.enabled ? 'Обновить хаб' : 'Скачать Extension Hub',
      );
    case 'ok':
      break;
  }

  // Локальная сборка (dev, build, zip) сама не обновляется, даже когда хаб работает: так и пишем
  // главной строкой, а не «Стоит последняя версия» с припиской мелким шрифтом
  if (!state.enabled)
    return status('action', state.updateAvailable && state.latestVersion ? `Вышла версия ${state.latestVersion}` : 'Эта сборка сама не обновляется', LOCAL_BUILD_DETAIL);

  if (!state.connected)
    return status('action', 'Папка Binder не подключена к хабу', 'Открой Extension Hub и подключи папку, из которой Chrome загрузил Binder.');

  if (state.folderMismatch)
    return status(
      'action',
      'Chrome загрузил Binder из другой папки',
      'Хаб обновляет одну папку, а этот браузер работает с другой. Путь к ней написан в карточке Binder на chrome://extensions: подключи в хабе её.',
    );

  if (state.updateAvailable && state.latestVersion) {
    const title = `Доступна версия ${state.latestVersion}`;
    const waiting = waitingText(state);
    const detail =
      state.skippedVersion === state.latestVersion
        ? 'Ты вернул прежнюю версию в хабе, поэтому эта сама не ставится.'
        : waiting
          ? `Поставится сама, когда Binder освободится: ${waiting}.`
          : state.autoUpdate
            ? 'Поставится сама в ближайшие минуты.'
            : null;
    return status('action', title, detail, 'update', 'Обновить');
  }

  if (!state.bindingVerified && state.enabled)
    return status('info', 'Хаб ещё не проверил папку Binder', 'Нажми «Обновить» у Binder на chrome://extensions: после этого обновления пойдут сами.');

  const checked = state.checkedAt ? `Проверено ${timeAgo(state.checkedAt, now)}` : null;
  const stale = state.feedStale ? 'GitHub не ответил, сведения прошлые' : null;
  return status('ok', 'Стоит последняя версия', [checked, stale].filter(Boolean).join('. ') || null);
}

/** Строка про сам хаб: «Extension Hub 2.0.0 работает». */
export function hubLine(state: HubState | null): string {
  if (!state) return 'Extension Hub: проверяем…';
  const { hub } = state;
  const running = hub.update && ['queued', 'downloading', 'replacing', 'verifying'].includes(hub.update.status);
  if (running) return `Extension Hub обновляется${hub.update?.version ? ` до ${hub.update.version}` : ''}…`;
  switch (hub.status) {
    case 'unknown':
      return 'Extension Hub: проверяем…';
    case 'missing':
      return 'Extension Hub не установлен';
    case 'forbidden':
      return 'Extension Hub установлен, но этот Binder ему не знаком';
    case 'failing':
      return 'Extension Hub не отвечает';
    case 'outdated':
      return `Extension Hub${hub.version ? ` ${hub.version}` : ''} устарел${hub.requiredVersion ? `, нужен ${hub.requiredVersion}` : ''}`;
    case 'ok':
      return `Extension Hub${hub.version ? ` ${hub.version}` : ''} работает${hub.updateAvailable && hub.latestVersion ? `, вышел ${hub.latestVersion}` : ''}`;
  }
}

/** Хаб можно обновить кнопкой: он отвечает, и у него вышла новая версия. */
export function hubCanUpdate(state: HubState | null): boolean {
  return Boolean(state && state.enabled && state.hub.status === 'ok' && state.hub.updateAvailable && !state.hub.update);
}

// ---- баннер поп-апа ----

/** Баннер «хаба нет» после закрытия молчит столько. */
export const HUB_BANNER_PAUSE = 30 * 24 * 60 * 60_000;

export type UpdateBanner =
  /** Один раз после обновления */
  | { kind: 'updated'; text: string; dismiss: 'last-update' }
  /** Нужно действие: ведёт в настройки */
  | { kind: 'action' | 'problem'; text: string; dismiss: 'hub-missing' | null };

/**
 * Баннер на главной поп-апа. Только когда нужно действие человека (хаба нет, Chrome грузит
 * другую папку, сбой требует помощи) и один раз после обновления. `hiddenUntil` — до какого
 * времени закрыт баннер «хаба нет».
 */
export function updateBanner(state: HubState | null, hiddenUntil: number, now = Date.now()): UpdateBanner | null {
  if (!state) return null;
  if (state.lastUpdate) return { kind: 'updated', text: `Binder обновлён до ${state.lastUpdate.version}`, dismiss: 'last-update' };
  // Локальная сборка сама не обновляется: звать к хабу незачем
  if (!state.enabled) return null;
  // Сбой, который сам не пройдёт. Обычную неудачу (нет сети, GitHub молчит) клиент повторит сам, о ней баннера нет
  if (state.phase === 'needs_hub' || state.operation?.status === 'recovery_required')
    return { kind: 'problem', text: 'Обновление прервалось: открой Extension Hub', dismiss: null };
  if (state.error?.code === 'RELOAD_NOT_APPLIED')
    return { kind: 'problem', text: 'Chrome не подхватил новую версию: нажми «Обновить» у Binder на chrome://extensions', dismiss: null };
  if (state.hub.status === 'missing')
    return now < hiddenUntil ? null : { kind: 'action', text: 'Binder не обновляется сам: нужен Extension Hub', dismiss: 'hub-missing' };
  if (state.hub.status === 'forbidden' || state.hub.status === 'outdated') return { kind: 'action', text: 'Extension Hub устарел: обнови его', dismiss: null };
  if (state.hub.status !== 'ok') return null;
  if (!state.connected) return { kind: 'action', text: 'Папка Binder не подключена к Extension Hub', dismiss: null };
  if (state.folderMismatch) return { kind: 'action', text: 'Chrome загрузил Binder из другой папки, не из той, что обновляет хаб', dismiss: null };
  return null;
}
