/**
 * Карты официального сайта Pokémon Asia, которых не знает TCGdex: node scripts/atlas/asia-pages.mjs <папка источников>.
 *
 * Берёт промо и сеты, в которых у списка public/atlas есть карты без скана или чью выдачу дочитали не до конца. Читает выдачу
 * сета — чтобы знать, какие карты в нём есть и где их сканы, — и страницу каждой карты, которой TCGdex не знает. Всё складывается
 * в <папка>/asia: sets-{tw,id,th}.json — карты сетов по порядку, cards-{…}.ndjson — страницы карт (только их содержание),
 * asia-{…}.html — форма поиска со всеми сетами. Прочитанное второй раз не читается, поэтому прерванный запуск продолжают той же
 * командой. В конце прочитанное складывается в архив репозитория (asia-archive.mjs). Сборка списков (build.ts) берёт его сама.
 *
 * Сайт закрывается (403) на минуту, если просить больше сотни страниц в минуту: здесь — одна страница в 0,8 секунды.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { Atlas } from '../../src/lib/atlas/format.ts';
import { packPages, unpackPages } from './asia-archive.mjs';
import { pagesByNumber, pagesToRead } from './places.ts';

const root = process.argv[2];
if (!root) throw new Error('Не названа папка источников');
const folder = join(root, 'asia');
mkdirSync(folder, { recursive: true });
unpackPages(folder);

const LANGS = { tw: 'zh-tw', id: 'id', th: 'th' };
const STEP = 800;
let next = 0;

async function page(path) {
  for (;;) {
    const turn = Math.max(next, Date.now());
    next = turn + STEP;
    await new Promise((done) => setTimeout(done, turn - Date.now()));
    const response = await fetch(`https://asia.pokemon-card.com${path}`).catch(() => null);
    if (response?.ok) return response.text();
    if (response && response.status !== 403 && response.status !== 429 && response.status < 500) throw new Error(`${path}: ${response.status}`);
    console.log(`${new Date().toLocaleTimeString()} ${path}: ${response?.status ?? 'нет связи'}, ждём`);
    next = Date.now() + 90_000;
  }
}

const read = (file, empty) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : empty);
const count = (html, name) => Number(new RegExp(`class="${name}">[^<\\d]*(\\d+)`).exec(html)?.[1] ?? 0);
/** Карта от имени до ссылки на её сет, без шапки и меню сайта. */
const body = (html) => html.slice(html.indexOf('<h1 class="pageHeader cardDetail">'), html.indexOf('</section>', html.indexOf('class="expansionLinkColumn"')));
/** Номера карты: у карты из двух частей их два («182/130 , 183/130»), у карты без номера — ни одного. */
const numbersIn = (html) => [...(/class="collectorNumber">([^<]*)</.exec(html)?.[1] ?? '').matchAll(/(\d+)\s*\//g)].map((match) => Number(match[1]));

const jobs = [];
const stores = {};
for (const [region, lang] of Object.entries(LANGS)) {
  const form = await page(`/${region}/card-search/`);
  writeFileSync(join(folder, `asia-${region}.html`), form);
  const atlas = new Atlas(JSON.parse(gunzipSync(readFileSync(`public/atlas/${lang}.gz`)).toString('utf8')));
  const known = new Map(atlas.sets.map((set) => [set.id, { set, cards: atlas.cardsOf(set) }]));
  const cards = join(folder, `cards-${region}.ndjson`);
  const lines = existsSync(cards) ? readFileSync(cards, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
  // Прочитанные страницы и номера карт на них. В тайваньской выгрузке номер страницы — он же в имени скана
  const numbers = new Map(lines.map(({ id, html }) => [id, numbersIn(html)]));
  if (region === 'tw') {
    for (const { path, number } of [...known.values()].flatMap((one) => one.cards)) {
      const id = Number(/[a-z]{2}(\d{8})\.png$/.exec(path ?? '')?.[1]);
      if (id && !numbers.has(id)) numbers.set(id, Number(number) ? [Number(number)] : []);
    }
  }
  const sets = join(folder, `sets-${region}.json`);
  const orders = read(sets, {});
  stores[region] = { cards, numbers, sets };
  for (const [, code] of form.matchAll(/class="expansionCode" value="([^"]*)"/g)) {
    const { set, cards: listed = [] } = known.get(code) ?? {};
    const own = new Set(listed.filter((card) => card.source === 'catalog').map((card) => Number(card.number)));
    const isRead = set && !set.partial && listed.length > 0 && !orders[code]?.includes(null) && listed.every((card) => card.scans || card.path);
    if (!isRead || /-P$/.test(code)) jobs.push({ region, code, own, date: set?.date ?? '9' });
  }
}
// Сначала новые: их и покупают
jobs.sort((a, b) => b.date.localeCompare(a.date));
console.log(`Сетов: ${jobs.map(({ region, code }) => `${region} ${code}`).join(', ')}`);

let done = 0;
let lost = 0;

/** Сайт отвечает дольше, чем пауза между страницами: ждать каждую по очереди незачем. */
async function readCards(region, code, wanted) {
  const { cards, numbers } = stores[region];
  const queue = [...wanted];
  const reader = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      const html = await page(`/${region}/card-search/detail/${id}/`).catch((error) => String(error));
      const isCard = html.includes('pageHeader cardDetail');
      // Одна пропавшая страница не обрывает чтение: следующий запуск спросит её снова
      numbers.set(id, isCard ? numbersIn(html) : []);
      if (isCard) {
        appendFileSync(cards, `${JSON.stringify({ id, html: body(html) })}\n`);
        done++;
      } else {
        lost++;
        console.log(`${region} ${code}: страницы карты ${id} нет: ${html.slice(0, 80)}`);
      }
    }
  };
  await Promise.all([reader(), reader(), reader()]);
  return wanted.length;
}

for (const { region, code, own } of jobs) {
  const { numbers, sets } = stores[region];
  const orders = read(sets, {});
  const list = (html) => [...new Set([...html.matchAll(new RegExp(`/${region}/card-search/detail/(\\d+)/`, 'g'))].map((match) => Number(match[1])))];
  const first = await page(`/${region}/card-search/list/?expansionCodes=${code}`);
  const total = count(first, 'resultNumber');
  if (orders[code]?.length !== total || orders[code].includes(null)) {
    const ids = list(first);
    for (let at = 2; at <= count(first, 'resultTotalPages'); at++) ids.push(...list(await page(`/${region}/card-search/list/?expansionCodes=${code}&pageNo=${at}`)));
    orders[code] = [...new Set(ids)];
    if (orders[code].length !== total) console.log(`${region} ${code}: на сайте ${total}, в выдаче ${orders[code].length}`);
    writeFileSync(sets, JSON.stringify(orders));
  }
  // Где чья карта, видно по нескольким страницам (places.ts): читать нужно те, которых не знает TCGdex
  const numbersOf = (id) => numbers.get(id) ?? null;
  let fresh = 0;
  for (let wanted = pagesToRead(orders[code], numbersOf); wanted.length > 0; wanted = pagesToRead(orders[code], numbersOf)) fresh += await readCards(region, code, wanted);
  fresh += await readCards(region, code, [...pagesByNumber(orders[code], numbersOf)].filter(([number, id]) => !own.has(number) && !numbers.has(id)).map(([, id]) => id));
  console.log(`${new Date().toLocaleTimeString()} ${region} ${code}: карт ${orders[code].length}, новых ${fresh}, всего прочитано ${done}`);
}
packPages(folder);
console.log(`Готово: прочитано ${done}, не открылось ${lost}`);
