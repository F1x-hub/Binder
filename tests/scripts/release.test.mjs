// Тесты scripts/release: архив релиза, метка, поиск секретов, update.json и подпись.
// Запуск: node --test tests/scripts/*.test.mjs (входит в npm test). Сеть не нужна.

import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import {
  CHANNEL_MARK,
  EXTENSION_ID,
  FEED,
  FEED_SIGNATURE,
  KEY_ID,
  RELEASE_MARK,
  TEST_CHANNEL_WORDS,
  archiveName,
  archiveProblems,
  buildProblems,
  compareVersions,
  documentText,
  extensionIdOf,
  feedOf,
  feedProblems,
  filesOf,
  isPacked,
  isPairOf,
  isStableVersion,
  publicKeyFile,
  readArguments,
  readEntries,
  releaseProblems,
  repoRoot,
  secretFindings,
  sha256,
  signText,
  unzip,
  verifyText,
  zip,
} from '../../scripts/release/lib.mjs';
import { makeFeed, minHubVersion } from '../../scripts/release/make-feed.mjs';
import { mirrorDifferences, mirrorRefusal, releaseIn, writeMirror } from '../../scripts/release/mirror.mjs';
import { pack } from '../../scripts/release/pack.mjs';
import { signRelease } from '../../scripts/release/sign.mjs';

const VERSION = '0.2.0';

// Ключи манифеста — из wxt.config.ts: релизный и тестового канала хаба
const manifestKeys = [...readFileSync(join(repoRoot, 'wxt.config.ts'), 'utf8').matchAll(/'(MIIBIjANBgkq[A-Za-z0-9+/=]+)'/g)].map((match) => match[1]);
const releaseKey = manifestKeys.find((key) => extensionIdOf(key) === EXTENSION_ID);
const testKey = manifestKeys.find((key) => extensionIdOf(key) !== EXTENSION_ID);

const signing = generateKeyPairSync('rsa', { modulusLength: 2048 });
const privatePem = signing.privateKey.export({ type: 'pkcs8', format: 'pem' });
const publicPem = signing.publicKey.export({ type: 'spki', format: 'pem' });
const strangerPem = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });

function manifest(change = {}) {
  return { manifest_version: 3, name: 'Binder', version: VERSION, key: releaseKey, permissions: ['storage', 'identity', 'nativeMessaging', 'alarms'], ...change };
}

/** Сборка как записи [имя, байты]: то, что лежит в .output/chrome-mv3 после релизной сборки. */
function build({ manifestChange = {}, background = `console.info("[binder] обновления:","${CHANNEL_MARK}");const project="binder-54fb1";`, extra = {} } = {}) {
  const files = {
    'manifest.json': JSON.stringify(manifest(manifestChange)),
    'background.js': background,
    'popup.html': '<!doctype html><title>Binder</title>',
    'chunks/app-abc.js': 'const style="mask-image:url(x)";',
    'assets/app.css': '.a{-webkit-mask-image:none}',
    'icon/128.png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]),
    ...extra,
  };
  return Object.entries(files).map(([name, content]) => [name, Buffer.from(content)]);
}

function withMark(entries, version = VERSION) {
  return [...entries, [RELEASE_MARK, Buffer.from(`${JSON.stringify({ productId: 'binder', version }, null, 2)}\n`)]];
}

function folderOf(entries) {
  const folder = mkdtempSync(join(tmpdir(), 'binder-build-'));
  for (const [name, bytes] of entries) {
    const file = join(folder, ...name.split('/'));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
  }
  return folder;
}

function emptyFolder() {
  return mkdtempSync(join(tmpdir(), 'binder-release-'));
}

test('ключ манифеста в wxt.config.ts даёт ID Binder, тестовый — ID тестового канала', () => {
  assert.equal(manifestKeys.length, 2);
  assert.equal(extensionIdOf(releaseKey), 'gjbcclblodnhenbfjgfbbjhdmmmpenfh');
  assert.equal(extensionIdOf(testKey), 'bheapicpgfeplgbnegngjchaipihndch');
  assert.ok(TEST_CHANNEL_WORDS.includes(extensionIdOf(testKey)));
});

