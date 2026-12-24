// Источники списка всех карт (public/atlas): скачивает выгрузки в папку, по которой его собирает build.ts.
//   node scripts/atlas/sources.mjs <папка> [источник,источник…] [--refresh]
// Скачанное второй раз не берётся (кроме --refresh): сборку можно повторять без сети.
// Источники: tcgdex, typenull, korea, tcgcsv, cn, cedric, limitless, limitless-en, asia, toplo, species. Что в них и где они врут — SOURCES.md.
import { existsSync, mkdirSync, readFileSync, writeFileSync, createWriteStream } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { unpackPages } from './asia-archive.mjs';
import { newKoreanCards } from './korea-site.mjs';

const args = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
const refresh = process.argv.includes('--refresh');
const [root, wantedArg = 'tcgdex,typenull,korea,tcgcsv,cn,cedric,limitless,limitless-en,asia,toplo,species'] = args;
if (!root) throw new Error('Нужна папка: node scripts/atlas/sources.mjs .output/atlas-src');
const wanted = new Set(wantedArg.split(','));

// Без браузерного User-Agent TCGCSV отвечает 403
const BROWSER = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36' };
const started = Date.now();
const seconds = () => Math.round((Date.now() - started) / 1000);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Ответ с повторами; отказ (403, 429, 5xx) — пауза, потом ещё раз, не больше четырёх раз. */
async function get(url, init = {}) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, { signal: AbortSignal.timeout(120_000), ...init }).catch((error) => ({ ok: false, status: error.name }));
    if (response.ok) return response;
    if (response.status === 404) return null;
    if (attempt >= 3) throw new Error(`${url}: ${response.status}`);
    await sleep(3000 * (attempt + 1));
  }
}

async function pool(items, size, task) {
  let next = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (next < items.length) await task(items[next++]);
    }),
  );
}

const folder = (name) => {
  const path = join(root, name);
  mkdirSync(path, { recursive: true });
  return path;
};
const missing = (path) => refresh || !existsSync(path);

// ---- TCGdex: все карты каталога одним поиском GraphQL ----

async function tcgdex() {
  const out = folder('tcgdex');
  const GQL = 'https://api.tcgdex.net/v2/graphql';
  // rarity отдельно: у карты без редкости сервер отдаёт null вместо всей карты
  const FIELDS = 'id localId name image hp types dexId category stage suffix illustrator trainerType energyType attacks { name }';
  const PER_PAGE = 4000;
  const all = async (lang, fields) => {
    const cards = [];
    for (let page = 1; ; page++) {
      const query = `{ cards(filters: { id: "-" }, pagination: { page: ${page}, itemsPerPage: ${PER_PAGE} }) @locale(lang: "${lang}") { ${fields} } }`;
      const response = await get(GQL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) });
      const parsed = await response.json();
      if (!parsed.data?.cards) throw new Error(`${lang}: ${JSON.stringify(parsed.errors ?? parsed).slice(0, 200)}`);
      cards.push(...parsed.data.cards);
      if (parsed.data.cards.length < PER_PAGE) return cards;
    }
  };
  const jobs = [];
  for (const lang of ['ja', 'zh-tw', 'id', 'th', 'en']) {
    if (missing(join(out, `all-${lang}.json`))) jobs.push(async () => writeFileSync(join(out, `all-${lang}.json`), JSON.stringify(await all(lang, FIELDS))));
    if (missing(join(out, `rarity-${lang}.json`)))
      jobs.push(async () => writeFileSync(join(out, `rarity-${lang}.json`), JSON.stringify((await all(lang, 'id rarity')).filter(Boolean))));
    // Печати (обычная, голо, реверс) — отдельно: вместе с остальными полями сервер отвечает слишком долго
    if (missing(join(out, `variants-${lang}.json`)))
      jobs.push(async () => writeFileSync(join(out, `variants-${lang}.json`), JSON.stringify((await all(lang, 'id variants { normal reverse holo firstEdition }')).filter(Boolean))));
    if (missing(join(out, `sets-${lang}.json`)))
      jobs.push(async () => writeFileSync(join(out, `sets-${lang}.json`), await (await get(`https://api.tcgdex.net/v2/${lang}/sets`)).text()));
  }
  await pool(jobs, 3, (job) => job());
  // Дата выхода, серия и сокращение сета есть только в карточке сета
  for (const lang of ['ja', 'zh-tw', 'id', 'th', 'en']) {
    const file = join(out, `set-info-${lang}.json`);
    if (!missing(file)) continue;
    const info = {};
    await pool(JSON.parse(readFileSync(join(out, `sets-${lang}.json`), 'utf8')), 6, async (set) => {
      const response = await get(`https://api.tcgdex.net/v2/${lang}/sets/${encodeURIComponent(set.id)}`);
      if (!response) return;
      const { releaseDate, serie, abbreviation, cardCount, name } = await response.json();
      info[set.id] = { name, releaseDate, serie: serie?.id, serieName: serie?.name, abbreviation: abbreviation?.official, official: cardCount?.official };
    });
    writeFileSync(file, JSON.stringify(info));
  }
}

