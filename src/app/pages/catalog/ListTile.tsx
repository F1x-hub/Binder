import { memo } from 'react';
import { Link } from 'wouter';
import type { Atlas } from '@/lib/atlas/format';
import { viewNumber } from '@/lib/card-number';
import type { CardView } from '@/lib/card-view';
import { formatCardPrice } from '@/lib/format';
import type { CardLanguage } from '@/lib/languages';
import type { CardPrice } from '@/lib/prices';
import { listedHref } from '@/lib/set-cards';
import { CardCover } from '@/ui/CardCover';
import { cx } from '@/ui/cx';
import { cardHref, nameLang, namesOf } from '../library/AlbumCard';
import { CopyControl } from './CopyControl';
import styles from './ListTile.module.css';
import { useCopies } from './useCopies';

export type ListRow = {
  /** Место карты в списке */
  index: number;
  card: CardView;
  /** Запись альбома, с которой работает «−»; null — карты в альбоме нет */
  record: CardView | null;
  /** Копий во всех записях этой карты: на разных языках, 1-е издание и Unlimited */
  copies: number;
  price: CardPrice | null;
};

type Props = ListRow & {
  atlas: Atlas;
  /** null — альбом ещё не пришёл: отмечать карты рано */
  uid: string | null;
  language: CardLanguage;
  /** Имя сета, когда рядом карты из разных: в поиске по всем спискам */
  setName?: string;
  /** Что вышло после «+» и «−», для скринридера */
  onChange: (message: string) => void;
};

/** Высота подписи вместе с отступом (ListTile.module.css): для пустых мест длинного списка (Chunks). */
export const TILE_CAPTION = 64;
/** Она же в поиске: имя карты в одну строку, под ним имя сета */
export const FOUND_CAPTION = 66;

/**
 * Карта списка на странице сета и в каталоге. Есть в альбоме — в полную силу и ведёт на свою страницу, нет — бледнее,
 * но узнаваемая: человек ищет её глазами. «+» добавляет её в альбом без скана.
 */
export const ListTile = memo(function ListTile({ atlas, uid, index, card, record, copies, language, price, setName, onChange }: Props) {
  const view = record ?? card;
  const name = namesOf(view).primary;
  const number = viewNumber(card);
  const state = useCopies({ uid: uid ?? '', atlas, index, language, copies, onChange: (result) => onChange(`${name}: ${result}`) });
  const owned = state.count > 0;
  return (
    <figure className={cx(styles.tile, !owned && styles.missing)}>
      <div className={styles.imageWrap}>
        <Link
          href={record ? cardHref(record) : listedHref(atlas.lang, card.listed!)}
          className={styles.cardLink}
          aria-label={`${name}, ${number}${owned ? '' : ', нет в альбоме'}: открыть карточку`}
        >
          {/* Значок языка — у карты другого издания: на странице японского сета японские все. В поиске — как в альбоме */}
          <CardCover view={view} badge={view.lang !== (setName === undefined ? atlas.lang : 'en')} known={!record} />
        </Link>
        {uid && <CopyControl {...state} name={name} />}
      </div>
      <figcaption className={cx(styles.caption, setName !== undefined && styles.found)}>
        <span className={styles.line}>
          {/* Код после дроби («028/30th-P») рядом с ценой не помещается, и он один на весь сет */}
          <span className={styles.number}>{number.replace(/\/.*\D.*$/, '')}</span>
          <span className={styles.price}>{price ? formatCardPrice(price) : ''}</span>
        </span>
        <span className={styles.name} title={[name, namesOf(view).secondary].filter(Boolean).join(' · ')} lang={nameLang(view)}>
          {name}
        </span>
        {setName !== undefined && (
          <span className={styles.set} title={setName}>
            {setName}
          </span>
        )}
      </figcaption>
    </figure>
  );
});
