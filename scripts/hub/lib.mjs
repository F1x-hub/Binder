// Общее для hub:sync и hub:check: замок версии хаба, его подпись и файлы клиента.
//
// Хаб обновлений и клиент живут только в F1x-hub/ExtensionHub. Здесь лежат их
// копии из последнего релиза хаба: hub/hub.lock.json, его подпись и клиент.
// Руками они не правятся, только `npm run hub:sync`.

import { createHash, constants, verify } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const hubFolder = join(repoRoot, 'hub');

export const HUB_REPOSITORY = 'F1x-hub/ExtensionHub';
export const HUB_ID = 'extension-hub';
export const PROTOCOL_VERSION = 2;
export const LOCK = 'hub.lock.json';
export const LOCK_SIGNATURE = 'hub.lock.json.sig';
export const PINNED_KEY = 'hub-public.pem';
/** Binder берёт модуль ESM и его типы; сценарий IIFE нужен MovieList. */
export const CLIENT_FILES = ['hub-client.mjs', 'hub-client.d.mts'];
/** Всё, что может лежать в hub/. */
export const HUB_FOLDER_FILES = [PINNED_KEY, LOCK, LOCK_SIGNATURE, ...CLIENT_FILES];

const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const SHA256 = /^[0-9a-f]{64}$/;

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Подпись хаба: RSA-PSS, SHA-256, соль длиной с хэш, base64, над байтами документа. */
export function signatureIsValid(documentBytes, signatureText, publicKeyPem) {
  const signature = Buffer.from(String(signatureText).trim(), 'base64');
  if (signature.length === 0) return false;
  try {
    return verify('sha256', documentBytes, { key: publicKeyPem, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: constants.RSA_PSS_SALTLEN_DIGEST }, signature);
  } catch {
    return false;
  }
}

/** Разбирает замок; бросает, если он не той формы. */
export function parseLock(lockBytes) {
  let lock;
  try {
    lock = JSON.parse(Buffer.from(lockBytes).toString('utf8'));
  } catch {
    throw new Error('hub.lock.json не разбирается как JSON.');
  }
  const problems = [];
  if (typeof lock !== 'object' || lock === null || Array.isArray(lock)) throw new Error('hub.lock.json не объект.');
  if (lock.schemaVersion !== 1) problems.push(`schemaVersion ${lock.schemaVersion}, нужен 1`);
  if (lock.hubId !== HUB_ID) problems.push(`hubId ${lock.hubId}, нужен ${HUB_ID}`);
  if (typeof lock.version !== 'string' || !VERSION.test(lock.version)) problems.push(`версия ${lock.version}`);
  if (lock.protocolVersion !== PROTOCOL_VERSION) problems.push(`protocolVersion ${lock.protocolVersion}, клиент Binder говорит на ${PROTOCOL_VERSION}`);
  if (typeof lock.files !== 'object' || lock.files === null) problems.push('нет files');
  else
    for (const name of CLIENT_FILES) {
      const entry = lock.files[name];
      if (!entry || typeof entry.sha256 !== 'string' || !SHA256.test(entry.sha256) || !Number.isInteger(entry.size) || entry.size <= 0)
        problems.push(`в files нет ${name} с sha256 и size`);
    }
  if (problems.length > 0) throw new Error(`hub.lock.json: ${problems.join('; ')}.`);
  return lock;
}

/** Замок и подпись: что с ними не так. Пусто — всё в порядке. */
export function lockProblems(lockBytes, signatureText, publicKeyPem) {
  if (!signatureIsValid(lockBytes, signatureText, publicKeyPem))
    return ['подпись hub.lock.json не проходит закреплённым ключом hub/hub-public.pem'];
  try {
    parseLock(lockBytes);
    return [];
  } catch (error) {
    return [error.message];
  }
}

/** Файлы клиента в папке против замка. */
export function clientProblems(folder, lock) {
  const problems = [];
  for (const name of CLIENT_FILES) {
    const file = join(folder, name);
    if (!existsSync(file)) {
      problems.push(`нет ${name}`);
      continue;
    }
    const bytes = readFileSync(file);
    const entry = lock.files[name];
    if (bytes.length !== entry.size || sha256(bytes) !== entry.sha256)
      problems.push(`${name} не тот, что в замке хаба ${lock.version} (его правили руками или не довели hub:sync)`);
  }
  return problems;
}

/** Лишнее в hub/: туда попадает только то, что пишет hub:sync, и закреплённый ключ. */
export function folderProblems(folder) {
  if (!existsSync(folder)) return ['нет папки hub/'];
  return readdirSync(folder)
    .filter((name) => !HUB_FOLDER_FILES.includes(name))
    .map((name) => `в hub/ лишний файл ${name}`);
}

const HUB_SOURCE = /(^|\/)(ExtensionHub\.csproj|Hub\.Tests\.csproj|ExtensionHub\.sln[x]?|hub-client\.(mjs|js|d\.mts|d\.ts))$|\.(cs|csproj)$/;