// ---- type-null/PTCG-database: официальные базы Японии, Кореи, Тайваня и английская ----

let dump = null;
const typenull = () => (dump ??= loadTypenull());
async function loadTypenull() {
  const out = folder('typenull');
  const want = ['data_ko', 'data_jp', 'data_tc', 'data_en'];
  if (!want.some((name) => missing(join(out, `${name}.ndjson`)))) return;
  const response = await get('https://codeload.github.com/type-null/PTCG-database/tar.gz/refs/heads/main');
  const stream = Readable.fromWeb(response.body).pipe(createGunzip());
  const targets = Object.fromEntries(want.map((name) => [name, createWriteStream(join(out, `${name}.ndjson`))]));
  const text = (block, from, to) => block.subarray(from, to).toString('utf8').replace(/\0.*$/s, '');
  let buffer = Buffer.alloc(0);
  let entry = null;
  let longName = null;
  const finish = (file) => {
    const body = Buffer.concat(file.chunks);
    if (file.type === 'L') longName = body.toString('utf8').replace(/\0.*$/s, '');
    else if (file.type === 'x') longName = /\d+ path=([^\n]+)\n/.exec(body.toString('utf8'))?.[1] ?? longName;
    else if (file.keep) {
      const path = file.name.split('/').slice(1).join('/');
      targets[path.split('/')[0]].write(`${JSON.stringify(path)}\t${body.toString('utf8').replace(/\r?\n\s*/g, ' ')}\n`);
    }
  };
  for await (const chunk of stream) {
    buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;
    let at = 0;
    for (;;) {
      if (!entry) {
        if (buffer.length - at < 512) break;
        const block = buffer.subarray(at, at + 512);
        at += 512;
        const name = text(block, 0, 100);
        if (!name) continue;
        const size = parseInt(text(block, 124, 136).trim() || '0', 8);
        const type = String.fromCharCode(block[156]);
        const prefix = text(block, 345, 500);
        entry = { name: prefix ? `${prefix}/${name}` : name, type, left: size, pad: (512 - (size % 512)) % 512, chunks: [] };
        if (longName && type !== 'L' && type !== 'x') [entry.name, longName] = [longName, null];
        const top = entry.name.split('/')[1];
        entry.keep = (type === '0' || type === '\0') && want.includes(top) && entry.name.endsWith('.json');
        entry.read = entry.keep || type === 'L' || type === 'x';
      }
      if (entry.left > 0) {
        const take = Math.min(entry.left, buffer.length - at);
        if (take === 0) break;
        if (entry.read) entry.chunks.push(Buffer.from(buffer.subarray(at, at + take)));
        at += take;
        entry.left -= take;
        if (entry.left > 0) break;
      }
      if (buffer.length - at < entry.pad) break;
      at += entry.pad;
      finish(entry);
      entry = null;
    }
    buffer = buffer.subarray(at);
  }
  await Promise.all(Object.values(targets).map((target) => new Promise((resolve) => target.end(resolve))));
}

