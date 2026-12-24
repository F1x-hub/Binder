import { useMemo } from 'react';
import { SetRow } from '@/app/pages/catalog/SetRow';
import { listedGroup, placeOf } from '@/lib/atlas/listed';
import { setKey } from '@/lib/collection';
import { useOwned } from '@/lib/collection-state';
import { listedSet, ownedPlaces } from '@/lib/set-cards';
import styles from './AddedSets.module.css';

/** Сколько сетов предложить: на странице биндера бывают карты из девяти. */
const SHOWN = 3;

/**
 * После скана: сеты добавленных карт. Человек и так знает, какие ещё карты этого сета у него есть, и отмечает их там
 * кнопкой «+», а не фотографирует. Сеты, из которых добавлено больше карт, — первыми.
 */
export function AddedSets({ docIds, onOpen }: { docIds: readonly string[]; /** Поп-ап: страница открывается во вкладке */ onOpen?: (path: string) => void }) {
  const { cards } = useOwned();
  const sets = useMemo(() => {
    const ids = new Set(docIds);
    const found = cards.filter(({ docId }) => ids.has(docId)).flatMap((card) => {
      const place = placeOf(card);
      // Самой карты в списке может и не быть, а её сет там есть: его состав прочитается с сайта, когда сет откроют
      return (place ? { atlas: place.atlas, set: place.atlas.sets[place.atlas.setIndex[place.index]!]! } : listedSet(setKey(card))) ?? [];
    });
    return [...Map.groupBy(found, ({ set }) => set).values()]
      .sort((a, b) => b.length - a.length)
      .slice(0, SHOWN)
      .map(([first]) => first!);
  }, [cards, docIds]);
  const owned = useMemo(() => new Map(sets.map(({ atlas }) => [atlas, ownedPlaces(atlas, cards)])), [sets, cards]);
  if (sets.length === 0) return null;
  return (
    <section className={styles.panel} aria-labelledby="added-sets">
      <h2 id="added-sets" className={styles.title}>
        {sets.length === 1 ? 'Есть ещё карты из этого сета?' : 'Есть ещё карты из этих сетов?'}
      </h2>
      <p className={styles.text}>Открой сет и отметь их кнопкой «+»: фотографировать не нужно.</p>
      <ul className={styles.sets}>
        {sets.map(({ atlas, set }) => (
          <li key={listedGroup(atlas, set)}>
            <SetRow atlas={atlas} set={set} places={owned.get(atlas)!.get(set.index) ?? []} mixed onOpen={onOpen} />
          </li>
        ))}
      </ul>
    </section>
  );
}
