import { createHubClient, pageBusyReasons, type BusyReason, type HubClient } from '@/lib/hub-client';
import { HUB_CHANNEL_MARK, HUB_ENABLED, HUB_HOST, HUB_PRODUCT, RELEASES_REPOSITORY } from '@/lib/hub-config';
import { inviteIsWaiting } from '@/lib/pending-invite';
import { blockerReason, heldBlockers } from '@/lib/update-blockers';
import { rememberAppTabs, reopenAppTabs } from '@/lib/update-restore';

/**
 * Страницы отвечают сразу, если у них нет незаписанных изменений Firestore; с ними ждут
 * до 10 секунд (src/lib/update-page.ts). Срок с запасом, иначе такая страница считалась бы молчащей.
 */
const PAGES_ANSWER_WITHIN = 12_000;

/** Проверка релизов раз в 6 часов; разброс и повторы — дело клиента. */
const CHECK_EVERY_MINUTES = 360;

/** Причины service worker (идёт вход, подключается Drive) и всех открытых страниц. */
async function busyReasons(askPages: () => Promise<BusyReason[]>): Promise<BusyReason[]> {
  const reasons = heldBlockers();
  // Код приглашения ждёт конца входа в chrome.storage.session, перезагрузка его сотрёт
  const waiting = await inviteIsWaiting().catch(() => false);
  if (waiting && !reasons.some((reason) => reason.id === 'sign-in')) reasons.push(blockerReason('sign-in'));
  return [...reasons, ...(await askPages())];
}

/**
 * Клиент Extension Hub в service worker. Вызывается синхронно при каждом старте worker:
 * только так браузер будит его по будильникам клиента. В сборке без канала обновлений
 * (dev, локальные build и zip) клиент только читает состояние хаба.
 */
export function startHubClient(): HubClient {
  // Каким каналом собрано: видно в консоли service worker, и по этой же строке релизный скрипт проверяет архив
  console.info('[binder] обновления:', HUB_CHANNEL_MARK);
  const askPages = pageBusyReasons({ timeoutMs: PAGES_ANSWER_WITHIN });
  const hub = createHubClient({
    productId: HUB_PRODUCT,
    hostName: HUB_HOST,
    enabled: HUB_ENABLED,
    busyReasons: () => busyReasons(askPages),
    // Прямо перед chrome.runtime.reload(): вкладка приложения запоминается и закрывается
    beforeReload: rememberAppTabs,
    releasesRepository: RELEASES_REPOSITORY,
    checkIntervalMinutes: CHECK_EVERY_MINUTES,
  });
  hub.attach();
  // После перезагрузки на новую версию вкладка открывается там же
  void reopenAppTabs().catch((error: unknown) => console.warn('[binder] вкладка после обновления', error));
  return hub;
}
