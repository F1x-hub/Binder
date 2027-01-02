import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { sendHubCommand, type BusyReason, type HubState } from '@/lib/hub-client';
import { inExtension } from '@/lib/tabs';
import { blockersText } from '@/lib/update-blockers';
import { hubCanUpdate, hubDownload, hubLine, updateErrorText, updateStatus, type UpdateAction } from '@/lib/update-view';
import { useHubState } from '@/lib/useHubState';
import { Button } from '@/ui/Button';
import { cx } from '@/ui/cx';
import styles from './Updates.module.css';

type Props = { labelledBy: string; compact?: boolean };

/** Что сейчас делает раздел по нажатию. */
type Running = 'check' | 'act' | 'hub' | 'report' | null;

function runningVersion(state: HubState | null | undefined): string {
  if (state) return state.runningVersion;
  return inExtension() ? browser.runtime.getManifest().version : '';
}

/**
 * «Обновления»: версия Binder, что с Extension Hub, «Проверить», «Обновить», автообновление,
 * «Скачать хаб» и «Скопировать отчёт». Состояние ведёт клиент хаба в service worker
 * (src/lib/hub-worker.ts), раздел его показывает и шлёт клиенту команды.
 */
export function UpdatesField({ labelledBy, compact = false }: Props) {
  const state = useHubState();
  const [running, setRunning] = useState<Running>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  /** Страницы заняты: спрашиваем, обновлять ли всё равно */
  const [blocked, setBlocked] = useState<{ action: 'update' | 'reload'; reasons: BusyReason[] } | null>(null);

  const [download, setDownload] = useState(() => hubDownload());
  useEffect(() => {
    if (inExtension()) void browser.runtime.getPlatformInfo().then((info) => setDownload(hubDownload(info)));
  }, []);

  const known = state ?? null;
  const view = updateStatus(known);
  const version = runningVersion(state);
  const enabled = known?.enabled === true;

  const say = (text: string | null, problem: string | null = null) => {
    setMessage(text);
    setFailure(problem);
  };

  /** Команда клиенту; занятые страницы — не ошибка, а вопрос человеку. */
  const command = async (kind: Exclude<Running, null>, action: 'check' | 'update' | 'reload' | 'updateHub', force = false) => {
    setRunning(kind);
    say(null);
    setBlocked(null);
    try {
      const result = await sendHubCommand(action === 'update' || action === 'reload' ? { command: action, force } : { command: action });
      if ('report' in result || result.ok) {
        if (action === 'check') say('Проверено.');
        return;
      }
      if (result.code === 'BUSY' && (action === 'update' || action === 'reload')) setBlocked({ action, reasons: result.reasons ?? [] });
      else if (result.code === 'NOTHING_TO_DO' && action === 'check') say('Проверено.');
      // «Хаба нет» после проверки уже написано в панели над кнопками: второй раз не повторяем
      else if (result.code === 'HUB_MISSING' && action === 'check') say(null);
      else say(null, updateErrorText(result.code));
    } catch {
      say(null, 'Binder не ответил. Закрой это окно и открой снова.');
    } finally {
      setRunning(null);
    }
  };

  const act = (action: UpdateAction) => {
    if (action === 'update' || action === 'reload') void command('act', action);
    else if (action === 'hub-update') void command('hub', 'updateHub');
  };

  const setAuto = async (value: boolean) => {
    say(null);
    try {
      await sendHubCommand({ command: 'setAutoUpdate', value });
    } catch {
      say(null, 'Не получилось сохранить настройку.');
    }
  };

  const copyReport = async () => {
    setRunning('report');
    say(null);
    try {
      const result = await sendHubCommand({ command: 'report' });
      if (!('report' in result)) throw new Error('no report');
      await navigator.clipboard.writeText(result.report);
      say('Отчёт скопирован. В нём версии, состояние хаба и журнал обновлений, без ключей.');
    } catch {
      say(null, 'Не получилось скопировать отчёт.');
    } finally {
      setRunning(null);
    }
  };

  const busy = running !== null;
  const notes = known?.updateAvailable && known.notes ? known.notes.trim() : '';

  return (
    <div className={cx(styles.field, compact && styles.compact)} role="group" aria-labelledby={labelledBy}>
      <div className={styles.versions}>
        <span className={styles.version}>{version ? `Binder ${version}` : 'Binder'}</span>
        <span className={styles.hub}>{hubLine(known)}</span>
      </div>

      <div className={styles.status} data-tone={view.tone} role="status">
        <p className={styles.statusTitle}>{view.title}</p>
        {view.detail && <p className={styles.statusDetail}>{view.detail}</p>}
        {notes && (
          <details className={styles.notes}>
            <summary>Что нового</summary>
            <p>{notes}</p>
          </details>
        )}
      </div>

      {blocked && (
        <div className={styles.blocked} role="alert">
          <p>
            {blocked.reasons.length > 0 ? `Сейчас Binder занят: ${blockersText(blocked.reasons)}.` : 'Сейчас Binder занят.'} Перезапуск это
            прервёт.
          </p>
          <div className={styles.blockedActions}>
            <Button className={styles.action} disabled={busy} onClick={() => void command('act', blocked.action, true)}>
              Обновить всё равно
            </Button>
            <Button variant="link" disabled={busy} onClick={() => setBlocked(null)}>
              Подождать
            </Button>
          </div>
        </div>
      )}

      <div className={styles.actions}>
        {view.action === 'hub-download' ? (
          <a className={styles.download} href={download.url} target="_blank" rel="noreferrer">
            {view.actionLabel}
          </a>
        ) : (
          view.action &&
          !blocked && (
            <Button className={styles.action} disabled={busy} onClick={() => act(view.action)}>
              {running === 'act' || (running === 'hub' && view.action === 'hub-update') ? 'Запускаем…' : view.actionLabel}
            </Button>
          )
        )}
        <Button variant="link" disabled={busy || state === undefined} onClick={() => void command('check', 'check')}>
          {running === 'check' ? 'Проверяем…' : 'Проверить'}
        </Button>
        {hubCanUpdate(known) && view.action !== 'hub-update' && (
          <Button variant="link" disabled={busy} onClick={() => void command('hub', 'updateHub')}>
            {running === 'hub' ? 'Запускаем…' : 'Обновить хаб'}
          </Button>
        )}
        <Button variant="link" disabled={busy || state === undefined} onClick={() => void copyReport()}>
          Скопировать отчёт
        </Button>
      </div>

      {view.action === 'hub-download' && download.hint && <p className={styles.message}>{download.hint}</p>}
      {message && (
        <p className={styles.message} role="status">
          {message}
        </p>
      )}
      {failure && (
        <p className={styles.failure} role="alert">
          {failure}
        </p>
      )}

      {/* У локальной сборки переключателя нет: что она не обновляется, говорит главная строка */}
      {enabled && (
        <label className={styles.auto}>
          <input type="checkbox" checked={known?.autoUpdate === true} onChange={(event) => void setAuto(event.target.checked)} />
          <span>Обновлять автоматически</span>
        </label>
      )}
    </div>
  );
}
