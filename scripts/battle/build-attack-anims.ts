/**
 * Таблица «атака → анимация» для боя: src/battle/cards/attack-anims.json.
 *
 * Берёт все английские карты TCGdex одним запросом GraphQL (около 9 МБ, без пагинации; часть
 * атак без имени приходит с ошибкой в `errors` — это нормально), отбрасывает TCG Pocket
 * и раскладывает имена атак по словарю архетипов (src/battle/cards/archetypes.ts).
 * В таблицу идут только узнанные имена: ключ — нормализованное английское имя, значение — архетип.
 * Что словарь не узнал, в таблицу не пишется: в бою у такой атаки общая анимация по типу энергии.
 *
 * Запуск (Node 24 сам понимает TypeScript):
 *   node scripts/battle/build-attack-anims.ts                 — скачать выгрузку и собрать таблицу
 *   node scripts/battle/build-attack-anims.ts --input all.json — собрать из сохранённой выгрузки
 *   node scripts/battle/build-attack-anims.ts --save all.json  — заодно сохранить выгрузку
 *   node scripts/battle/build-attack-anims.ts --misses 60      — показать 60 частых неузнанных имён
 *   node scripts/battle/build-attack-anims.ts --overrides scripts/battle/attack-overrides.json
 *     — добавить разметку остатка (например, из classify-attacks-deepseek.ts): {имя: архетип}
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { archetypeByName, attackNameKey } from '../../src/battle/cards/archetypes.ts';

const GRAPHQL = 'https://api.tcgdex.net/v2/graphql';
const QUERY = '{ cards { id category types stage hp attacks { name damage cost effect } abilities { name effect } trainerType effect } }';
const OUTPUT = fileURLToPath(new URL('../../src/battle/cards/attack-anims.json', import.meta.url));
const DEFAULT_OVERRIDES = fileURLToPath(new URL('./attack-overrides.json', import.meta.url));

const ARCHETYPES = new Set([
  'punch', 'kick', 'bite', 'slash', 'tackle', 'tail', 'peck', 'fire', 'water', 'ice', 'lightning', 'grass', 'poison',
  'psychic', 'dark', 'rock', 'metal', 'dragon', 'wind', 'beam', 'projectile', 'sound', 'fairy', 'sleep', 'heal', 'buff',
  'summon', 'energy', 'finisher',
]);

type RawAttack = { name?: string | null } | null;
type RawCard = { id: string; category?: string | null; attacks?: RawAttack[] | null } | null;

function arg(flag: string): string | null {
  const at = process.argv.indexOf(flag);
  return at >= 0 ? (process.argv[at + 1] ?? null) : null;
}

/** Карты TCG Pocket цифровые: сеты P-A, A1…B2a (то же правило, что isPocketId в src/lib/tcgdex.ts). */
const isPocket = (id: string) => /^(?:P-A|[AB]\d)/.test(id);

export async function loadCards(input: string | null, save: string | null): Promise<RawCard[]> {
  let body: { data?: { cards?: RawCard[] } };
  if (input) {
    body = JSON.parse(readFileSync(input, 'utf8'));
  } else {
    const response = await fetch(GRAPHQL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: QUERY }),
    });
    if (!response.ok) throw new Error(`TCGdex GraphQL: ${response.status}`);
    const text = await response.text();
    if (save) writeFileSync(save, text);
    body = JSON.parse(text);
  }
  return body.data?.cards ?? [];
}

/** Все имена атак английских карт покемонов (без TCG Pocket): имя → сколько раз встречается. */
export function attackNames(cards: RawCard[]): Map<string, { name: string; count: number }> {
  const names = new Map<string, { name: string; count: number }>();
  for (const card of cards) {
    if (!card || isPocket(card.id) || card.category !== 'Pokemon') continue;
    for (const attack of card.attacks ?? []) {
      const name = attack?.name?.trim();
      if (!name) continue;
      const key = attackNameKey(name);
      const entry = names.get(key) ?? { name, count: 0 };
      entry.count += 1;
      names.set(key, entry);
    }
  }
  return names;
}

function readOverrides(path: string | null): Map<string, string> {
  const file = path ?? (existsSync(DEFAULT_OVERRIDES) ? DEFAULT_OVERRIDES : null);
  if (!file) return new Map();
  const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>;
  const map = new Map<string, string>();
  for (const [name, archetype] of Object.entries(raw)) {
    if (ARCHETYPES.has(archetype)) map.set(attackNameKey(name), archetype);
  }
  return map;
}

async function main() {
  const cards = await loadCards(arg('--input'), arg('--save'));
  const names = attackNames(cards);
  const overrides = readOverrides(arg('--overrides'));

  const table: Record<string, string> = {};
  const byArchetype = new Map<string, number>();
  const misses: Array<{ name: string; count: number }> = [];
  let attacks = 0;
  let known = 0;
  let fromOverrides = 0;
  for (const [key, { name, count }] of names) {
    attacks += count;
    const archetype = archetypeByName(name) ?? overrides.get(key) ?? null;
    if (!archetype) {
      misses.push({ name, count });
      continue;
    }
    if (!archetypeByName(name)) fromOverrides += 1;
    table[key] = archetype;
    known += count;
    byArchetype.set(archetype, (byArchetype.get(archetype) ?? 0) + count);
  }

  const sorted = Object.fromEntries(Object.entries(table).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  const json = `${JSON.stringify(sorted)}\n`;
  writeFileSync(OUTPUT, json);

  const percent = (part: number, whole: number) => `${((100 * part) / Math.max(whole, 1)).toFixed(1)}%`;
  const entries = Object.keys(table).length;
  console.log(`Атак: ${attacks}, узнано ${known} (${percent(known, attacks)})`);
  console.log(`Разных имён: ${names.size}, узнано ${entries} (${percent(entries, names.size)}), из разметки остатка ${fromOverrides}`);
  console.log(`attack-anims.json: ${entries} записей, ${(Buffer.byteLength(json) / 1024).toFixed(1)} КБ`);
  for (const [archetype, count] of [...byArchetype].sort((a, b) => b[1] - a[1])) console.log(`  ${archetype}: ${count}`);
  const show = Number(arg('--misses') ?? 0);
  if (show > 0) {
    misses.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    console.log(`Не узнаны, частые (${misses.length} имён):`);
    console.log(misses.slice(0, show).map((miss) => `${miss.name} (${miss.count})`).join(', '));
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
