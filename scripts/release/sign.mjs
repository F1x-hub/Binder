// Подписывает update.json ключом релизов Binder и проверяет готовую папку релиза.
//
//   BINDER_SIGNING_KEY=<PEM> node scripts/release/sign.mjs --dir <папка релиза> --version 0.2.0
//   node scripts/release/sign.mjs --dir <папка релиза> --version 0.2.0 --key-file <закрытый ключ>
//   node scripts/release/sign.mjs --dir <папка релиза> --version 0.2.0 --verify-only
//
// Закрытый ключ в репозитории не лежит: в CI это секрет окружения release. Подпись пишется,
// только если ключ — пара открытого scripts/release/keys/binder-1.pem (он же вшит в хаб)
// и вся папка релиза сходится.

import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { FEED, FEED_SIGNATURE, isPairOf, need, publicKeyFile, readArguments, releaseProblems, signText, verifyText } from './lib.mjs';

export function signRelease({ folder, version, privateKeyPem, publicKeyPem = readFileSync(publicKeyFile, 'utf8') }) {
  if (!isPairOf(privateKeyPem, publicKeyPem)) throw new Error('Закрытый ключ не пара открытого ключа binder-1, который вшит в хаб.');
  const text = readFileSync(join(folder, FEED), 'utf8');
  const signature = signText(privateKeyPem, text);
  if (!verifyText(publicKeyPem, text, signature)) throw new Error('Подпись не прошла проверку открытым ключом.');
  writeFileSync(join(folder, FEED_SIGNATURE), `${signature}\n`);
  const problems = releaseProblems(folder, { version, publicKeyPem });
  if (problems.length > 0) throw new Error(`Релиз не сошёлся:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const options = readArguments(process.argv.slice(2), ['dir', 'version', 'key-file', 'verify-only']);
  const folder = resolve(need(options, 'dir'));
  const version = need(options, 'version');
  if (options['verify-only'] === true) {
    const problems = releaseProblems(folder, { version, publicKeyPem: readFileSync(publicKeyFile, 'utf8') });
    if (problems.length > 0) {
      console.error(`Релиз не сошёлся:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
      process.exit(1);
    }
    console.log(`Binder ${version}: архив, update.json и подпись сходятся.`);
  } else {
    const privateKeyPem = typeof options['key-file'] === 'string' ? readFileSync(options['key-file'], 'utf8') : process.env.BINDER_SIGNING_KEY;
    if (!privateKeyPem) throw new Error('Нет ключа: задай BINDER_SIGNING_KEY или --key-file.');
    signRelease({ folder, version, privateKeyPem });
    console.log(`Binder ${version}: update.json подписан, папка релиза сходится.`);
  }
}
