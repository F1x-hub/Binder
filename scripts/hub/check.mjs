// npm run hub:check — в Binder лежит ровно последний релиз хаба.
//
//   node scripts/hub/check.mjs             всё, включая сверку с последним релизом на GitHub
//   node scripts/hub/check.mjs --offline   без сети: подпись, хэши клиента, лишние файлы (перед сборкой)
//
// Сетевая проверка не пропускается: после повторов она падает.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { LOCK, LOCK_SIGNATURE, hubFolder, latestReleaseFiles, offlineProblems, repositoryPaths } from './lib.mjs';

export async function checkHub({ offline = false, folder = hubFolder, paths = null, latest = null } = {}) {
  const { problems, lock } = offlineProblems({ folder, paths });
  if (offline || !lock) return { problems, lock };
  const release = latest ?? (await latestReleaseFiles([LOCK, LOCK_SIGNATURE]));
  for (const name of [LOCK, LOCK_SIGNATURE]) {
    if (!readFileSync(join(folder, name)).equals(release[name]))
      problems.push(`hub/${name} не равен файлу последнего релиза хаба: нужен npm run hub:sync`);
  }
  return { problems, lock };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.some((argument) => argument !== '--offline')) throw new Error('Известен только --offline.');
  const offline = args.includes('--offline');
  const { problems, lock } = await checkHub({ offline, paths: repositoryPaths() });
  if (problems.length > 0) {
    console.error(`hub:check не прошёл:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`hub:check: клиент и замок хаба ${lock.version}${offline ? ' (без сверки с GitHub)' : ', равны последнему релизу'}.`);
}
