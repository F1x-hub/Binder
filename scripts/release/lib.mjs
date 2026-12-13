// Общее для релизных скриптов Binder: архив, метка релиза, поиск секретов, update.json, подпись.
//
// Что хаб ждёт от релиза, описано в F1x-hub/ExtensionHub (src/Hub/Core/Archives.cs, Feeds.cs):
// архив Binder-extension-{версия}.zip с manifest.json в корне и меткой hub-product.json,
// update.json схемы 2 и его подпись ключом binder-1.

import { constants, createHash, createPublicKey, sign, verify } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

export const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const PRODUCT_ID = 'binder';
export const REPOSITORY = 'F1x-hub/Binder';
export const KEY_ID = 'binder-1';
/** ID, который Chrome выводит из `key` манифеста; его же знает хаб. */
export const EXTENSION_ID = 'gjbcclblodnhenbfjgfbbjhdmmmpenfh';
export const FIREBASE_PROJECT = 'binder-54fb1';
export const RELEASE_MARK = 'hub-product.json';
export const FEED = 'update.json';
export const FEED_SIGNATURE = 'update.json.sig';
export const MAX_NOTES = 4000;
/** Метка канала в собранном service worker (src/lib/hub-config.ts). */
export const CHANNEL_MARK = 'hub-channel:release';
// Зеркало последнего релиза: сайт Firebase Hosting проекта binder-54fb1. Адреса вшиты в хаб с 2.0.1
// (src/Hub/Core/Products.cs): хаб идёт сюда, когда GitHub не отвечает
export const MIRROR_SITE = 'binder-54fb1-updates';
export const MIRROR_ROOT = `https://${MIRROR_SITE}.web.app/updates/latest/`;
export const MIRROR_ARCHIVE = 'Binder-extension-latest.zip';
export const MIRROR_ASSET_URL = `${MIRROR_ROOT}${MIRROR_ARCHIVE}`;
// Первый хаб, который знает зеркало Binder: хаб 2.0.0 update.json с этим адресом отвергает
export const MIRROR_HUB_VERSION = '2.0.1';
/** Открытый ключ релизов Binder: им хаб проверяет update.json. Закрытая половина — секрет окружения release. */
export const publicKeyFile = join(repoRoot, 'scripts', 'release', 'keys', `${KEY_ID}.pem`);

const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export function isStableVersion(value) {
  return typeof value === 'string' && VERSION.test(value);
}

export function compareVersions(first, second) {
  const a = first.split('.').map(Number);
  const b = second.split('.').map(Number);
  for (let index = 0; index < 3; index += 1) if (a[index] !== b[index]) return a[index] - b[index];
  return 0;
}

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function archiveName(version) {
  return `Binder-extension-${version}.zip`;
}

/** Как Chrome выводит ID расширения из поля key: первые 16 байт SHA-256 ключа буквами a–p. */
export function extensionIdOf(manifestKey) {
  const digest = createHash('sha256').update(Buffer.from(manifestKey, 'base64')).digest();
  return [...digest.subarray(0, 16)].map((byte) => String.fromCharCode(97 + (byte >> 4)) + String.fromCharCode(97 + (byte & 15))).join('');
}

// ---- файлы сборки ----

/** Все файлы папки, пути через «/», по алфавиту (по кодам символов: порядок не зависит от машины). */
export function filesOf(folder, prefix = '') {
  const names = [];
  for (const entry of readdirSync(join(folder, ...prefix.split('/').filter(Boolean)), { withFileTypes: true })) {
    const name = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) names.push(...filesOf(folder, name));
    else if (entry.isFile()) names.push(name);
    else throw new Error(`В сборке не файл и не папка: ${name}`);
  }
  return names.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Что в архив не идёт: карты исходников и то, что пишет в папку сам хаб. */
export function isPacked(name) {
  return !name.endsWith('.map') && !/^hub-proof-[^/]*$/i.test(name);
}

// ---- архив ----

/**
 * Zip из записей [имя, байты]. Записи по алфавиту, у всех одно время (1980-01-01), сжатие deflate
 * одного уровня: одна и та же сборка даёт один и тот же архив.
 */
