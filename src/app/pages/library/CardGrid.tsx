import { CARD_FORMS, countLabel } from '@/lib/format';
import { SORT_LABELS, groupBySet, setCountLabel, type LibrarySort } from '@/lib/library-filters';
import type { CardView } from '@/lib/useCardViews';
import { Chunks } from '@/ui/Chunks';
import { AlbumCard, CAPTION } from './AlbumCard';
import styles from './CardGrid.module.css';
import { SetLink } from './SetLink';

type Props = { cards: readonly CardView[]; sort: LibrarySort; uid: string | null };

/**
 * Сетка: при сортировке по номеру — по сетам, как раньше; при сортировке по цене или дате
 * группы разорвали бы порядок, поэтому карты идут одной сеткой.
 */
export function CardGrid({ cards, sort, uid }: Props) {
  if (sort !== 'number') {
    return (
      <section className={styles.panel} aria-label={SORT_LABELS[sort]}>
        <div className={styles.head}>
          <h2 className={styles.title}>{SORT_LABELS[sort]}</h2>
          <span className={styles.muted}>{countLabel(cards.length, CARD_FORMS)}</span>
        </div>
        <Grid cards={cards} uid={uid} />
      </section>
    );
  }
  return (
    <>
      {groupBySet(cards).map((group, index) => (
        <section key={group.key} className={styles.panel} aria-label={group.set.primary}>
          <div className={styles.head}>
            <h2 className={styles.title} lang={group.set.lang}>
              {group.set.primary}
            </h2>
            {group.set.secondary && (
              <span className={styles.muted} lang={group.set.secondaryLang}>
                {group.set.secondary}
              </span>
            )}
            <span className={styles.muted}>
              {group.printedTotal && group.note === null
                ? setCountLabel(group.cards, group.printedTotal)
                : countLabel(group.cards.length, CARD_FORMS)}
            </span>
            {group.note && <span className={styles.muted}>{group.note}</span>}
            <span className={styles.toSet}>
              <SetLink of={group.key} name={group.set.primary} />
            </span>
          </div>
          <Grid cards={group.cards} uid={uid} eager={index < EAGER_SETS} />
        </section>
      ))}
    </>
  );
}

/** Сколько первых сетов нарисовать сразу: в каждом бывает и одна карта. */
const EAGER_SETS = 4;

function Grid({ cards, uid, eager }: { cards: readonly CardView[]; uid: string | null; eager?: boolean }) {
  return (
    <ul className={styles.grid}>
      <Chunks items={cards} eager={eager} blank={{ as: 'li', caption: CAPTION }}>
        {(card) => (
          <li key={card.docId} className={styles.item}>
            <AlbumCard card={card} uid={uid} />
          </li>
        )}
      </Chunks>
    </ul>
  );
}
