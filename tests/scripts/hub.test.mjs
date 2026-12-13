// Тесты scripts/hub: замок версии хаба, его подпись, файлы клиента, hub:sync и hub:check.
// Запуск: node --test tests/scripts/*.test.mjs (входит в npm test). Сеть не нужна.

import assert from 'node:assert/strict';
import { constants, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkHub } from '../../scripts/hub/check.mjs';
import {
  CLIENT_FILES,
  LOCK,
  LOCK_SIGNATURE,
  PINNED_KEY,
  hubFolder,
  latestReleaseFiles,
  lockProblems,
  offlineProblems,
  parseLock,
  repositoryPaths,
  sha256,
  signatureIsValid,
  sourceProblems,
} from '../../scripts/hub/lib.mjs';
import { syncHub } from '../../scripts/hub/sync.mjs';

const hubKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
const otherKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
const publicPem = hubKey.publicKey.export({ type: 'spki', format: 'pem' });

function signBytes(bytes, key = hubKey) {
  return `${sign('sha256', bytes, { key: key.privateKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: constants.RSA_PSS_SALTLEN_DIGEST }).toString('base64')}\n`;
}

/** Релиз хаба как набор файлов: замок, подпись, клиент. */
function release({ version = '2.0.0', client = 'export const HUB_CLIENT_VERSION = "2.0.0";\n', types = 'export declare const HUB_CLIENT_VERSION: string;\n', change = (lock) => lock, key = hubKey } = {}) {
  const files = { 'hub-client.mjs': Buffer.from(client), 'hub-client.d.mts': Buffer.from(types) };
  const lock = change({
    schemaVersion: 1,
    hubId: 'extension-hub',
    keyId: 'hub-1',
    version,
    protocolVersion: 2,
    publishedAt: '2026-12-13T00:00:00.000Z',
    files: Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, { sha256: sha256(bytes), size: bytes.length }])),
  });
  const lockBytes = Buffer.from(`${JSON.stringify(lock, null, 2)}\n`);
  return { ...files, [LOCK]: lockBytes, [LOCK_SIGNATURE]: Buffer.from(signBytes(lockBytes, key)) };
}

/** Папка hub/ с закреплённым ключом; `files` — что в ней уже лежит. */
function folderWith(files = null) {
  const folder = mkdtempSync(join(tmpdir(), 'binder-hub-'));
  writeFileSync(join(folder, PINNED_KEY), publicPem);
  if (files) for (const [name, bytes] of Object.entries(files)) writeFileSync(join(folder, name), bytes);
  return folder;
}

test('папка hub/ с релизом хаба проходит проверку без сети', () => {
  const { problems, lock } = offlineProblems({ folder: folderWith(release()) });
  assert.deepEqual(problems, []);
  assert.equal(lock.version, '2.0.0');
});

test('настоящая папка hub/ репозитория проходит проверку без сети', () => {
  const { problems, lock } = offlineProblems({ folder: hubFolder, paths: repositoryPaths() });
  assert.deepEqual(problems, []);
  assert.match(lock.version, /^\d+\.\d+\.\d+$/);
});

test('клиент, поправленный руками, не проходит', () => {
  const folder = folderWith(release());
  writeFileSync(join(folder, 'hub-client.mjs'), 'export const HUB_CLIENT_VERSION = "2.0.1";\n');
  const { problems } = offlineProblems({ folder });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /hub-client\.mjs не тот/);
});

test('замок, поправленный руками, не проходит по подписи', () => {
  const files = release();
  files[LOCK] = Buffer.from(files[LOCK].toString('utf8').replace('2.0.0', '2.0.1'));
  const { problems, lock } = offlineProblems({ folder: folderWith(files) });
  assert.equal(lock, null);
  assert.match(problems.join('\n'), /подпись hub\.lock\.json не проходит/);
});

test('замок, подписанный чужим ключом, не проходит', () => {
  const { problems } = offlineProblems({ folder: folderWith(release({ key: otherKey })) });
  assert.match(problems.join('\n'), /подпись hub\.lock\.json не проходит/);
});

test('пустая и испорченная подпись не проходят', () => {
  const bytes = Buffer.from('{}');
  assert.equal(signatureIsValid(bytes, '', publicPem), false);
  assert.equal(signatureIsValid(bytes, 'не base64 !!!', publicPem), false);
  assert.equal(signatureIsValid(bytes, signBytes(bytes), publicPem), true);
  assert.equal(signatureIsValid(bytes, signBytes(bytes), 'не ключ'), false);
});