export function zip(entries) {
  const sorted = [...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const local = [];
  const central = [];
  let offset = 0;
  const seen = new Set();
  for (const [name, content] of sorted) {
    if (name.startsWith('/') || name.includes('\\') || name.split('/').some((part) => part === '' || part === '.' || part === '..'))
      throw new Error(`Не имя для записи архива: ${name}`);
    if (seen.has(name.toLowerCase())) throw new Error(`Два файла с одним именем в архиве: ${name}`);
    seen.add(name.toLowerCase());
    const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content);
    const packed = deflateRawSync(bytes, { level: 9 });
    const nameBytes = Buffer.from(name, 'utf8');
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0); // версия для распаковки
    shared.writeUInt16LE(0x0800, 2); // имена в UTF-8
    shared.writeUInt16LE(8, 4); // deflate
    shared.writeUInt16LE(0, 6); // время
    shared.writeUInt16LE(0x21, 8); // дата: 1980-01-01
    shared.writeUInt32LE(crc32(bytes), 10);
    shared.writeUInt32LE(packed.length, 14);
    shared.writeUInt32LE(bytes.length, 18);
    shared.writeUInt16LE(nameBytes.length, 22);
    shared.writeUInt16LE(0, 24); // без дополнительного поля

    const header = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), shared, nameBytes]);
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50, 0);
    record.writeUInt16LE(20, 4);
    shared.copy(record, 6);
    record.writeUInt32LE(offset, 42);
    central.push(record, nameBytes);
    local.push(header, packed);
    offset += header.length + packed.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(sorted.length, 8);
  end.writeUInt16LE(sorted.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}

