/**
 * Канал обновлений сборки. release задаёт только релизный workflow (WXT_HUB_CHANNEL=release),
 * test — сборка для проверки с тестовым хабом. Без канала (dev, локальные build и zip) клиент
 * только читает состояние хаба и сам ничего не обновляет: MODE тут не годится, он production
 * у любой локальной сборки.
 *
 * Значение вшивает wxt.config.ts (define) из переменной окружения самой сборки, файл .env
 * канал не включает. В тестах его нет — канал «off».
 */
export type HubChannel = 'release' | 'test' | 'off';

declare const __HUB_CHANNEL_MARK__: string | undefined;

/**
 * Метка канала, «hub-channel:release». Остаётся строкой в собранном service worker:
 * по ней релизный скрипт проверяет, каким каналом собран архив (scripts/release/lib.mjs).
 */
export const HUB_CHANNEL_MARK: string = typeof __HUB_CHANNEL_MARK__ === 'string' ? __HUB_CHANNEL_MARK__ : '';

// Имя канала вырезается из метки, а не сравнивается с готовыми строками: в релизной сборке
// не должно остаться ни метки, ни имени хоста тестового канала, как бы ни сжимал код сборщик
const name = HUB_CHANNEL_MARK.slice('hub-channel:'.length);

export const HUB_CHANNEL: HubChannel = name === 'release' || name === 'test' ? name : 'off';

/** Сборка обновляется сама. */
export const HUB_ENABLED = HUB_CHANNEL !== 'off';

export const HUB_PRODUCT = 'binder';

/** Хост native messaging: у тестового хаба свой, чтобы не задеть настоящую установку. */
export const HUB_HOST = 'com.binder.updater' + (HUB_CHANNEL === 'test' ? '.test' : '');

/** Где клиент раз в день узнаёт о новом релизе, пока хаба нет. У тестовой сборки релизов нет. */
export const RELEASES_REPOSITORY = HUB_CHANNEL === 'release' ? 'F1x-hub/Binder' : undefined;

/** Установщик хаба: всегда последний релиз. */
export const HUB_DOWNLOAD_URL = 'https://github.com/F1x-hub/ExtensionHub/releases/latest/download/ExtensionHubSetup.exe';