test('замок другого протокола, другого хаба или без клиента не принимается', () => {
  const broken = [
    (lock) => ({ ...lock, protocolVersion: 3 }),
    (lock) => ({ ...lock, hubId: 'другой-хаб' }),
    (lock) => ({ ...lock, schemaVersion: 2 }),
    (lock) => ({ ...lock, version: '2.0' }),
    (lock) => ({ ...lock, files: { 'hub-client.mjs': lock.files['hub-client.mjs'] } }),
    (lock) => ({ ...lock, files: { ...lock.files, 'hub-client.mjs': { sha256: 'abc', size: 10 } } }),
  ];
  for (const change of broken) {
    const files = release({ change });
    assert.throws(() => parseLock(files[LOCK]));
    assert.equal(lockProblems(files[LOCK], files[LOCK_SIGNATURE].toString('utf8'), publicPem).length, 1);
  }
  assert.throws(() => parseLock(Buffer.from('не json')), /не разбирается/);
  assert.throws(() => parseLock(Buffer.from('[]')), /не объект/);
});

test('лишний файл в hub/ и пропавший замок видны', () => {
  const folder = folderWith(release());
  writeFileSync(join(folder, 'hub-client.js'), '// копия для MovieList\n');
  assert.match(offlineProblems({ folder }).problems.join('\n'), /в hub\/ лишний файл hub-client\.js/);
  assert.match(offlineProblems({ folder: folderWith() }).problems.join('\n'), /нужен npm run hub:sync/);
});

test('без закреплённого ключа проверка падает, а не проходит', () => {
  const folder = mkdtempSync(join(tmpdir(), 'binder-hub-'));
  for (const [name, bytes] of Object.entries(release())) writeFileSync(join(folder, name), bytes);
  assert.throws(() => offlineProblems({ folder }), /Нет закреплённого ключа/);
});

test('исходники хаба и копии клиента вне hub/ находятся', () => {
  const clean = ['hub/hub-client.mjs', 'hub/hub-client.d.mts', 'hub/hub.lock.json', 'src/lib/hub-client.ts', 'src/lib/hub-worker.ts', 'scripts/hub/lib.mjs', 'design/hub/HubPlan.md', 'src/lib/docs.css'];
  assert.deepEqual(sourceProblems(clean), []);
  const dirty = ['src/Hub/Program.cs', 'native/ExtensionHub.csproj', 'src\\lib\\hub-client.mjs', 'hub/hub-client.js', 'public/hub-client.d.ts', 'ExtensionHub.slnx'];
  assert.equal(sourceProblems(dirty).length, dirty.length);
});

test('hub:sync пишет замок, подпись и клиент, ключ не трогает', async () => {
  const folder = folderWith();
  const files = release({ version: '2.1.0' });
  const lock = await syncHub({ folder, files });
  assert.equal(lock.version, '2.1.0');
  for (const name of [LOCK, LOCK_SIGNATURE, ...CLIENT_FILES]) assert.ok(readFileSync(join(folder, name)).equals(files[name]), name);
  assert.equal(readFileSync(join(folder, PINNED_KEY), 'utf8'), publicPem);
  assert.deepEqual(readdirSync(folder).filter((name) => name.endsWith('.new')), []);
  assert.deepEqual(offlineProblems({ folder }).problems, []);
});

test('hub:sync ничего не пишет, если подпись или клиент не сошлись', async () => {
  const before = release({ version: '2.0.0' });
  const cases = [
    release({ version: '2.1.0', key: otherKey }),
    { ...release({ version: '2.1.0' }), 'hub-client.mjs': Buffer.from('подменённый клиент\n') },
    release({ version: '2.1.0', change: (lock) => ({ ...lock, protocolVersion: 3 }) }),
  ];
  for (const files of cases) {
    const folder = folderWith(before);
    await assert.rejects(() => syncHub({ folder, files }), /Релиз хаба не принят/);
    for (const name of Object.keys(before)) assert.ok(readFileSync(join(folder, name)).equals(before[name]), name);
    assert.deepEqual(readdirSync(folder).filter((name) => name.endsWith('.new')), []);
  }
});

test('hub:sync из папки собранного релиза', async () => {
  const from = mkdtempSync(join(tmpdir(), 'binder-hub-release-'));
  const files = release();
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(from, name), bytes);
  const folder = folderWith();
  await syncHub({ folder, from });
  assert.deepEqual(offlineProblems({ folder }).problems, []);
  mkdirSync(join(from, 'пусто'));
  await assert.rejects(() => syncHub({ folder: folderWith(), from: join(from, 'пусто') }), /нет hub\.lock\.json/);
});

