import { useRef, useState, type CSSProperties, type ReactNode, type SyntheticEvent } from 'react';
import { cardArt, type ArtCard } from '@/lib/card-art';
import { LANGUAGE_LABELS, type CardLanguage } from '@/lib/languages';
import { limitlessImage, type LimitlessRef } from '@/lib/limitless';
import { usePrefersPhoto } from '@/lib/my-photos';
import { pictureUrls } from '@/lib/tcgdex';
import { cx } from '@/ui/cx';
import { useCardArt } from '@/ui/useCardArt';
import styles from './CardImage.module.css';

export type CardImageProps = {
  /** Адрес скана в TCGdex без размера и формата (или готовый файл другой базы) */
  image?: string;
  /** Другие известные адреса скана, лучшие первыми: если image нет или он не загрузился */
  pictures?: readonly string[];
  /** Где взять скан в Limitless TCG, если в других местах его нет или он не загрузился */
  limitless?: LimitlessRef | null;
  /**
   * Что известно о карте, чтобы найти её скан в сети (src/lib/card-art.ts), если ни один
   * известный скан не загрузился. Ищется только видимая карта.
   */
  art?: ArtCard | null;
  /**
   * Своё фото: вырезка из фото сканера или фото из Google Drive участника. Показывается,
   * если скана нет ни в одной базе, или вместо скана, если для этой карты выбрано «Моё фото».
   */
  thumb?: string | null;
  name: string;
  /** Номер для текстовой заглушки */
  number?: string;
  /** Язык карты: у неанглийских — значок в углу, английские без значка (их в альбоме большинство) */
  lang?: CardLanguage;
  quality?: 'low' | 'high';
  /** Что показать вместо таблички с именем, если скана нет ни в одной базе (недостающая карта в биндере) */
  fallback?: ReactNode;
  className?: string;
};

/** Пока скан грузится, на его месте видна карта серого цвета, а у крупного — его же миниатюра (CardImage.module.css). */
const showLoaded = (event: SyntheticEvent<HTMLImageElement>) => {
  event.currentTarget.dataset.loaded = '';
};

/**
 * Карта: известные сканы по порядку (pictureUrls в src/lib/tcgdex.ts: миниатюре — самый быстрый, крупно — самый
 * чёткий), потом скан, найденный в сети (src/lib/card-art.ts), потом своё фото, а если нет и его (карта друга,
 * другой браузер) — табличка с именем и номером. Пока скан ищется, видно своё фото или табличка.
 * Если для карты выбрано «Моё фото» (src/lib/my-photos.ts), своё фото идёт первым.
 */
export function CardImage({ image, pictures = [], limitless, art, thumb, name, number, lang, quality = 'low', fallback, className }: CardImageProps) {
  const mine = usePrefersPhoto(thumb);
  const frame = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const firstOf = (size: 'low' | 'high') =>
    [mine ? thumb : null, ...pictureUrls([image, ...pictures], size), limitless ? limitlessImage(limitless, size === 'high' ? 'LG' : 'SM') : null].find(
      (source): source is string => Boolean(source) && !failed.has(source!),
    ) ?? null;
  const knownSrc = firstOf(quality);
  // В сети ищем, только если ни один известный скан не загрузился и карту хоть кто-то может знать
  const query = !knownSrc && cardArt.covers(art) ? art : null;
  const found = useCardArt(query, frame);
  const foundSrc = found ? (quality === 'high' ? found.high : found.low) : null;
  const src = knownSrc ?? (foundSrc && !failed.has(foundSrc) ? foundSrc : null);
  // Миниатюра крупной карты обычно уже в кэше браузера: пока грузится большой скан, карта видна сразу
  const under = quality === 'high' && src && src !== thumb ? (knownSrc ? firstOf('low') : found?.low) : null;
  const broken = (source: string) => {
    setFailed((previous) => new Set(previous).add(source));
    if (query && source === foundSrc) cardArt.forget(query);
  };
  // Заглушка тоже в рамке той же формы, что карта: за рамкой следит поиск скана
  if (!src && !thumb && fallback !== undefined) {
    return (
      <div ref={frame} className={cx(styles.frame, className)}>
        {fallback}
      </div>
    );
  }
  return (
    <div ref={frame} className={cx(styles.frame, className)}>
      {src ? (
        <img
          key={src}
          src={src}
          alt={name}
          loading={quality === 'high' ? 'eager' : 'lazy'}
          fetchPriority={quality === 'high' ? 'high' : 'auto'}
          decoding="async"
          className={cx(styles.image, src === thumb && styles.photo)}
          style={under && under !== src ? ({ '--under': `url("${under}")` } as CSSProperties) : undefined}
          onLoad={showLoaded}
          onError={() => broken(src)}
        />
      ) : thumb ? (
        <img src={thumb} alt={name} className={cx(styles.image, styles.photo)} />
      ) : (
        <div className={styles.text} role="img" aria-label={number ? `${name}, ${number}` : name}>
          <span className={styles.textName}>{name}</span>
          {number && <span className={styles.textNumber}>{number}</span>}
        </div>
      )}
      {lang && lang !== 'en' && (
        <span className={styles.badge} title={LANGUAGE_LABELS[lang].card}>
          {LANGUAGE_LABELS[lang].short}
        </span>
      )}
    </div>
  );
}
