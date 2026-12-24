import { memo } from 'react';
import { Link } from 'wouter';
import { viewNumber } from '@/lib/card-number';
import { finishLabel } from '@/lib/card-version';
import { CONDITION_LABELS, setKey } from '@/lib/collection';
import { CARD_FORMS, countLabel, formatCardPrice } from '@/lib/format';
import { LANGUAGE_LABELS, htmlLang } from '@/lib/languages';
import { SORT_LABELS, type LibrarySort } from '@/lib/library-filters';
import { setNames } from '@/lib/set-names';
import type { CardView } from '@/lib/useCardViews';
import { CardCover } from '@/ui/CardCover';
import { Chunks } from '@/ui/Chunks';
import { RemoveButton, cardHref, nameLang, namesOf } from './AlbumCard';
import styles from './CardList.module.css';
import { setPage } from './SetLink';

type Props = { cards: readonly CardView[]; sort: LibrarySort; uid: string | null };

/** Список: карта, сет, язык, печать, состояние, копии и цена — по строке на карту. */
export function CardList({ cards, sort, uid }: Props) {
  return (
    <section className={styles.panel} aria-label="Список карточек">
      <div className={styles.head}>
        <h2 className={styles.title}>{SORT_LABELS[sort]}</h2>
        <span className={styles.muted}>{countLabel(cards.length, CARD_FORMS)}</span>
      </div>
      <div className={styles.scroll}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Карта</th>
              <th scope="col">Сет</th>
              <th scope="col">Язык</th>
              <th scope="col">Печать</th>
              <th scope="col">Состояние</th>
              <th scope="col" className={styles.numeric}>
                Копии
              </th>
              <th scope="col" className={styles.numeric}>
                Цена
              </th>
              {uid && (
                <th scope="col">
                  <span className={styles.srOnly}>Убрать</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            <Chunks items={cards} blank={{ as: 'tr', caption: ROW, columns: uid ? 8 : 7 }}>
              {(card) => <Row key={card.docId} card={card} uid={uid} />}
            </Chunks>
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Высота строки без черты: миниатюра и поля. */
const ROW = 72;

/** Рисуется заново, только если сама карта поменялась. */
const Row = memo(function Row({ card, uid }: { card: CardView; uid: string | null }) {
  const names = namesOf(card);
  const condition = card.condition ?? 'NM';
  return (
    <tr>
      <td>
        <div className={styles.cardCell}>
          <div className={styles.thumb} aria-hidden="true">
            <CardCover view={card} />
          </div>
          <div className={styles.cardText}>
            <Link href={cardHref(card)} className={styles.name} lang={nameLang(card)}>
              {names.primary}
            </Link>
            <span className={styles.sub}>
              {viewNumber(card)}
              {names.secondary && (
                <>
                  {' · '}
                  {/* Второе имя — напечатанное, на языке карты */}
                  <span lang={htmlLang(card.lang)}>{names.secondary}</span>
                </>
              )}
            </span>
          </div>
        </div>
      </td>
      <td className={styles.set}>
        <SetCell card={card} />
      </td>
      <td title={LANGUAGE_LABELS[card.lang].card}>{LANGUAGE_LABELS[card.lang].short}</td>
      <td>{finishLabel(card.variant, card.version)}</td>
      <td title={CONDITION_LABELS[condition]}>{condition}</td>
      <td className={styles.numeric}>{card.count}</td>
      <td className={styles.numeric}>{formatCardPrice(card.price)}</td>
      {uid && (
        <td className={styles.action}>
          <RemoveButton uid={uid} card={card} name={names.primary} />
        </td>
      )}
    </tr>
  );
});

/** Сет в таблице: английское имя, под ним оригинальное. Нажатие открывает все карты сета. */
function SetCell({ card }: { card: CardView }) {
  const set = setNames(card);
  const href = setPage(setKey(card));
  return (
    <div className={styles.setCell}>
      {href ? (
        <Link href={href} className={styles.setName} lang={set.lang} title={`Все карты сета ${set.primary}`}>
          {set.primary}
        </Link>
      ) : (
        <span lang={set.lang}>{set.primary}</span>
      )}
      {set.secondary && (
        <span className={styles.sub} lang={set.secondaryLang}>
          {set.secondary}
        </span>
      )}
    </div>
  );
}
