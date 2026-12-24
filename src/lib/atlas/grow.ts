import { additionsFor, saveAdditions, savedAdditions, type Additions } from '@/lib/atlas/additions';
import { extendAtlas, mergeSets } from '@/lib/atlas/extend';
import type { Atlas, AtlasSetInput } from '@/lib/atlas/format';
import { openAtlas, setAtlas } from '@/lib/atlas/load';
import type { TcgdexLanguage } from '@/lib/languages';
import { rarityOf } from '@/lib/rarity';

let writing: Promise<unknown> = Promise.resolve();

/** Дочитанное другой страницей, чего на этой ещё нет. */
const unseen = (atlas: Atlas, saved: readonly AtlasSetInput[]): AtlasSetInput[] =>
  saved.filter((set) => set.cards.some(({ id }) => atlas.find(id) < 0) || (set.partial === false && atlas.set(set.id)?.partial));

/** Редкость — теми же словами, что в готовом списке. У английских карт слова свои. */
const inOurWords = (lang: TcgdexLanguage, sets: readonly AtlasSetInput[]): readonly AtlasSetInput[] =>
  lang === 'en' ? sets : sets.map((set) => ({ ...set, cards: set.cards.map((card) => ({ ...card, rarity: rarityOf(card.rarity) ?? card.rarity })) }));

/**
 * Дописать карты в список на экране и в то, что хранит браузер. Пополняют его и суточная сверка, и открытый сет, который
 * читают с сайта, поэтому записи идут по одной и каждая берёт то, что записала прежняя.
 */
export function growAtlas(lang: TcgdexLanguage, found: readonly AtlasSetInput[] = [], note?: (saved: Additions) => Partial<Additions>): Promise<void> {
  const task = writing.then(async () => {
    const atlas = await openAtlas(lang);
    if (!atlas) return;
    const sets = inOurWords(lang, found);
    const saved = additionsFor(atlas, await savedAdditions(lang));
    if (sets.length > 0 || note) await saveAdditions(lang, { ...saved, ...note?.(saved), sets: mergeSets(saved.sets, sets) });
    const news = mergeSets(unseen(atlas, saved.sets), sets);
    if (news.length > 0) setAtlas(lang, extendAtlas(atlas, news));
  });
  writing = task.catch(() => undefined);
  return task;
}
