// Пакует собранный Binder в архив релиза.
//
//   node scripts/release/pack.mjs --version 0.2.0 --out <папка> [--dir .output/chrome-mv3]
//
// Сборка должна быть сделана каналом release (WXT_HUB_CHANNEL=release npx wxt build).
// Проверяет сборку (версия, key, права, ID проекта Firebase, канал, секреты), кладёт в папку
// сборки метку hub-product.json и пишет в --out архив Binder-extension-{версия}.zip:
// записи по алфавиту, одно время, без .map. Потом читает архив обратно и проверяет его.

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PRODUCT_ID, RELEASE_MARK, archiveName, archiveProblems, buildProblems, isPacked, isStableVersion, need, readArguments, readEntries, repoRoot, zip } from './lib.mjs';

export function pack({ folder, version, out, allowed = [] }) {
  if (!isStableVersion(version)) throw new Error(`Версия ${version} не вида X.Y.Z.`);
  if (!existsSync(join(folder, 'manifest.json'))) throw new Error(`В ${folder} нет manifest.json: сначала сборка.`);
  // Метка пишется здесь, а не лежит в исходниках: архив без неё хаб считает собранным руками.
  // В папку сборки она ложится только после проверок: негодная сборка остаётся без метки
  const mark = Buffer.from(`${JSON.stringify({ productId: PRODUCT_ID, version }, null, 2)}\n`);
  const entries = [...readEntries(folder).filter(([name]) => isPacked(name) && name !== RELEASE_MARK), [RELEASE_MARK, mark]];
  const problems = buildProblems(entries, { version, allowed });
  if (problems.length > 0) throw new Error(`Сборка не годится для релиза:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
  const archive = zip(entries);
  const archiveIssues = archiveProblems(archive, { version });
  if (archiveIssues.length > 0) throw new Error(`Архив не прошёл проверку:\n${archiveIssues.map((problem) => `  - ${problem}`).join('\n')}`);
  writeFileSync(join(folder, RELEASE_MARK), mark);
  mkdirSync(out, { recursive: true });
  if (readdirSync(out).length > 0) throw new Error(`Папка ${out} не пуста: релиз собирается в новую.`);
  const file = join(out, archiveName(version));
  writeFileSync(file, archive);
  return { file, size: archive.length, entries: entries.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const options = readArguments(process.argv.slice(2), ['version', 'out', 'dir']);
  const allowed = JSON.parse(readFileSync(join(repoRoot, 'scripts', 'release', 'secret-exceptions.json'), 'utf8'));
  const result = pack({
    folder: resolve(typeof options.dir === 'string' ? options.dir : join(repoRoot, '.output', 'chrome-mv3')),
    version: need(options, 'version'),
    out: resolve(need(options, 'out')),
    allowed,
  });
  console.log(`${result.file}: ${result.entries} файлов, ${result.size} байт.`);
}
