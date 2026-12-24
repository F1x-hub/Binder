// Прочитанные страницы карт Pokémon Asia (asia-pages.mjs). Сайт отдаёт их медленно, поэтому они лежат в репозитории
// одним сжатым файлом: сборка списков на чистой папке не читает сайт заново.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, brotliDecompressSync, constants } from 'node:zlib';

export const ARCHIVE = fileURLToPath(new URL('asia-pages.br', import.meta.url));

/** cards-{регион}.ndjson и sets-{регион}.json из папки — в архив. */
export function packPages(folder, archive = ARCHIVE) {
  const names = readdirSync(folder).filter((name) => /^(?:cards|sets)-\w+\.(?:ndjson|json)$/.test(name));
  const text = JSON.stringify(Object.fromEntries(names.map((name) => [name, readFileSync(join(folder, name), 'utf8')])));
  const params = { [constants.BROTLI_PARAM_LGWIN]: constants.BROTLI_MAX_WINDOW_BITS, [constants.BROTLI_PARAM_SIZE_HINT]: text.length };
  writeFileSync(archive, brotliCompressSync(text, { params }));
}

/** Из архива — в папку. Файл, который там уже есть, не трогается: в нём бывает больше, чем в архиве. */
export function unpackPages(folder, archive = ARCHIVE) {
  for (const [name, text] of Object.entries(JSON.parse(brotliDecompressSync(readFileSync(archive)).toString('utf8')))) {
    if (!existsSync(join(folder, name))) writeFileSync(join(folder, name), text);
  }
}