test('версии: только X.Y.Z, сравнение по числам', () => {
  for (const good of ['0.2.0', '1.0.0', '10.20.30']) assert.ok(isStableVersion(good), good);
  for (const bad of ['0.2', '0.2.0-beta', 'v0.2.0', '01.2.0', '0.2.0.1', '', null, 2]) assert.ok(!isStableVersion(bad), String(bad));
  assert.ok(compareVersions('0.10.0', '0.9.9') > 0);
  assert.ok(compareVersions('0.2.0', '0.2.1') < 0);
  assert.equal(compareVersions('1.2.3', '1.2.3'), 0);
  assert.equal(archiveName('0.2.0'), 'Binder-extension-0.2.0.zip');
});

test('архив читается обратно байт в байт', () => {
  const entries = build({ extra: { 'пустой.txt': '', 'chunks/большой.js': 'x'.repeat(200_000), 'двоичный.bin': Buffer.from(Array.from({ length: 4096 }, (_, index) => (index * 37) % 256)) } });
  const files = unzip(zip(entries));
  assert.equal(files.size, entries.length);
  for (const [name, bytes] of entries) assert.ok(files.get(name).equals(bytes), name);
});

test('одна сборка даёт один архив, в каком бы порядке ни шли файлы', () => {
  const entries = build();
  const first = zip(entries);
  assert.ok(first.equals(zip([...entries].reverse())));
  assert.ok(first.equals(zip(entries)));
  const names = [...unzip(first).keys()];
  assert.deepEqual(names, [...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
  // Время у всех записей одно: 1980-01-01 00:00
  assert.equal(first.readUInt16LE(10), 0);
  assert.equal(first.readUInt16LE(12), 0x21);
});

test('имена, которые выводят из папки, и повторы в архив не идут', () => {
  for (const name of ['../x.js', '/x.js', 'a\\b.js', 'a//b.js', './a.js', 'a/../b.js'])
    assert.throws(() => zip([[name, Buffer.from('x')]]), /Не имя для записи архива/, name);
  assert.throws(() => zip([['A.js', Buffer.from('1')], ['a.js', Buffer.from('2')]]), /Два файла с одним именем/);
});

test('испорченный архив не читается', () => {
  assert.throws(() => unzip(Buffer.from('это не zip')), /не zip/);
  const archive = zip(build());
  const broken = Buffer.from(archive);
  // Байт внутри сжатых данных первой записи: они идут за заголовком в 30 байт и именем
  broken[30 + archive.readUInt16LE(26) + 2] ^= 0xff;
  assert.throws(() => unzip(broken));
});

test('в архив не идут карты исходников и файлы подтверждения хаба', () => {
  assert.ok(isPacked('background.js'));
  assert.ok(isPacked('chunks/app.js'));
  assert.ok(!isPacked('background.js.map'));
  assert.ok(!isPacked('hub-proof-0123456789abcdef.json'));
  assert.ok(isPacked('chunks/hub-proof-view.js'));
});

test('поиск секретов не срабатывает на чистой сборке', () => {
  // Ненастоящий ключ Firebase собирается из частей: целиком в исходнике его находит
  // проверка секретов GitHub и открывает тревогу «Google API Key»
  const firebaseKey = ['AIza', 'SyA0123456789abcdefghijklmnopqrstuv'].join('');
  const clean = build({
    extra: {
      'chunks/ui.js': 'a.style="mask-image:none;-webkit-mask-image:none";placeholder="tcg_…";const u="https://raw.githubusercontent.com/duanxr/PTCG-CHS-Datasets/main/ptcg_chs_infos.json";const risk-level=1;',
      'chunks/firebase.js': `const apiKey="${firebaseKey}";const projectId="binder-54fb1";`,
      'chunks/admin.js': 'const KEY=/^[A-Za-z0-9_-]{8,200}$/;label="tcg_••••a1b2";help="ключ вида sk-… вводит участник";',
    },
  });
  assert.deepEqual(secretFindings(clean), []);
});

test('поиск секретов находит ключи и не печатает их целиком', () => {
  const deepseek = `sk-${'a1B2c3D4'.repeat(4)}`;
  const justtcg = `tcg_${'0123456789abcdef'.repeat(2)}`;
  const dirty = build({
    extra: {
      'chunks/a.js': `const key="${deepseek}";`,
      'chunks/b.js': `fetch(u,{headers:{"x-api-key":"${justtcg}"}})`,
      'chunks/c.js': 'const pem="-----BEGIN PRIVATE KEY-----\\nMIIE";',
      'chunks/d.json': '{"type": "service_account", "private_key": "x"}',
      'chunks/e.js': 'const pem="-----BEGIN RSA PRIVATE KEY-----";',
    },
  });
  const findings = secretFindings(dirty);
  assert.equal(findings.length, 6);
  for (const finding of findings) {
    assert.ok(!finding.includes(deepseek) && !finding.includes(justtcg), finding);
  }
  assert.ok(findings.some((finding) => finding.startsWith('chunks/a.js: ключ вида sk-…')));
  assert.ok(findings.some((finding) => finding.startsWith('chunks/b.js: ключ JustTCG')));
  // Исключение — точная строка, а не шаблон
  assert.equal(secretFindings(dirty, [deepseek]).length, 5);
  assert.equal(secretFindings(dirty, [deepseek.slice(0, -1)]).length, 6);
  // Картинки не читаются как текст
  assert.deepEqual(secretFindings([['icon/128.png', Buffer.from(deepseek)]]), []);
});

test('открытый ключ в сборке — не секрет, закрытый — секрет', () => {
  assert.deepEqual(secretFindings([['a.js', Buffer.from('-----BEGIN PUBLIC KEY-----')]]), []);
  assert.equal(secretFindings([['a.js', Buffer.from('-----BEGIN EC PRIVATE KEY-----')]]).length, 1);
});

test('годная релизная сборка проходит проверку', () => {
  assert.deepEqual(buildProblems(build(), { version: VERSION }), []);
});

test('негодная сборка не проходит: версия, ключ, права, проект, канал, секрет', () => {
  const cases = [
    [build({ manifestChange: { version: '0.1.0' } }), /версия манифеста 0\.1\.0/],
    [build({ manifestChange: { key: testKey } }), /поле key манифеста не даёт ID Binder/],
    [build({ manifestChange: { key: undefined } }), /поле key манифеста не даёт ID Binder/],
    [build({ manifestChange: { permissions: ['storage', 'identity'] } }), /нет права nativeMessaging/],
    [build({ manifestChange: { permissions: ['storage', 'nativeMessaging'] } }), /нет права alarms/],
    [build({ background: `console.info("${CHANNEL_MARK}")` }), /нет ID проекта binder-54fb1/],
    [build({ background: 'console.info("hub-channel:off");const p="binder-54fb1";' }), /сделана не каналом release/],
    [build({ background: 'console.info("hub-channel:test");const p="binder-54fb1";' }), /метка другого канала: hub-channel:test/],
    [build({ background: 'const p="binder-54fb1";' }), /сделана не каналом release/],
    [build({ extra: { 'chunks/x.js': 'const host="com.binder.updater.test";' } }), /слово тестового канала: com\.binder\.updater\.test/],
    [build({ extra: { 'chunks/x.js': 'fetch("http://127.0.0.1:47613/update.json")' } }), /слово тестового канала: 127\.0\.0\.1:47613/],
    [build({ extra: { 'hub-proof-0123456789abcdef.json': '{}' } }), /hub-proof/],
    [build({ extra: { 'chunks/x.js': `const k="sk-${'a'.repeat(32)}";` } }), /секрет в сборке/],
  ];
  for (const [entries, pattern] of cases) assert.match(buildProblems(entries, { version: VERSION }).join('\n'), pattern);
  assert.deepEqual(buildProblems([['background.js', Buffer.from('x')]], { version: VERSION }), ['в сборке нет manifest.json']);
  assert.deepEqual(buildProblems([['manifest.json', Buffer.from('{')]], { version: VERSION }), ['manifest.json не разбирается']);
});

test('сборка с двумя метками канала не проходит, даже если одна из них release', () => {
  const entries = build({ extra: { 'chunks/x.js': 'const c="hub-channel:test";' } });
  assert.match(buildProblems(entries, { version: VERSION }).join('\n'), /метка другого канала/);
});

test('архив без метки, с чужой меткой или с .map не проходит', () => {
  assert.deepEqual(archiveProblems(zip(withMark(build())), { version: VERSION }), []);
  assert.match(archiveProblems(zip(build()), { version: VERSION }).join('\n'), /нет метки hub-product\.json/);
  assert.match(archiveProblems(zip(withMark(build(), '0.1.9')), { version: VERSION }).join('\n'), /не от Binder 0\.2\.0/);
  assert.match(archiveProblems(zip([...build(), [RELEASE_MARK, Buffer.from('{"productId":"movielist","version":"0.2.0"}')]]), { version: VERSION }).join('\n'), /не от Binder/);
  assert.match(archiveProblems(zip([...build(), [RELEASE_MARK, Buffer.from('{')]]), { version: VERSION }).join('\n'), /не разбирается/);
  assert.match(archiveProblems(zip(withMark(build({ extra: { 'background.js.map': '{}' } }))), { version: VERSION }).join('\n'), /есть \.map/);
  assert.match(archiveProblems(Buffer.from('мусор'), { version: VERSION }).join('\n'), /не zip/);
});

test('pack: архив из папки сборки, метка ложится в папку только после проверок', () => {
  const folder = folderOf(build({ extra: { 'background.js.map': '{"mappings":""}', 'hub-proof-0123456789abcdef.json': '{}' } }));
  const out = join(emptyFolder(), 'release');
  const result = pack({ folder, version: VERSION, out });
  assert.equal(result.file, join(out, archiveName(VERSION)));
  const files = unzip(readFileSync(result.file));
  assert.deepEqual(JSON.parse(files.get(RELEASE_MARK).toString('utf8')), { productId: 'binder', version: VERSION });
  assert.ok(!files.has('background.js.map'));
  assert.ok(![...files.keys()].some((name) => name.startsWith('hub-proof-')));
  assert.ok(existsSync(join(folder, RELEASE_MARK)));
  // Повторная упаковка той же папки (метка уже лежит) даёт тот же архив
  const again = pack({ folder, version: VERSION, out: join(emptyFolder(), 'release') });
  assert.equal(sha256(readFileSync(again.file)), sha256(readFileSync(result.file)));
});

test('pack: негодная сборка остаётся без метки и без архива', () => {
  const folder = folderOf(build({ background: 'console.info("hub-channel:off");const p="binder-54fb1";' }));
  const out = join(emptyFolder(), 'release');
  assert.throws(() => pack({ folder, version: VERSION, out }), /Сборка не годится для релиза/);
  assert.ok(!existsSync(join(folder, RELEASE_MARK)));
  assert.ok(!existsSync(out));
});

test('pack: не пишет в непустую папку, не берёт версию не вида X.Y.Z и папку без сборки', () => {
  const folder = folderOf(build());
  const out = emptyFolder();
  writeFileSync(join(out, 'старое.zip'), 'x');
  assert.throws(() => pack({ folder, version: VERSION, out }), /не пуста/);
  assert.throws(() => pack({ folder, version: '0.2', out: emptyFolder() }), /не вида X\.Y\.Z/);
  assert.throws(() => pack({ folder: emptyFolder(), version: VERSION, out: emptyFolder() }), /нет manifest\.json/);
});

test('pack: исключение из поиска секретов действует на точную строку', () => {
  const secret = `sk-${'Z9'.repeat(16)}`;
  const folder = folderOf(build({ extra: { 'chunks/x.js': `const example="${secret}";` } }));
  assert.throws(() => pack({ folder, version: VERSION, out: join(emptyFolder(), 'r') }), /секрет в сборке/);
  pack({ folder, version: VERSION, out: join(emptyFolder(), 'r'), allowed: [secret] });
});

test('файлы сборки перечисляются с вложенными папками, пути через «/»', () => {
  const folder = folderOf(build());
  assert.deepEqual(filesOf(folder), ['assets/app.css', 'background.js', 'chunks/app-abc.js', 'icon/128.png', 'manifest.json', 'popup.html']);
  assert.equal(readEntries(folder).length, 6);
});

test('update.json: поля схемы 2 для хаба', () => {
  const archive = zip(withMark(build()));
  const feed = feedOf({ version: VERSION, archive, notes: '  Обновления через Extension Hub.\n', minHubVersion: '2.0.1', publishedAt: '2026-12-13T10:00:00.000Z' });
  assert.deepEqual(feed, {
    schemaVersion: 2,
    extensionId: EXTENSION_ID,
    version: VERSION,
    assetName: 'Binder-extension-0.2.0.zip',
    assetUrl: 'https://github.com/F1x-hub/Binder/releases/download/v0.2.0/Binder-extension-0.2.0.zip',
    assetUrls: [
      'https://github.com/F1x-hub/Binder/releases/download/v0.2.0/Binder-extension-0.2.0.zip',
      'https://binder-54fb1-updates.web.app/updates/latest/Binder-extension-latest.zip',
    ],
    sha256: sha256(archive),
    size: archive.length,
    publishedAt: '2026-12-13T10:00:00.000Z',
    productId: 'binder',
    keyId: KEY_ID,
    minHubVersion: '2.0.1',
    notes: 'Обновления через Extension Hub.',
  });
  assert.deepEqual(feedProblems(feed, { version: VERSION, archive }), []);
  // Сборка под хаб 2.0.0 зеркала не называет: тот хаб такой update.json отверг бы
  const old = feedOf({ version: VERSION, archive, notes: '', minHubVersion: '2.0.0' });
  assert.equal(old.assetUrls, undefined);
  assert.deepEqual(feedProblems(old, { version: VERSION, archive }), []);
  assert.ok(feedProblems({ ...old, assetUrls: feed.assetUrls }, { version: VERSION, archive }).length > 0);
  const { assetUrls: _, ...withoutMirror } = feed;
  assert.ok(feedProblems(withoutMirror, { version: VERSION, archive }).length > 0);
  assert.equal(feedOf({ version: VERSION, archive, notes: 'я'.repeat(5000), minHubVersion: '2.0.0' }).notes.length, 4000);
  assert.throws(() => feedOf({ version: '0.2', archive, minHubVersion: '2.0.0' }));
  assert.throws(() => feedOf({ version: VERSION, archive, minHubVersion: '2' }));
});

test('update.json, который не сходится с архивом, виден', () => {
  const archive = zip(withMark(build()));
  const feed = feedOf({ version: VERSION, archive, notes: '', minHubVersion: '2.0.1' });
  const changes = [
    { sha256: sha256(Buffer.from('другой архив')) },
    { size: archive.length + 1 },
    { version: '0.2.1' },
    { extensionId: 'bheapicpgfeplgbnegngjchaipihndch' },
    { productId: 'movielist' },
    { keyId: 'binder-2' },
    { assetUrl: 'https://example.com/Binder-extension-0.2.0.zip' },
    { assetUrls: [feed.assetUrl] },
    { assetUrls: [feed.assetUrl, 'https://movielistdb-13208-updates.web.app/updates/latest/MovieList-extension-latest.zip'] },
    { assetUrls: [feed.assetUrls[1], feed.assetUrls[0]] },
    { schemaVersion: 1 },
    { minHubVersion: 'последний' },
    { publishedAt: 'вчера' },
    { extra: true },
  ];
  for (const change of changes) assert.ok(feedProblems({ ...feed, ...change }, { version: VERSION, archive }).length > 0, JSON.stringify(change));
});

test('подпись: RSA-PSS над текстом документа, чужой ключ и изменённый текст не проходят', () => {
  const text = documentText({ version: VERSION });
  const signature = signText(privatePem, text);
  assert.ok(verifyText(publicPem, text, signature));
  assert.ok(verifyText(publicPem, text, `${signature}\n`));
  assert.ok(!verifyText(publicPem, text.replace('0.2.0', '0.2.1'), signature));
  assert.ok(!verifyText(publicPem, text, signText(strangerPem, text)));
  assert.ok(!verifyText(publicPem, text, ''));
  assert.ok(!verifyText('не ключ', text, signature));
  assert.ok(isPairOf(privatePem, publicPem));
  assert.ok(!isPairOf(strangerPem, publicPem));
  assert.ok(!isPairOf('не ключ', publicPem));
});

function releaseFolder({ notes = 'Что нового.' } = {}) {
  const folder = folderOf(build());
  const out = join(emptyFolder(), 'release');
  pack({ folder, version: VERSION, out });
  makeFeed({ folder: out, version: VERSION, notes, hubVersion: '2.0.1', publishedAt: '2026-12-13T10:00:00.000Z' });
  return out;
}

test('релиз целиком: pack, make-feed, sign сходятся', () => {
  const out = releaseFolder();
  signRelease({ folder: out, version: VERSION, privateKeyPem: privatePem, publicKeyPem: publicPem });
  assert.deepEqual(readdirSync(out).sort(), [archiveName(VERSION), FEED, FEED_SIGNATURE].sort());
  assert.deepEqual(releaseProblems(out, { version: VERSION, publicKeyPem: publicPem }), []);
  const feed = JSON.parse(readFileSync(join(out, FEED), 'utf8'));
  assert.equal(feed.sha256, sha256(readFileSync(join(out, archiveName(VERSION)))));
  assert.equal(feed.notes, 'Что нового.');
});

test('подпись не ставится ключом, который не пара открытого', () => {
  const out = releaseFolder();
  assert.throws(() => signRelease({ folder: out, version: VERSION, privateKeyPem: strangerPem, publicKeyPem: publicPem }), /не пара открытого ключа/);
  assert.ok(!existsSync(join(out, FEED_SIGNATURE)));
});

test('готовый релиз, в котором что-то подменили, не сходится', () => {
  const tamper = [
    [(out) => writeFileSync(join(out, archiveName(VERSION)), zip(withMark(build({ extra: { 'chunks/лишний.js': '1' } })))), /update\.json: sha256 не тот/],
    [(out) => writeFileSync(join(out, FEED), readFileSync(join(out, FEED), 'utf8').replace('Что нового.', 'Другое.')), /подпись update\.json не проходит/],
    [(out) => writeFileSync(join(out, FEED), JSON.stringify(JSON.parse(readFileSync(join(out, FEED), 'utf8')))), /записан не так/],
    [(out) => writeFileSync(join(out, FEED_SIGNATURE), signText(strangerPem, readFileSync(join(out, FEED), 'utf8'))), /подпись update\.json не проходит/],
    [(out) => writeFileSync(join(out, 'заметки.txt'), 'x'), /лишнее: заметки\.txt/],
    [(out) => writeFileSync(join(out, FEED), '{'), /не разбирается/],
  ];
  for (const [change, pattern] of tamper) {
    const out = releaseFolder();
    signRelease({ folder: out, version: VERSION, privateKeyPem: privatePem, publicKeyPem: publicPem });
    change(out);
    assert.match(releaseProblems(out, { version: VERSION, publicKeyPem: publicPem }).join('\n'), pattern);
  }
  assert.match(releaseProblems(emptyFolder(), { version: VERSION, publicKeyPem: publicPem }).join('\n'), /нет .*update\.json/);
});

test('релиз другой версии под этим тегом не сходится', () => {
  const out = releaseFolder();
  signRelease({ folder: out, version: VERSION, privateKeyPem: privatePem, publicKeyPem: publicPem });
  assert.ok(releaseProblems(out, { version: '0.2.1', publicKeyPem: publicPem }).length > 0);
});

test('зеркало: сайт из сверенного релиза, архив под постоянным именем', () => {
  const out = releaseFolder();
  signRelease({ folder: out, version: VERSION, privateKeyPem: privatePem, publicKeyPem: publicPem });
  const feed = releaseIn(out, publicPem);
  assert.equal(feed.version, VERSION);
  const site = join(emptyFolder(), 'site');
  writeMirror(out, site, feed);
  assert.deepEqual(readdirSync(site).sort(), ['index.html', 'updates']);
  const latest = join(site, 'updates', 'latest');
  assert.deepEqual(readdirSync(latest).sort(), ['Binder-extension-latest.zip', FEED, FEED_SIGNATURE].sort());
  assert.ok(readFileSync(join(latest, 'Binder-extension-latest.zip')).equals(readFileSync(join(out, archiveName(VERSION)))));
  assert.equal(readFileSync(join(latest, FEED), 'utf8'), readFileSync(join(out, FEED), 'utf8'));
  // Адрес архива на зеркале — тот, что update.json называет вторым
  assert.equal(feed.assetUrls[1], 'https://binder-54fb1-updates.web.app/updates/latest/Binder-extension-latest.zip');
  assert.throws(() => writeMirror(out, site, feed), /не пуста/);
});

test('зеркало: неподписанный и подменённый релиз на сайт не идёт', () => {
  const unsigned = releaseFolder();
  assert.throws(() => releaseIn(unsigned, publicPem), /не сходится/);
  const forged = releaseFolder();
  signRelease({ folder: forged, version: VERSION, privateKeyPem: privatePem, publicKeyPem: publicPem });
  writeFileSync(join(forged, FEED_SIGNATURE), signText(strangerPem, readFileSync(join(forged, FEED), 'utf8')));
  assert.throws(() => releaseIn(forged, publicPem), /подпись update\.json не проходит/);
  assert.throws(() => releaseIn(emptyFolder(), publicPem), /Нет .*update\.json/);
});

test('зеркало: шаг назад и другой архив той же версии не кладутся', () => {
  const feed = { version: '0.2.1', sha256: 'a'.repeat(64) };
  assert.equal(mirrorRefusal(null, feed), null);
  assert.equal(mirrorRefusal({ мусор: true }, feed), null);
  assert.equal(mirrorRefusal({ version: '0.2.0', sha256: 'b'.repeat(64) }, feed), null);
  assert.equal(mirrorRefusal({ version: '0.2.1', sha256: 'a'.repeat(64) }, feed), null);
  assert.match(mirrorRefusal({ version: '0.2.1', sha256: 'b'.repeat(64) }, feed), /другим архивом/);
  assert.match(mirrorRefusal({ version: '0.10.0', sha256: 'b'.repeat(64) }, feed), /шагом назад/);
});

test('зеркало: сверка того, что оно отдаёт, с релизом', async () => {
  const out = releaseFolder();
  signRelease({ folder: out, version: VERSION, privateKeyPem: privatePem, publicKeyPem: publicPem });
  const feed = releaseIn(out, publicPem);
  const site = join(emptyFolder(), 'site');
  writeMirror(out, site, feed);
  const served = (name) => readFileSync(join(site, 'updates', 'latest', name));
  assert.deepEqual(await mirrorDifferences(out, feed, served), []);
  assert.deepEqual(await mirrorDifferences(out, feed, () => null), [FEED, FEED_SIGNATURE, 'Binder-extension-latest.zip']);
  assert.deepEqual(await mirrorDifferences(out, feed, (name) => (name === FEED ? Buffer.from('{}') : served(name))), [FEED]);
});

test('minHubVersion — версия хаба из hub/hub.lock.json', () => {
  const lock = JSON.parse(readFileSync(join(repoRoot, 'hub', 'hub.lock.json'), 'utf8'));
  assert.equal(minHubVersion(), lock.version);
  assert.throws(() => makeFeed({ folder: emptyFolder(), version: VERSION }), /сначала pack/);
});

test('открытый ключ релизов лежит в репозитории и это не закрытый ключ', () => {
  const pem = readFileSync(publicKeyFile, 'utf8');
  assert.match(pem, /^-----BEGIN PUBLIC KEY-----/);
  assert.ok(!pem.includes('PRIVATE'));
});

test('аргументы скриптов: неизвестный аргумент — ошибка', () => {
  assert.deepEqual(readArguments(['--dir', 'a', '--verify-only', '--version', '0.2.0'], ['dir', 'version', 'verify-only']), { dir: 'a', 'verify-only': true, version: '0.2.0' });
  assert.throws(() => readArguments(['--out', 'a'], ['dir']), /Неизвестный аргумент --out/);
  assert.throws(() => readArguments(['папка'], ['dir']), /Неизвестный аргумент/);
});