// ---- Корея: открытый каталог, где есть и карты, которых официальный сайт не показывает, и новые карты сайта ----

async function korea() {
  const out = folder('korea');
  for (const name of ['series', 'series-legacy']) {
    const file = join(out, `${name}.json`);
    if (missing(file)) writeFileSync(file, await (await get(`https://raw.githubusercontent.com/digital-card-binder/digital-card-binder.github.io/main/data/${name}.json`)).text());
  }
  const file = join(out, 'site.ndjson');
  if (!missing(file)) return;
  // Со страниц сайта — только то, чего нет в выгрузке type-null
  await typenull();
  const known = new Set([...readFileSync(join(root, 'typenull/data_ko.ndjson'), 'utf8').matchAll(/"ko_id": ?"([^"]+)"/g)].map((match) => match[1]));
  const cards = await newKoreanCards(known, async (id) => (await get(`https://pokemoncard.co.kr/cards/detail/${id}`, { headers: BROWSER })).text());
  writeFileSync(file, cards.map((card) => `${JSON.stringify(card.path)}\t${JSON.stringify(card)}\n`).join(''));
}

// ---- TCGplayer через TCGCSV: 85 — японские карты, 3 — английские ----

async function tcgcsv() {
  const out = folder('tcgcsv');
  for (const category of [85, 3]) {
    const file = join(out, `${category}.json`);
    if (!missing(file)) continue;
    const base = `https://tcgcsv.com/tcgplayer/${category}`;
    const groups = (await (await get(`${base}/groups`, { headers: BROWSER })).json()).results;
    const result = [];
    await pool(groups, 8, async (group) => {
      const response = await get(`${base}/${group.groupId}/products`, { headers: BROWSER });
      result.push({ ...group, products: response ? (await response.json()).results : [] });
    });
    writeFileSync(file, JSON.stringify(result));
  }
}

// ---- Китайские карты для КНР и корейские сеты ce-dric ----

async function cn() {
  const file = join(folder('cn'), 'infos.json');
  if (missing(file)) writeFileSync(file, await (await get('https://raw.githubusercontent.com/duanxr/PTCG-CHS-Datasets/main/ptcg_chs_infos.json')).text());
}

async function cedric() {
  const out = folder('cedric');
  const list = await (await get('https://api.github.com/repos/ce-dric/pokecard-kr/contents/src/data/sets')).json();
  await pool(
    list.filter((entry) => entry.type === 'file' && entry.name.endsWith('.json') && missing(join(out, entry.name))),
    4,
    async (entry) => writeFileSync(join(out, entry.name), await (await get(entry.download_url)).text()),
  );
}

// ---- Limitless: номера, японские и английские имена карт по сетам ----

async function limitless() {
  const out = folder('limitless');
  const index = join(out, 'sets-jp.html');
  if (missing(index)) writeFileSync(index, await (await get('https://limitlesstcg.com/cards/jp')).text());
  const codes = [...new Set([...readFileSync(index, 'utf8').matchAll(/href="\/cards\/jp\/([A-Za-z0-9-]{1,12})"/g)].map((match) => match[1]))];
  // Их страницы, а не API: по две сразу
  await pool(codes, 2, async (code) => {
    for (const [suffix, query] of [['ja', ''], ['en', '&translate=en']]) {
      const file = join(out, `${code}.${suffix}.html`);
      if (!missing(file)) continue;
      const response = await get(`https://limitlesstcg.com/cards/jp/${code}?display=list&show=all${query}`);
      writeFileSync(file, response ? await response.text() : '');
    }
  });
}

/** Английские сеты Limitless: по ним видно, у каких карт есть скан на их CDN — он отвечает в разы быстрее TCGdex. */
async function limitlessEnglish() {
  const out = folder('limitless-en');
  const index = join(out, 'sets.html');
  if (missing(index)) writeFileSync(index, await (await get('https://limitlesstcg.com/cards')).text());
  const codes = new Set([...readFileSync(index, 'utf8').matchAll(/href="\/cards\/([A-Z0-9]{1,6})"/g)].map((match) => match[1]));
  await pool([...codes], 2, async (code) => {
    const file = join(out, `${code}.html`);
    if (!missing(file)) return;
    const response = await get(`https://limitlesstcg.com/cards/${code}?display=list&show=all`);
    writeFileSync(file, response ? await response.text() : '');
  });
}

// ---- Сайт Pokémon Asia: форма поиска со всеми сетами; страницы карт — из архива, новые читает asia-pages.mjs ----

let forms = null;
const asiaForms = () =>
  (forms ??= pool(['tw', 'id', 'th'], 1, async (region) => {
    const file = join(folder('asia'), `asia-${region}.html`);
    if (missing(file)) writeFileSync(file, await (await get(`https://asia.pokemon-card.com/${region}/card-search/`)).text());
  }));

async function asia() {
  await asiaForms();
  unpackPages(folder('asia'));
}

// ---- toplo.id: индонезийские карты вместе с секретными и промо, которых официальный сайт не показывает ----

/** Карты со страницы сета: они лежат в данных Next.js, которые страница получает кусками. */
function toploCards(html) {
  const data = [...html.matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g)].map((match) => JSON.parse(`"${match[1]}"`)).join('');
  const cards = new Map();
  for (const { index, 1: id } of data.matchAll(/\{"id":(\d+),"gameCode":"pokemon"/g)) {
    let [depth, inText, at] = [0, false, index];
    for (; at < data.length; at++) {
      if (data[at] === '\\') at++;
      else if (data[at] === '"') inText = !inText;
      else if (!inText && data[at] === '{') depth++;
      else if (!inText && data[at] === '}' && --depth === 0) break;
    }
    const { number, name, rarity, variant, category, evolutionStage: stage, trainerSubtype: trainer, hp, type, pokedexNumber: dex, illustrator, attributes, releaseDate: date, image } = JSON.parse(data.slice(index, at + 1));
    cards.set(id, { number, name, rarity, variant, category, stage, trainer, hp, type, dex, illustrator, attacks: (attributes?.attacks ?? []).map((attack) => attack.name), date, image });
  }
  return [...cards.values()];
}

async function toplo() {
  await asiaForms();
  const codes = [...readFileSync(join(root, 'asia/asia-id.html'), 'utf8').matchAll(/class="expansionCode" value="([^"]+)"/g)].map((match) => match[1]);
  const out = folder('toplo');
  // Их страницы, а не API: по одной в секунду
  await pool([...new Set(codes)], 1, async (code) => {
    const file = join(out, `${code}.json`);
    if (!missing(file)) return;
    const response = await get(`https://www.toplo.id/expansions/${code.toLowerCase()}`, { headers: BROWSER });
    writeFileSync(file, JSON.stringify(response ? toploCards(await response.text()) : []));
    await sleep(1000);
  });
}

// ---- Имена видов покемонов на всех языках ----

async function species() {
  const out = folder('species');
  const base = 'https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv';
  for (const name of ['pokemon_species_names.csv', 'languages.csv']) {
    const file = join(out, name);
    if (missing(file)) writeFileSync(file, await (await get(`${base}/${name}`)).text());
  }
  // Традиционные иероглифы в упрощённые: по ним имена Тайваня подходят картам КНР
  const file = join(out, 'TSCharacters.txt');
  if (missing(file)) writeFileSync(file, await (await get('https://raw.githubusercontent.com/BYVoid/OpenCC/master/data/dictionary/TSCharacters.txt')).text());
}

const SOURCES = { tcgdex, typenull, korea, tcgcsv, cn, cedric, limitless, 'limitless-en': limitlessEnglish, asia, toplo, species };
await Promise.all(
  Object.entries(SOURCES)
    .filter(([name]) => wanted.has(name))
    .map(async ([name, load]) => {
      await load();
      console.log(`${name}: готово, ${seconds()} с`);
    }),
);
