// Архив страниц Pokémon Asia (scripts/atlas/asia-archive.mjs): без него пересборка списков теряет индонезийские и тайские карты.

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { packPages, unpackPages } from '../../scripts/atlas/asia-archive.mjs';

const temporary = () => mkdtempSync(join(tmpdir(), 'binder-atlas-'));

test('в архиве репозитория лежат прочитанные страницы карт', () => {
  const folder = temporary();
  unpackPages(folder);
  for (const [region, least] of [['id', 9894], ['th', 7491], ['tw', 140]]) {
    const pages = readFileSync(join(folder, `cards-${region}.ndjson`), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
    assert.ok(pages.length >= least, `${region}: ${pages.length}`);
    assert.ok(pages.every(({ id, html }) => id > 0 && html.includes('cardImage')));
  }
});

test('распакованное возвращается как было, а прочитанное после архива не затирается', () => {
  const [from, to] = [temporary(), temporary()];
  const archive = join(from, 'pages.br');
  writeFileSync(join(from, 'cards-id.ndjson'), '{"id":1,"html":"«ピカチュウ»"}\n');
  writeFileSync(join(from, 'sets-id.json'), '{"SV1":[1]}');
  writeFileSync(join(from, 'asia-id.html'), 'форма поиска в архив не идёт');
  packPages(from, archive);
  writeFileSync(join(to, 'sets-id.json'), '{"SV1":[1,2]}');
  unpackPages(to, archive);
  assert.equal(readFileSync(join(to, 'cards-id.ndjson'), 'utf8'), '{"id":1,"html":"«ピカチュウ»"}\n');
  assert.equal(readFileSync(join(to, 'sets-id.json'), 'utf8'), '{"SV1":[1,2]}');
  assert.throws(() => readFileSync(join(to, 'asia-id.html')));
});