/** Читает архив обратно: Map имя → байты. Понимает то, что пишет `zip` (deflate и без сжатия). */
export function unzip(archive) {
  const end = archive.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error('Это не zip: нет конца каталога.');
  const count = archive.readUInt16LE(end + 10);
  let at = archive.readUInt32LE(end + 16);
  const files = new Map();
  for (let index = 0; index < count; index += 1) {
    if (archive.readUInt32LE(at) !== 0x02014b50) throw new Error('Каталог архива испорчен.');
    const method = archive.readUInt16LE(at + 10);
    const checksum = archive.readUInt32LE(at + 16);
    const packedSize = archive.readUInt32LE(at + 20);
    const size = archive.readUInt32LE(at + 24);
    const nameLength = archive.readUInt16LE(at + 28);
    const extraLength = archive.readUInt16LE(at + 30);
    const commentLength = archive.readUInt16LE(at + 32);
    const localAt = archive.readUInt32LE(at + 42);
    const name = archive.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    const dataAt = localAt + 30 + archive.readUInt16LE(localAt + 26) + archive.readUInt16LE(localAt + 28);
    const packed = archive.subarray(dataAt, dataAt + packedSize);
    const bytes = method === 8 ? inflateRawSync(packed) : method === 0 ? Buffer.from(packed) : null;
    if (!bytes) throw new Error(`Запись ${name} сжата неизвестным способом ${method}.`);
    if (bytes.length !== size || crc32(bytes) !== checksum) throw new Error(`Запись ${name} не сошлась с каталогом архива.`);
    files.set(name, bytes);
    at += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

// ---- поиск секретов ----

/**
 * Шаблоны с границами слов: простые `sk-` и `tcg_` находят `mask-image`, подсказку `tcg_…`
 * в форме админа и `ptcg_chs_infos` в адресе каталога КНР. Ключ Firebase (`AIza…`) публичный и разрешён.
 */
export const SECRET_PATTERNS = [
  { name: 'ключ вида sk-…', pattern: /\bsk-[A-Za-z0-9]{24,}/g },
  { name: 'ключ JustTCG tcg_…', pattern: /\btcg_[A-Za-z0-9]{16,}/g },
  { name: 'блок -----BEGIN', pattern: /-----BEGIN [A-Z ]*(?:PRIVATE KEY|CERTIFICATE)-----/g },
  { name: '"private_key"', pattern: /["']private_key["']\s*:/g },
  { name: 'сервисный аккаунт Google', pattern: /["']type["']\s*:\s*["']service_account["']/g },
];

const TEXT_FILE = /\.(js|mjs|cjs|json|html|css|txt|svg|xml|map)$/i;

/**
 * Секреты в сборке. `allowed` — точные строки, которые можно (scripts/release/secret-exceptions.json).
 * Возвращает находки «файл: что нашлось».
 */
export function secretFindings(entries, allowed = []) {
  const findings = [];
  for (const [name, bytes] of entries) {
    if (!TEXT_FILE.test(name)) continue;
    const text = Buffer.isBuffer(bytes) ? bytes.toString('utf8') : String(bytes);
    for (const { name: what, pattern } of SECRET_PATTERNS) {
      for (const match of text.matchAll(pattern)) {
        if (allowed.includes(match[0])) continue;
        // Сам секрет в журнал не пишется: только начало, чтобы найти место
        findings.push(`${name}: ${what} (${match[0].slice(0, 8)}…)`);
      }
    }
  }
  return findings;
}

/** В сборке должен найтись ID проекта Firebase: сборка без конфига собирается и не работает. */
export function hasFirebaseProject(entries, project = FIREBASE_PROJECT) {
  return entries.some(([name, bytes]) => /\.(js|mjs)$/.test(name) && bytes.includes(project));
}

/** Слова тестового канала хаба, которых в релизе быть не должно. */
export const TEST_CHANNEL_WORDS = ['com.binder.updater.test', 'bheapicpgfeplgbnegngjchaipihndch', '127.0.0.1:47613'];

// ---- сборка и архив целиком ----

/**
 * Что не так с папкой сборки перед упаковкой. Пусто — можно паковать.
 */
export function buildProblems(entries, { version, allowed = [] }) {
  const problems = [];
  const files = new Map(entries);
  const manifestBytes = files.get('manifest.json');
  if (!manifestBytes) return ['в сборке нет manifest.json'];
  let manifest;
  try {
    manifest = JSON.parse(manifestBytes.toString('utf8'));
  } catch {
    return ['manifest.json не разбирается'];
  }
  if (manifest.version !== version) problems.push(`версия манифеста ${manifest.version}, а релиз ${version}`);
  if (typeof manifest.key !== 'string' || extensionIdOf(manifest.key) !== EXTENSION_ID) problems.push('поле key манифеста не даёт ID Binder: это не релизная сборка');
  for (const permission of ['nativeMessaging', 'alarms', 'storage'])
    if (!Array.isArray(manifest.permissions) || !manifest.permissions.includes(permission)) problems.push(`в манифесте нет права ${permission}`);
  if (!hasFirebaseProject(entries)) problems.push(`в сборке нет ID проекта ${FIREBASE_PROJECT}: не заданы WXT_FIREBASE_*`);
  // Канал обновлений вшит в service worker меткой (src/lib/hub-config.ts): в релиз идёт только release
  const marks = new Set(entries.flatMap(([name, bytes]) => (/\.js$/.test(name) ? [...bytes.toString('utf8').matchAll(/hub-channel:[a-z]+/g)].map((match) => match[0]) : [])));
  if (!marks.has(CHANNEL_MARK)) problems.push('сборка сделана не каналом release: клиент хаба в ней только читает (нужен WXT_HUB_CHANNEL=release)');
  for (const mark of marks) if (mark !== CHANNEL_MARK) problems.push(`в сборке метка другого канала: ${mark}`);
  for (const word of TEST_CHANNEL_WORDS)
    if (entries.some(([name, bytes]) => TEXT_FILE.test(name) && bytes.includes(word))) problems.push(`в сборке слово тестового канала: ${word}`);
  if (entries.some(([name]) => /^hub-proof-/i.test(name))) problems.push('в сборке файл hub-proof-…: его пишет только хаб');
  problems.push(...secretFindings(entries, allowed).map((finding) => `секрет в сборке: ${finding}`));
  return problems;
}

/** Что не так с готовым архивом. */
export function archiveProblems(archive, { version }) {
  let files;
  try {
    files = unzip(archive);
  } catch (error) {
    return [error.message];
  }
  const problems = [];
  const names = [...files.keys()];
  const sorted = [...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (names.some((name, index) => name !== sorted[index])) problems.push('записи архива не по алфавиту');
  if (names.some((name) => name.endsWith('.map'))) problems.push('в архиве есть .map');
  const mark = files.get(RELEASE_MARK);
  if (!mark) problems.push(`в архиве нет метки ${RELEASE_MARK}`);
  else {
    try {
      const parsed = JSON.parse(mark.toString('utf8'));
      if (parsed.productId !== PRODUCT_ID || parsed.version !== version) problems.push(`метка ${RELEASE_MARK} не от Binder ${version}`);
    } catch {
      problems.push(`метка ${RELEASE_MARK} не разбирается`);
    }
  }
  problems.push(...buildProblems([...files.entries()], { version }).filter((problem) => !problem.startsWith('секрет')));
  return problems;
}

// ---- update.json и подпись ----

export function documentText(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

export function feedOf({ version, archive, notes, minHubVersion, publishedAt = new Date().toISOString() }) {
  if (!isStableVersion(version)) throw new Error(`Версия ${version} не вида X.Y.Z.`);
  if (!isStableVersion(minHubVersion)) throw new Error(`minHubVersion ${minHubVersion} не вида X.Y.Z.`);
  const assetName = archiveName(version);
  const assetUrl = `https://github.com/${REPOSITORY}/releases/download/v${version}/${assetName}`;
  // Откуда хаб берёт архив, по порядку: релиз и зеркало. Зеркало называется, только если сборка
  // рассчитана на хаб, который его знает (minHubVersion из замка хаба)
  const mirror = compareVersions(minHubVersion, MIRROR_HUB_VERSION) >= 0;
  return {
    schemaVersion: 2,
    extensionId: EXTENSION_ID,
    version,
    assetName,
    assetUrl,
    ...(mirror ? { assetUrls: [assetUrl, MIRROR_ASSET_URL] } : {}),
    sha256: sha256(archive),
    size: archive.length,
    publishedAt,
    productId: PRODUCT_ID,
    keyId: KEY_ID,
    minHubVersion,
    notes: String(notes ?? '').trim().slice(0, MAX_NOTES),
  };
}

export function feedProblems(feed, { version, archive }) {
  const problems = [];
  const expected = feedOf({ version, archive, notes: feed.notes, minHubVersion: isStableVersion(feed.minHubVersion) ? feed.minHubVersion : '0.0.0', publishedAt: feed.publishedAt });
  for (const key of Object.keys(expected)) if (JSON.stringify(feed[key]) !== JSON.stringify(expected[key])) problems.push(`update.json: ${key} не тот`);
  for (const key of Object.keys(feed)) if (!(key in expected)) problems.push(`update.json: лишнее поле ${key}`);
  if (!isStableVersion(feed.minHubVersion)) problems.push('update.json: minHubVersion не вида X.Y.Z');
  if (typeof feed.publishedAt !== 'string' || Number.isNaN(Date.parse(feed.publishedAt))) problems.push('update.json: publishedAt не дата');
  return problems;
}

const PSS = { padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: constants.RSA_PSS_SALTLEN_DIGEST };

/** RSA-PSS, SHA-256, соль длиной с хэш, base64, над байтами текста документа. */
export function signText(privateKeyPem, text) {
  return sign('sha256', Buffer.from(text, 'utf8'), { key: privateKeyPem, ...PSS }).toString('base64');
}

export function verifyText(publicKeyPem, text, signature) {
  try {
    return verify('sha256', Buffer.from(text, 'utf8'), { key: publicKeyPem, ...PSS }, Buffer.from(String(signature).trim(), 'base64'));
  } catch {
    return false;
  }
}

/** Закрытый ключ — пара открытого, который вшит в хаб. */
export function isPairOf(privateKeyPem, publicKeyPem) {
  const normalize = (pem) => createPublicKey(pem).export({ type: 'spki', format: 'der' });
  try {
    return normalize(privateKeyPem).equals(normalize(publicKeyPem));
  } catch {
    return false;
  }
}

/** Готовая папка релиза: архив, update.json и подпись сходятся друг с другом. */
export function releaseProblems(folder, { version, publicKeyPem }) {
  const problems = [];
  const archiveFile = join(folder, archiveName(version));
  const feedFile = join(folder, FEED);
  const signatureFile = join(folder, FEED_SIGNATURE);
  for (const file of [archiveFile, feedFile, signatureFile]) if (!existsSync(file)) problems.push(`нет ${file}`);
  if (problems.length > 0) return problems;
  const extra = readdirSync(folder).filter((name) => ![archiveName(version), FEED, FEED_SIGNATURE].includes(name));
  if (extra.length > 0) problems.push(`в папке релиза лишнее: ${extra.join(', ')}`);
  const archive = readFileSync(archiveFile);
  problems.push(...archiveProblems(archive, { version }));
  const text = readFileSync(feedFile, 'utf8');
  let feed;
  try {
    feed = JSON.parse(text);
  } catch {
    return [...problems, 'update.json не разбирается'];
  }
  if (documentText(feed) !== text) problems.push('update.json записан не так, как его пишет make-feed');
  problems.push(...feedProblems(feed, { version, archive }));
  if (!verifyText(publicKeyPem, text, readFileSync(signatureFile, 'utf8'))) problems.push('подпись update.json не проходит открытым ключом binder-1');
  return problems;
}

// ---- аргументы ----

export function readArguments(argv, known) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const name = argv[index];
    if (!name.startsWith('--') || !known.includes(name.slice(2))) throw new Error(`Неизвестный аргумент ${name}. Известны: ${known.map((item) => `--${item}`).join(', ')}.`);
    const next = argv[index + 1];
    if (next === undefined || next.startsWith('--')) options[name.slice(2)] = true;
    else {
      options[name.slice(2)] = next;
      index += 1;
    }
  }
  return options;
}

export function need(options, name) {
  if (typeof options[name] !== 'string' || options[name] === '') throw new Error(`Нужен --${name}.`);
  return options[name];
}

export function readEntries(folder) {
  return filesOf(folder).map((name) => [name, readFileSync(join(folder, ...name.split('/')))]);
}

export function isFolder(path) {
  return existsSync(path) && statSync(path).isDirectory();
}
