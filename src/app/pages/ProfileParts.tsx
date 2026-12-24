import type { ReactNode } from 'react';
import { Link } from 'wouter';
import { viewNumber } from '@/lib/card-number';
import { formatCardPrice, formatUsd } from '@/lib/format';
import { displayNames } from '@/lib/names';
import type { CardView, collectionTotals } from '@/lib/useCardViews';
import { CardCover } from '@/ui/CardCover';
import styles from './ProfileParts.module.css';

type Totals = ReturnType<typeof collectionTotals>;

/**
 * Стоимость альбома: доллары по ценам TCGplayer, а карты, у которых есть только цена
 * Cardmarket (так у японских), — отдельно в евро, как в альбоме.
 */
export function valueParts(totals: Pick<Totals, 'value' | 'euro'>): { main: string; note: string | null } {
  const euro = formatCardPrice({ u: null, e: totals.euro });
  if (totals.value === 0 && totals.euro > 0) return { main: euro, note: 'по ценам Cardmarket' };
  return { main: formatUsd(totals.value, true), note: totals.euro > 0 ? `и ${euro} по Cardmarket` : null };
}

/** Число крупно и подпись под ним, как в шапке профиля из макета. */
export function Stat({ value, label, note }: { value: ReactNode; label: string; note?: string | null }) {
  return (
    <div className={styles.stat}>
      <span className={styles.statValue}>{value}</span>
      <span className={styles.statLabel}>{label}</span>
      {note && <span className={styles.statNote}>{note}</span>}
    </div>
  );
}

/** Дороже — раньше; цена в евро считается вровень с долларовой, карты без цены — в конце. */
export function byPrice(a: CardView, b: CardView): number {
  const price = (view: CardView) => view.price?.u ?? view.price?.e ?? -1;
  return price(b) - price(a);
}

type TileProps = {
  view: CardView;
  /** Своя карта ведёт на страницу карточки, чужая открывает просмотр */
  href?: string;
  onOpen?: () => void;
};

/** Высота подписи под картой вместе с отступом. */
export const CAPTION = 45;

/** Карта в сетке профиля: скан, имя (английское главным) и цена. Во всех блоках профиля одной величины. */
export function CardTile({ view, href, onOpen }: TileProps) {
  const names = displayNames(view.name, view.englishName);
  const label = `${names.primary}, ${viewNumber(view)}`;
  const image = <CardCover view={view} badge />;
  return (
    <figure className={styles.tile}>
      <div className={styles.imageWrap}>
        {href ? (
          <Link href={href} className={styles.open} aria-label={`${label}: открыть карточку`}>
            {image}
          </Link>
        ) : (
          <button type="button" className={styles.open} aria-label={`${label}: рассмотреть`} onClick={onOpen}>
            {image}
          </button>
        )}
        {view.count > 1 && <span className={styles.count}>×{view.count}</span>}
      </div>
      <figcaption className={styles.caption}>
        <span className={styles.name} title={names.secondary ?? undefined}>
          {names.primary}
        </span>
        <span className={styles.price}>{formatCardPrice(view.price)}</span>
      </figcaption>
    </figure>
  );
}
