// Зеркало последнего релиза Binder на Firebase Hosting (сайт binder-54fb1-updates).
// Хаб читает его, когда GitHub не отвечает: update.json с подписью и архив под постоянным именем.
//
//   node scripts/release/mirror.mjs prepare --dir <папка релиза> --out <папка сайта>
//   node scripts/release/mirror.mjs verify --dir <папка релиза>
//
// prepare сверяет релиз (архив, update.json, подпись ключом binder-1), смотрит, что лежит на зеркале,
// и собирает папку сайта. Версию старше той, что на зеркале, не кладёт. Саму выкладку делает
// firebase deploy в .github/workflows/mirror.yml. verify читает зеркало и сравнивает байты.
//
// Зеркалу хаб верит не больше, чем GitHub: решают подпись update.json и хэш архива.

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  FEED, FEED_SIGNATURE, MIRROR_ARCHIVE, MIRROR_ROOT, archiveName, compareVersions, isStableVersion, need, publicKeyFile, readArguments,
  releaseProblems,
} from './lib.mjs';

const INDEX = '<!doctype html><meta charset="utf-8"><title>Binder: зеркало обновлений</title><h1>Binder: зеркало обновлений</h1><p>Последний подписанный релиз лежит в <code>/updates/latest/</code>.</p>\n';

/** Версия релиза в папке: из update.json, после сверки всей папки. */
export function releaseIn(folder, publicKeyPem = readFileSync(publicKeyFile, 'utf8')) {
  const feedFile = join(folder, FEED);
  if (!existsSync(feedFile)) throw new Error(`Нет ${feedFile}.`);
  let feed;
  try {
    feed = JSON.parse(readFileSync(feedFile, 'utf8'));
  } catch {
    throw new Error('update.json не разбирается.');
  }
  if (!isStableVersion(feed?.version)) throw new Error('В update.json нет версии вида X.Y.Z.');
  const problems = releaseProblems(folder, { version: feed.version, publicKeyPem });
  if (problems.length > 0) throw new Error(`Релиз в ${folder} не сходится:\n${problems.join('\n')}`);
  return feed;
}

/**
 * Можно ли положить релиз поверх того, что отдаёт зеркало. current — разобранный update.json зеркала
 * или null, если зеркало пустое или отдаёт не update.json.
 */
export function mirrorRefusal(current, feed) {
  if (!current || !isStableVersion(current.version)) return null;
  const order = compareVersions(feed.version, current.version);
  if (order < 0) return `На зеркале Binder ${current.version}: ${feed.version} был бы шагом назад.`;
  if (order === 0 && current.sha256 !== feed.sha256) return `На зеркале Binder ${current.version} с другим архивом.`;
  return null;
}

/** Файлы сайта: /updates/latest/ с update.json, подписью и архивом под постоянным именем. */
export function writeMirror(folder, out, feed) {
  if (existsSync(out) && readdirSync(out).length > 0) throw new Error(`Папка ${out} не пуста.`);
  const latest = join(out, 'updates', 'latest');
  mkdirSync(latest, { recursive: true });
  writeFileSync(join(out, 'index.html'), INDEX);
  writeFileSync(join(latest, FEED), readFileSync(join(folder, FEED)));
  writeFileSync(join(latest, FEED_SIGNATURE), readFileSync(join(folder, FEED_SIGNATURE)));
  writeFileSync(join(latest, MIRROR_ARCHIVE), readFileSync(join(folder, archiveName(feed.version))));
}

/** Что из трёх файлов зеркало отдаёт не так, как лежит в папке релиза. read(имя) — байты с зеркала. */
export async function mirrorDifferences(folder, feed, read) {
  const differences = [];
  const pairs = [[FEED, FEED], [FEED_SIGNATURE, FEED_SIGNATURE], [MIRROR_ARCHIVE, archiveName(feed.version)]];
  for (const [remote, local] of pairs) {
    const bytes = await read(remote);
    if (!bytes || !Buffer.from(bytes).equals(readFileSync(join(folder, local)))) differences.push(remote);
  }
  return differences;
}

async function fetchBytes(name) {
  const response = await fetch(`${MIRROR_ROOT}${name}`, { cache: 'no-store', signal: AbortSignal.timeout(60_000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Зеркало ответило HTTP ${response.status} на ${name}.`);
  return Buffer.from(await response.arrayBuffer());
}

async function currentFeed() {
  const bytes = await fetchBytes(FEED);
  if (!bytes) return null;
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    return null;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, ...rest] = process.argv.slice(2);
  const options = readArguments(rest, ['dir', 'out']);
  const folder = resolve(need(options, 'dir'));
  const feed = releaseIn(folder);
  if (mode === 'prepare') {
    const refusal = mirrorRefusal(await currentFeed(), feed);
    if (refusal) {
      console.error(refusal);
      process.exit(1);
    }
    writeMirror(folder, resolve(need(options, 'out')), feed);
    console.log(`Сайт зеркала собран: Binder ${feed.version}.`);
  } else if (mode === 'verify') {
    // После выкладки CDN ещё несколько секунд может отдавать прошлый релиз
    const attempts = Number(process.env.MIRROR_VERIFY_ATTEMPTS) || 12;
    let differences = [];
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      differences = await mirrorDifferences(folder, feed, fetchBytes);
      if (differences.length === 0) break;
      if (attempt < attempts) await new Promise((done) => setTimeout(done, 5000));
    }
    if (differences.length > 0) {
      console.error(`Зеркало отдаёт не Binder ${feed.version}: ${differences.join(', ')}.`);
      process.exit(1);
    }
    console.log(`Зеркало отдаёт Binder ${feed.version}: ${MIRROR_ROOT}`);
  } else {
    console.error('Режим: prepare или verify.');
    process.exit(1);
  }
}
