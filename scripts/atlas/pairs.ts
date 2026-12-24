import type { AtlasCardInput } from '@/lib/atlas/format';
import { isPokemon } from './merge';
import { plain } from './read';

type Cards = readonly AtlasCardInput[];

/** Верным считается имя, которое подходит хотя бы в стольких сетах из всех, где карта есть. */
const COVERED = 0.7;

/**
 * Какому японскому имени тренера или энергии равно своё. По номеру их не сверить: корейские сеты перечисляют тренеров
 * по своему алфавиту. Состав сета общий, поэтому пара — карта того же вида и художника, а из нескольких подходящих
 * верную называют остальные сеты: одно имя встречается в десятках сетов, и верное подходит в каждом.
 * known — уже известные пары: plain(своё имя) → японское имя.
 */
export function pairNames(sets: ReadonlyArray<{ own: Cards; twin: Cards }>, known: ReadonlyMap<string, string> = new Map()): Map<string, string> {
  const artist = (card: AtlasCardInput) => plain(card.illustrator);
  const agree = (a: string | null, b: string | null) => !a || !b || a === b;
  // Инструмент у старых корейских карт записан предметом: «아이템»
  const kind = (card: AtlasCardInput) => (card.kind === 'Tool' ? 'Item' : card.kind);
  const result = new Map(known);
  const spelled = new Map<string, string>();
  // Своё имя → в каждом сете: какие японские имена подходят
  const options = new Map<string, Array<Set<string>>>();
  for (const { own, twin } of sets) {
    const others = twin.filter((card) => !isPokemon(card));
    for (const card of others) spelled.set(plain(card.name), card.name);
    const seen = new Set<string>();
    for (const card of own) {
      const name = plain(card.name);
      if (isPokemon(card) || !name || seen.has(`${name}|${artist(card)}`)) continue;
      seen.add(`${name}|${artist(card)}`);
      const fits = others.filter((other) => agree(kind(card), kind(other)) && agree(artist(card), artist(other)));
      if (fits.length > 0) options.set(name, [...(options.get(name) ?? []), new Set(fits.map((other) => plain(other.name)))]);
    }
  }
  const taken = new Set([...known.values()].map(plain));
  const open = new Set([...options.keys()].filter((name) => !result.has(name)));
  for (;;) {
    // Лучшее свободное имя для каждого: где подходит чаще, а при равенстве — где выбор был уже
    const best = [...open].flatMap((name) => {
      const scores = new Map<string, { sets: number; weight: number }>();
      const places = options.get(name)!;
      for (const place of places) {
        const free = [...place].filter((other) => !taken.has(other));
        for (const other of free) {
          const score = scores.get(other) ?? { sets: 0, weight: 0 };
          scores.set(other, { sets: score.sets + 1, weight: score.weight + 1 / free.length });
        }
      }
      const [first, second] = [...scores].sort((a, b) => b[1].sets - a[1].sets || b[1].weight - a[1].weight);
      if (!first || first[1].sets < places.length * COVERED) return [];
      return [{ name, other: first[0], weight: first[1].weight, lead: second ? first[1].weight - second[1].weight * (second[1].sets === first[1].sets ? 1 : 0.5) : first[1].weight + 1 }];
    });
    if (best.length === 0) return result;
    best.sort((a, b) => b.lead - a.lead || b.weight - a.weight);
    // Сначала все, у кого выбора не осталось; когда таких нет — одно самое ясное
    const sure = best.filter(({ lead, weight }) => lead > weight);
    let added = 0;
    for (const { name, other, lead } of sure.length > 0 ? sure : best.slice(0, 1)) {
      if (taken.has(other)) continue;
      if (sure.length === 0 && lead <= 0) return result;
      result.set(name, spelled.get(other)!);
      taken.add(other);
      open.delete(name);
      added++;
    }
    if (added === 0) return result;
  }
}
