// npm run hub:sync — берёт замок, подпись и клиент из последнего релиза хаба.
//
//   node scripts/hub/sync.mjs                 последний релиз F1x-hub/ExtensionHub
//   node scripts/hub/sync.mjs --from <папка>  папка собранного релиза хаба на этой машине
//
// Ничего не пишет, пока не сошлись подпись (закреплённым ключом hub/hub-public.pem)
// и хэши клиента. Сам ключ не трогает.

import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CLIENT_FILES, LOCK, LOCK_SIGNATURE, hubFolder, latestReleaseFiles, localReleaseFiles, lockProblems, parseLock, readPinnedKey, sha256 } from './lib.mjs';

export async function syncHub({ from = null, folder = hubFolder, files = null } = {}) {
  const names = [LOCK, LOCK_SIGNATURE, ...CLIENT_FILES];
  const release = files ?? (from ? localReleaseFiles(names, from) : await latestReleaseFiles(names));
  const problems = lockProblems(release[LOCK], release[LOCK_SIGNATURE].toString('utf8'), readPinnedKey(folder));
  if (problems.length > 0) throw new Error(`Релиз хаба не принят: ${problems.join('; ')}.`);
  const lock = parseLock(release[LOCK]);
  for (const name of CLIENT_FILES) {
    const entry = lock.files[name];
    if (release[name].length !== entry.size || sha256(release[name]) !== entry.sha256)
      throw new Error(`Релиз хаба не принят: ${name} не совпал с замком.`);
  }
  // Сначала во временные файлы, потом переименование: оборванная запись не оставит полклиента
  mkdirSync(folder, { recursive: true });
  for (const name of names) writeFileSync(join(folder, `${name}.new`), release[name]);
  for (const name of names) renameSync(join(folder, `${name}.new`), join(folder, name));
  return lock;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const fromAt = args.indexOf('--from');
  const from = fromAt >= 0 ? args[fromAt + 1] : null;
  if (fromAt >= 0 && !from) throw new Error('--from ждёт папку релиза хаба.');
  if (args.length !== (fromAt >= 0 ? 2 : 0) || (fromAt > 0)) throw new Error('Известен только --from <папка>.');
  const lock = await syncHub({ from: from ? resolve(from) : null });
  console.log(`hub/: замок и клиент хаба ${lock.version}${from ? ` из ${resolve(from)}` : ' из последнего релиза'}.`);
}
