// Пишет update.json рядом с архивом релиза.
//
//   node scripts/release/make-feed.mjs --dir <папка релиза> --version 0.2.0 [--notes-file <файл>] [--published-at <ISO>]
//
// minHubVersion берётся из hub/hub.lock.json: клиент в этой сборке — от этого хаба.
// Заметки — короткий текст для «Что нового», до 4000 знаков (в CI — сообщение тега).

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { FEED, archiveName, documentText, feedOf, need, readArguments, repoRoot } from './lib.mjs';

export function minHubVersion(root = repoRoot) {
  return JSON.parse(readFileSync(join(root, 'hub', 'hub.lock.json'), 'utf8')).version;
}

export function makeFeed({ folder, version, notes = '', publishedAt, hubVersion = minHubVersion() }) {
  const archiveFile = join(folder, archiveName(version));
  if (!existsSync(archiveFile)) throw new Error(`Нет ${archiveFile}: сначала pack.`);
  const feed = feedOf({ version, archive: readFileSync(archiveFile), notes, minHubVersion: hubVersion, publishedAt });
  writeFileSync(join(folder, FEED), documentText(feed));
  return feed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const options = readArguments(process.argv.slice(2), ['dir', 'version', 'notes-file', 'published-at']);
  const notes = typeof options['notes-file'] === 'string' ? readFileSync(options['notes-file'], 'utf8') : '';
  const feed = makeFeed({
    folder: resolve(need(options, 'dir')),
    version: need(options, 'version'),
    notes,
    publishedAt: typeof options['published-at'] === 'string' ? options['published-at'] : undefined,
  });
  console.log(`update.json: Binder ${feed.version}, хаб от ${feed.minHubVersion}, архив ${feed.size} байт.`);
}
