import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Atlas, type AtlasCard, type AtlasData } from '@/lib/atlas/format';

const FIELDS = ['source', 'number', 'total', 'name', 'english', 'hp', 'types', 'dexIds', 'category', 'kind', 'rarity', 'illustrator', 'attacks', 'attacksEnglish', 'product', 'variants', 'scans', 'path', 'printed'] as const;
/** Сколько примеров каждого отличия показать: они берутся по всему списку, а не с его начала. */
const SHOWN = 6;
const examples = (list: readonly string[]) => list.filter((_, at) => at % Math.ceil(list.length / SHOWN) === 0).map((text) => `      ${text.slice(0, 200)}`);

/**
 * Чем пробная сборка отличается от списка, который лежит в расширении. Главное — пропавшие карты: по их ID лежат записи
 * в альбомах участников.
 */
export function compare(file: string, data: AtlasData): string[] {
  if (!existsSync(file)) return [];
  const cards = (atlas: Atlas) => new Map(Array.from({ length: atlas.size }, (_, at) => atlas.card(at)).map((card) => [card.id, card]));
  const before = cards(new Atlas(JSON.parse(gunzipSync(readFileSync(file)).toString('utf8')) as AtlasData));
  const after = cards(new Atlas(data));
  const line = (card: AtlasCard) => `${card.id} ${card.number}/${card.total ?? ''} ${card.name}${card.english === card.name ? '' : ` = ${card.english}`} [${card.set.name}]`;
  const changes = new Map<string, string[]>();
  const note = (what: string, text: string) => changes.set(what, [...(changes.get(what) ?? []), text]);
  for (const [id, card] of before) if (!after.has(id)) note('ПРОПАЛО', line(card));
  for (const [id, card] of after) {
    const old = before.get(id);
    if (!old) note('новых', line(card));
    else for (const field of FIELDS) if (String(old[field]) !== String(card[field])) note(field, `${id}: ${old[field]} → ${card[field]}`);
  }
  return changes.size === 0 ? ['  отличий от public/atlas нет'] : [...changes].flatMap(([what, list]) => [`  ${what}: ${list.length}`, ...examples(list)]);
}