/** Исходники хаба и копии клиента вне hub/ среди путей репозитория. */
export function sourceProblems(paths) {
  return paths
    .map((path) => path.replaceAll('\\', '/'))
    .filter((path) => HUB_SOURCE.test(path) && !(path.startsWith('hub/') && HUB_FOLDER_FILES.includes(path.slice(4))))
    .map((path) => `исходник хаба или копия клиента в репозитории: ${path}`);
}

/** Пути под git: отслеживаемые и новые неигнорируемые. */
export function repositoryPaths(root = repoRoot) {
  const output = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: root, maxBuffer: 64 * 1024 * 1024 });
  return output.toString('utf8').split('\0').filter(Boolean);
}

export function readPinnedKey(folder = hubFolder) {
  const file = join(folder, PINNED_KEY);
  if (!existsSync(file)) throw new Error(`Нет закреплённого ключа хаба ${file}. Его кладут один раз из src/Hub/Keys хаба; hub:sync его не пишет.`);
  return readFileSync(file, 'utf8');
}

/**
 * Всё, что проверяется без сети: подпись замка, файлы клиента, лишнее в hub/, исходники хаба.
 * Возвращает замок, если он разобрался.
 */
export function offlineProblems({ folder = hubFolder, paths = null } = {}) {
  const problems = [...folderProblems(folder)];
  let lock = null;
  const lockFile = join(folder, LOCK);
  const signatureFile = join(folder, LOCK_SIGNATURE);
  if (!existsSync(lockFile) || !existsSync(signatureFile)) problems.push('нет hub/hub.lock.json или его подписи: нужен npm run hub:sync');
  else {
    const lockBytes = readFileSync(lockFile);
    const found = lockProblems(lockBytes, readFileSync(signatureFile, 'utf8'), readPinnedKey(folder));
    problems.push(...found);
    if (found.length === 0) {
      lock = parseLock(lockBytes);
      problems.push(...clientProblems(folder, lock));
    }
  }
  if (paths) problems.push(...sourceProblems(paths));
  return { problems, lock };
}

// ---- последний релиз хаба ----

const ATTEMPTS = 4;

function pause(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function attempt(what, action, { attempts = ATTEMPTS, wait = pause } = {}) {
  let last;
  for (let round = 1; round <= attempts; round += 1) {
    try {
      return await action();
    } catch (error) {
      last = error;
      // 404 — релиза или файла нет: повтор не поможет
      if (error && error.permanent) break;
      if (round < attempts) await wait(1000 * 2 ** (round - 1));
    }
  }
  throw new Error(`${what}: ${last instanceof Error ? last.message : String(last)}`);
}

function httpError(response) {
  const error = new Error(`HTTP ${response.status}`);
  error.permanent = response.status === 404;
  return error;
}

/**
 * Файлы последнего релиза хаба. С токеном (GITHUB_TOKEN в CI) идёт через API GitHub:
 * без него у общих раннеров 60 запросов в час на адрес. Без токена — прямые ссылки релиза.
 */
export async function latestReleaseFiles(names, { token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '', fetchFn = fetch, repository = HUB_REPOSITORY, wait } = {}) {
  const files = {};
  if (token) {
    const headers = { authorization: `Bearer ${token}`, 'x-github-api-version': '2022-11-28', 'user-agent': 'hub-sync' };
    const release = await attempt('последний релиз хаба', async () => {
      const response = await fetchFn(`https://api.github.com/repos/${repository}/releases/latest`, { headers: { ...headers, accept: 'application/vnd.github+json' } });
      if (!response.ok) throw httpError(response);
      return response.json();
    }, { wait });
    for (const name of names) {
      const asset = (release.assets ?? []).find((item) => item.name === name);
      if (!asset) throw new Error(`В релизе хаба ${release.tag_name} нет файла ${name}.`);
      files[name] = await attempt(name, async () => {
        const response = await fetchFn(asset.url, { headers: { ...headers, accept: 'application/octet-stream' } });
        if (!response.ok) throw httpError(response);
        return Buffer.from(await response.arrayBuffer());
      }, { wait });
    }
    return files;
  }
  for (const name of names) {
    files[name] = await attempt(name, async () => {
      const response = await fetchFn(`https://github.com/${repository}/releases/latest/download/${name}`, { headers: { 'user-agent': 'hub-sync' } });
      if (!response.ok) throw httpError(response);
      return Buffer.from(await response.arrayBuffer());
    }, { wait });
  }
  return files;
}

/** Те же файлы из папки собранного релиза хаба (до первой публикации и для проверок). */
export function localReleaseFiles(names, folder) {
  const files = {};
  for (const name of names) {
    const file = join(folder, name);
    if (!existsSync(file)) throw new Error(`В ${folder} нет ${name}.`);
    files[name] = readFileSync(file);
  }
  return files;
}
