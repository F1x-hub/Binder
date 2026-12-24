import { memo } from 'react';
import { viewCover } from '@/lib/card-art';
import { viewNumber } from '@/lib/card-number';
import type { CardView } from '@/lib/card-view';
import { displayNames } from '@/lib/names';
import { CardImage, type CardImageProps } from '@/ui/CardImage';

type Props = {
  view: CardView;
  /** Значок языка в углу: у неанглийских карт */
  badge?: boolean;
  /**
   * Только известные сканы, без поиска в сети: на странице сета сотни чужих карт, а у индонезийских и тайских поиск —
   * это две страницы сайта и картинка в несколько мегабайт на карту
   */
  known?: boolean;
} & Pick<CardImageProps, 'fallback' | 'className'>;

/** Обложка карты альбома или сета. Карта не поменялась — и обложка заново не рисуется. */
export const CardCover = memo(function CardCover({ view, badge = false, known = false, ...rest }: Props) {
  const cover = viewCover(view);
  return (
    <CardImage
      {...cover}
      art={known ? null : cover.art}
      name={displayNames(view.name, view.englishName).primary}
      number={viewNumber(view)}
      lang={badge ? view.lang : undefined}
      {...rest}
    />
  );
});