test('hub:check: отставший от последнего релиза замок не проходит', async () => {
  const old = release({ version: '2.0.0' });
  const fresh = release({ version: '2.1.0' });
  const folder = folderWith(old);
  assert.deepEqual((await checkHub({ folder, latest: old })).problems, []);
  const { problems } = await checkHub({ folder, latest: fresh });
  assert.equal(problems.length, 2);
  assert.match(problems[0], /не равен файлу последнего релиза хаба: нужен npm run hub:sync/);
  // Без сети сверки с релизом нет
  assert.deepEqual((await checkHub({ folder, offline: true, latest: fresh })).problems, []);
});

test('hub:check: тот же замок с другой подписью не проходит', async () => {
  const files = release();
  const folder = folderWith(files);
  const resigned = { ...files, [LOCK_SIGNATURE]: Buffer.from(signBytes(files[LOCK])) };
  // У RSA-PSS случайная соль: вторая подпись того же замка другая, и обе верные
  assert.notEqual(resigned[LOCK_SIGNATURE].toString(), files[LOCK_SIGNATURE].toString());
  assert.equal((await checkHub({ folder, latest: resigned })).problems.length, 1);
});

function response(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body, arrayBuffer: async () => body };
}

test('последний релиз с токеном идёт через API и повторяет запрос после сбоя', async () => {
  const calls = [];
  let failures = 2;
  const fetchFn = async (url, options) => {
    calls.push([url, options.headers.authorization, options.headers.accept]);
    if (url.endsWith('/releases/latest')) {
      if (failures > 0) {
        failures -= 1;
        return response(502, null);
      }
      return response(200, { tag_name: 'v2.0.0', assets: [{ name: LOCK, url: 'https://api.github.com/assets/1' }] });
    }
    return response(200, new Uint8Array([1, 2, 3]).buffer);
  };
  const files = await latestReleaseFiles([LOCK], { token: 'токен', fetchFn, wait: async () => {} });
  assert.deepEqual([...files[LOCK]], [1, 2, 3]);
  assert.equal(calls.length, 4);
  assert.ok(calls.every(([url, authorization]) => url.startsWith('https://api.github.com/') && authorization === 'Bearer токен'));
  assert.equal(calls[3][2], 'application/octet-stream');
});

test('последний релиз без токена берётся по прямым ссылкам', async () => {
  const urls = [];
  const fetchFn = async (url) => {
    urls.push(url);
    return response(200, new Uint8Array([7]).buffer);
  };
  await latestReleaseFiles([LOCK, LOCK_SIGNATURE], { token: '', fetchFn, wait: async () => {} });
  assert.deepEqual(urls, [
    'https://github.com/F1x-hub/ExtensionHub/releases/latest/download/hub.lock.json',
    'https://github.com/F1x-hub/ExtensionHub/releases/latest/download/hub.lock.json.sig',
  ]);
});

test('сбой сети не пропускает проверку, а роняет её; 404 не повторяется', async () => {
  let calls = 0;
  const down = async () => {
    calls += 1;
    throw new Error('нет сети');
  };
  await assert.rejects(() => latestReleaseFiles([LOCK], { token: '', fetchFn: down, wait: async () => {} }), /нет сети/);
  assert.equal(calls, 4);
  calls = 0;
  const missing = async () => {
    calls += 1;
    return response(404, null);
  };
  await assert.rejects(() => latestReleaseFiles([LOCK], { token: '', fetchFn: missing, wait: async () => {} }), /HTTP 404/);
  assert.equal(calls, 1);
  const noAsset = async () => response(200, { tag_name: 'v2.0.0', assets: [] });
  await assert.rejects(() => latestReleaseFiles([LOCK], { token: 'токен', fetchFn: noAsset, wait: async () => {} }), /нет файла hub\.lock\.json/);
});

test('клиент в hub/ — той версии, что в замке', () => {
  const lock = JSON.parse(readFileSync(join(hubFolder, LOCK), 'utf8'));
  const firstLine = readFileSync(join(hubFolder, 'hub-client.mjs'), 'utf8').split('\n', 1)[0];
  assert.ok(firstLine.includes(`Extension Hub client ${lock.version}.`), firstLine);
  assert.ok(existsSync(join(hubFolder, PINNED_KEY)));
});
