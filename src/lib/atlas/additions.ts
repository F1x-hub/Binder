import type { Atlas, AtlasSetInput } from '@/lib/atlas/format';
import { cacheGet, cachePut } from '@/lib/kv-cache';
import type { TcgdexLanguage } from '@/lib/languages';

/** Карты, которых не было в списке при его сборке: их дочитал этот браузер (src/lib/atlas/refresh.ts, site.ts). */
export type Additions = {
  /** Список какой сборки пополняется */
  built: string;
  /** Когда список последний раз сверяли с источниками */
  checkedAt: number;
  /** Когда последний раз перечитывали сами добавленные сеты: у нового сета имена, HP и сканы появляются не сразу */
  readAt: number;
  /** Что уже прочитано: сколько карт обещал источник или когда он менялся */
  seen: Record<string, number>;
  sets: AtlasSetInput[];
};

const keyOf = (lang: TcgdexLanguage) => `atlas:added:${lang}`;

export const savedAdditions = (lang: TcgdexLanguage): Promise<Additions | undefined> => cacheGet<Additions>(keyOf(lang), Number.POSITIVE_INFINITY);
export const saveAdditions = (lang: TcgdexLanguage, additions: Additions): Promise<void> => cachePut(keyOf(lang), additions);

/** Отметка о чтении сета с официального сайта: сколько карт там было; с «:at» — когда смотрели. */
export const siteMark = (id: string): string => `al:${id}`;

/**
 * Пополнение для этого списка. С новой версией расширения приходит новый список, где дочитанное раньше уже есть: из прежнего
 * остаются только сеты, состава которых нет и в нём, — их читали с сайта карта за картой.
 */
export function additionsFor(atlas: Atlas, saved: Additions | undefined): Additions {
  if (saved?.built === atlas.built) return saved;
  const sets = (saved?.sets ?? []).filter(({ id, cards }) => {
    const own = atlas.set(id);
    return cards.length > 0 && (!own || own.partial);
  });
  const marks = sets.flatMap(({ id }) => [siteMark(id), `${siteMark(id)}:at`]).filter((key) => saved?.seen[key] !== undefined);
  return { built: atlas.built, checkedAt: 0, readAt: Date.now(), seen: Object.fromEntries(marks.map((key) => [key, saved!.seen[key]!])), sets };
}
