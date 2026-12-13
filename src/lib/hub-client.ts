/**
 * Клиент Extension Hub. Сам клиент лежит в hub/ как пришёл из релиза хаба (npm run hub:sync)
 * и руками не правится; остальной код берёт его отсюда.
 */
export {
  HUB_CLIENT_VERSION,
  compareVersions,
  createHubClient,
  pageBusyReasons,
  readHubState,
  reportBusyReasons,
  sendHubCommand,
  watchHubState,
} from '../../hub/hub-client.mjs';
export type {
  BusyReason,
  HubClient,
  HubCommand,
  HubCommandFailed,
  HubCommandResult,
  HubReport,
  HubState,
  HubStatus,
} from '../../hub/hub-client.mjs';
