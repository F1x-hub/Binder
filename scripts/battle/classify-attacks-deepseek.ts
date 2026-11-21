/**
 * Разметка остатка таблицы анимаций моделью DeepSeek: имена атак, которые словарь
 * (src/battle/cards/archetypes.ts) не узнал, раскладываются по архетипам одним проходом.
 * Результат — scripts/battle/attack-overrides.json ({имя: архетип}); его подхватывает
 * build-attack-anims.ts при следующей сборке таблицы. Словарь важнее разметки: если позже
 * словарь узнает имя, возьмётся он.
 *
 * Запуск решает владелец: ключ его, запрос платный (копейки, см. --dry-run).
 *   node scripts/battle/classify-attacks-deepseek.ts --input all.json --dry-run
 *     — только посчитать имена, токены и стоимость, без запросов
 *   DEEPSEEK_KEY=sk-… node scripts/battle/classify-attacks-deepseek.ts --input all.json
 * Без --input выгрузка TCGdex скачивается заново (около 9 МБ).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { archetypeByName } from '../../src/battle/cards/archetypes.ts';
import { attackNames, loadCards } from './build-attack-anims.ts';

const API = 'https://api.deepseek.com/chat/completions';
const MODEL = 'deepseek-flash';
const OUTPUT = fileURLToPath(new URL('./attack-overrides.json', import.meta.url));
const BATCH = 150;
/**
 * Цены deepseek-flash за миллион токенов, в долларах: вход — с api-docs.deepseek.com (20 ноября
 * 2026, в пик), выход — оценка сверху. Для --dry-run, на запрос не влияют.
 */
const PRICE_IN = 0.3;
const PRICE_OUT = 1.2;

const ARCHETYPES = [
  'punch', 'kick', 'bite', 'slash', 'tackle', 'tail', 'peck', 'fire', 'water', 'ice', 'lightning', 'grass', 'poison',
  'psychic', 'dark', 'rock', 'metal', 'dragon', 'wind', 'beam', 'projectile', 'sound', 'fairy', 'sleep', 'heal', 'buff',
  'summon', 'energy', 'finisher',
];

const SYSTEM = `You label Pokémon TCG attacks with one shared battle animation.
Animations: ${ARCHETYPES.join(', ')}.
punch/kick/bite/slash/tail/peck/tackle are physical hits by shape (slash also covers horns, stings, claws; tail covers whips, vines, grabs, hugs).
fire/water/ice/lightning/grass/poison/psychic/dark/rock/metal/dragon/fairy/wind are elemental effects; beam is a ray; projectile is something thrown or shot.
sound is a roar or song; sleep is drowsiness or paralysis; heal restores; buff powers up or defends; summon calls, searches or draws cards; energy moves or attaches Energy; finisher is an ultimate move.
Each item has the attack name and its effect text (may be empty). Pick the single best animation; use "tackle" for a plain physical attack.
Reply with JSON only: {"labels": {"<name>": "<animation>", ...}} with every name exactly as given.`;

function arg(flag: string): string | null {
  const at = process.argv.indexOf(flag);
  return at >= 0 ? (process.argv[at + 1] ?? null) : null;
}

type Item = { name: string; effect: string; count: number };

/** Неузнанные имена и по одному тексту эффекта на имя (самый короткий: контекста хватает, токенов меньше). */
function misses(cards: Awaited<ReturnType<typeof loadCards>>): Item[] {
  const names = attackNames(cards);
  const effects = new Map<string, string>();
  for (const card of cards) {
    for (const attack of (card as { attacks?: Array<{ name?: string | null; effect?: string | null } | null> } | null)?.attacks ?? []) {
      const name = attack?.name?.trim();
      if (!name) continue;
      const effect = (attack?.effect ?? '').trim();
      const known = effects.get(name);
      if (known === undefined || (effect && (known === '' || effect.length < known.length))) effects.set(name, effect);
    }
  }
  return [...names.values()]
    .filter(({ name }) => !archetypeByName(name))
    .map(({ name, count }) => ({ name, count, effect: (effects.get(name) ?? '').slice(0, 220) }))
    .sort((a, b) => b.count - a.count);
}

const tokens = (text: string) => Math.ceil(text.length / 3.5);

async function ask(key: string, batch: Item[]): Promise<Record<string, string>> {
  const user = JSON.stringify(batch.map(({ name, effect }) => ({ name, effect })));
  const response = await fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: MODEL,
      thinking: { type: 'disabled' },
      response_format: { type: 'json_object' },
      temperature: 0,
      max_tokens: 4000,
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: user },
      ],
    }),
  });
  if (!response.ok) throw new Error(`DeepSeek ответил ${response.status}`);
  const body = (await response.json()) as { choices?: Array<{ message?: { content?: string | null } }> };
  const parsed = JSON.parse(body.choices?.[0]?.message?.content ?? '{}') as { labels?: Record<string, string> };
  const labels: Record<string, string> = {};
  for (const [name, archetype] of Object.entries(parsed.labels ?? {})) {
    if (ARCHETYPES.includes(archetype) && batch.some((item) => item.name === name)) labels[name] = archetype;
  }
  return labels;
}

async function main() {
  const cards = await loadCards(arg('--input'), null);
  const items = misses(cards);
  const batches: Item[][] = [];
  for (let at = 0; at < items.length; at += BATCH) batches.push(items.slice(at, at + BATCH));
  const inTokens = batches.reduce((sum, batch) => sum + tokens(SYSTEM) + tokens(JSON.stringify(batch.map(({ name, effect }) => ({ name, effect })))), 0);
  const outTokens = items.reduce((sum, item) => sum + tokens(`"${item.name}": "projectile", `), 0) + 10 * batches.length;
  const cost = (inTokens * PRICE_IN + outTokens * PRICE_OUT) / 1e6;
  const attacks = items.reduce((sum, item) => sum + item.count, 0);
  console.log(`Неузнанных имён: ${items.length} (${attacks} атак), запросов: ${batches.length}`);
  console.log(`Токенов около ${inTokens} на вход и ${outTokens} на выход, стоимость около $${cost.toFixed(4)}`);
  if (process.argv.includes('--dry-run')) return;

  const key = process.env.DEEPSEEK_KEY?.trim();
  if (!key) throw new Error('Нужен ключ: DEEPSEEK_KEY=sk-…');
  const labels: Record<string, string> = existsSync(OUTPUT) ? JSON.parse(readFileSync(OUTPUT, 'utf8')) : {};
  for (const [index, batch] of batches.entries()) {
    Object.assign(labels, await ask(key, batch));
    console.log(`Запрос ${index + 1} из ${batches.length}: размечено ${Object.keys(labels).length}`);
    // Сохраняем после каждого запроса: если что-то упадёт, сделанное не пропадёт
    writeFileSync(OUTPUT, `${JSON.stringify(labels, null, 1)}\n`);
  }
  console.log(`Готово: ${OUTPUT}. Пересоберите таблицу: node scripts/battle/build-attack-anims.ts --input …`);
}

await main();
