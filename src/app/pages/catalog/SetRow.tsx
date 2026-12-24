import { memo } from 'react';
import { Link } from 'wouter';
import type { Atlas, AtlasSet } from '@/lib/atlas/format';
import { atlasSetRef } from '@/lib/atlas/query';
import { LANGUAGE_LABELS } from '@/lib/languages';
import { coverOf, listCard, setCount, setHref } from '@/lib/set-cards';
import { setNames } from '@/lib/set-names';
import { CardCover } from '@/ui/CardCover';
import { cx } from '@/ui/cx';
import { AlbumIcon, ForwardIcon } from '@/ui/Icons';
import styles from './SetRow.module.css';

type Props = {
  atlas: Atlas;
  set: AtlasSet;
  /** Места карт сета, которые есть в альбоме; null — альбом ещё не пришёл */
  places: readonly number[] | null;
  /** Строка под именем вместо оригинального имени, кода и года */
  note?: string;
  /** Рядом сеты разных изданий и лет: «Black Bolt» есть и английский, и японский */
  mixed?: boolean;
  /** Открыть страницу сета самим, а не ссылкой: поп-ап открывает её во вкладке */
  onOpen?: (path: string) => void;
  className?: string;
};

/** Код сета, если он что-то говорит: у колод из каталога TCGplayer вместо кода номер товара. */
export const setCodeOf = (atlas: Atlas, { id, code }: AtlasSet) => code ?? (atlas.lang === 'en' || /^tp\d+$/.test(id) ? null : id);

/** Сет строкой: по чему его узнать, сколько его карт в альбоме, и ссылка на все его карты. */
export const SetRow = memo(function SetRow({ atlas, set, places, note, mixed = false, onOpen, className }: Props) {
  const names = setNames(atlasSetRef(atlas.lang, set));
  const cover = coverOf(atlas, set);
  const count = setCount(atlas, set, places ?? []);
  const share = Math.min(100, (count.owned / count.total) * 100);
  const code = setCodeOf(atlas, set);
  const href = setHref(atlas, set);
  const row = (
    <>
      <span className={styles.thumb} aria-hidden="true">
        {cover < 0 ? <AlbumIcon size={22} /> : <CardCover view={listCard(atlas, cover)} />}
      </span>
      <span className={styles.text}>
        <span className={styles.name} lang={names.lang}>
          {names.primary}
          {mixed && atlas.lang !== 'en' && ` · ${LANGUAGE_LABELS[atlas.lang].short}`}
        </span>
        <span className={styles.note}>
          {note ?? (
            <>
              {[code, mixed && set.date?.slice(0, 4)].filter(Boolean).join(' · ')}
              {names.secondary && names.secondary !== code && (
                <span lang={names.secondaryLang}>
                  {code && ' · '}
                  {names.secondary}
                </span>
              )}
            </>
          )}
        </span>
        {count.owned + count.secret > 0 && !set.partial && (
          <span className={styles.track} aria-hidden="true">
            <span className={styles.fill} style={{ width: `${share}%` }} />
          </span>
        )}
      </span>
      {/* Весь состав неполного сета прочитается, когда его откроют: сколько в нём карт, пока неизвестно */}
      {set.partial ? (
        places && places.length > 0 && <span className={styles.count}>есть {places.length}</span>
      ) : (
        <span className={styles.count} aria-label={`в альбоме ${count.owned} из ${count.total}`}>
          {places && places.length > 0 ? `${count.owned} / ${count.total}` : count.total}
          {count.secret > 0 && ` · +${count.secret}`}
        </span>
      )}
      <ForwardIcon size={18} stroke={2} />
    </>
  );
  return onOpen ? (
    <button type="button" className={cx(styles.row, styles.button, className)} onClick={() => onOpen(href)}>
      {row}
    </button>
  ) : (
    <Link href={href} className={cx(styles.row, className)}>
      {row}
    </Link>
  );
});
