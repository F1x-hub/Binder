import { describe, expect, it } from 'vitest';
import { CN_DATASET_URL } from '@/lib/cn-catalog';
import { decodeTurboStream } from '@/lib/pikaqian';
import { knownSetName } from '@/lib/set-names';
import { limitlessSetsFrom, pikaqianSetsFrom } from '@/lib/set-names-live';
import type { TcgdexLanguage } from '@/lib/languages';

/**
 * Покрытие таблицы английских имён сетов на настоящих списках. Новый сет, которого в таблице нет,
 * не ошибка (имя придёт из сети), поэтому проверяется доля; недостающие печатаются.
 */
const get = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response;
};

function coverage(catalog: TcgdexLanguage, sets: Array<{ id: string; name: string }>) {
  const missing = sets.filter((set) => !knownSetName({ catalog, lang: catalog, setId: set.id, setName: set.name }));
  console.info(`${catalog}: ${sets.length - missing.length} из ${sets.length}`, missing.map((set) => `${set.id} ${set.name}`).join(' · '));
  return missing.length;
}

describe('покрытие английских имён сетов', () => {
  it.each(['ja', 'zh-tw', 'id', 'th'] as const)('TCGdex %s', async (lang) => {
    const sets = (await (await get(`https://api.tcgdex.net/v2/${lang}/sets`)).json()) as Array<{ id: string; name: string }>;
    // CS1a…CSA в этих каталогах — пустые сеты КНР с именем «Triplet Beat», карт в них нет
    const real = sets.filter((set) => !/^CS(?:\d|A$)/.test(set.id));
    expect(coverage(lang, real)).toBeLessThanOrEqual(3);
  });

  it('КНР', async () => {
    const data = (await (await get(CN_DATASET_URL)).json()) as { collections: Array<{ commodityCode: string; name: string }> };
    expect(coverage('zh-cn', data.collections.map((set) => ({ id: set.commodityCode, name: set.name })))).toBeLessThanOrEqual(20);
  }, 120_000);

  it('Корея', async () => {
    const list = async (path: string) =>
      (await (await get(`https://api.github.com/repos/${path}`)).json()) as Array<{ name: string; type: string }>;
    const ids = [
      ...(await list('type-null/PTCG-database/contents/data_ko')).filter((entry) => entry.type === 'dir').map((entry) => entry.name),
      ...(await list('ce-dric/pokecard-kr/contents/src/data/sets')).flatMap((entry) => (entry.name.endsWith('.json') ? [entry.name.slice(0, -5)] : [])),
    ];
    // «none» и «no_set» — не сеты, а карты без сета
    const real = ids.filter((id) => id !== 'none' && id !== 'no_set');
    expect(coverage('ko', real.map((id) => ({ id, name: id })))).toBeLessThanOrEqual(5);
  });

  it('списки для новых сетов читаются', async () => {
    const limitless = limitlessSetsFrom(await (await get('https://limitlesstcg.com/cards/jp?translate=en')).text());
    expect(limitless.length).toBeGreaterThan(200);
    expect(limitless).toContainEqual(['mbg', 'MEGA Starter Set Mega Gengar ex']);
    const pikaqian = pikaqianSetsFrom(decodeTurboStream(await (await get('https://pikaqian.com/sets.data')).text()));
    expect(pikaqian.length).toBeGreaterThan(100);
    expect(pikaqian).toContainEqual(['csv1c', 'Eternal Birth']);
  });
});
