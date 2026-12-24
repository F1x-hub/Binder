import { useEffect, useRef } from 'react';
import { cx } from '@/ui/cx';
import { MinusIcon, PlusIcon } from '@/ui/Icons';
import styles from './CopyControl.module.css';
import type { Copies } from './useCopies';

/**
 * «+» на обложке карты сета. «+» всегда в одном и том же месте, поэтому подряд отмечать карты можно не глядя;
 * число копий и «−» появляются слева от него, когда карта есть в альбоме.
 */
export function CopyControl({ count, add, remove, confirming, failed, name, className }: Copies & { name: string; className?: string }) {
  const plus = useRef<HTMLButtonElement>(null);
  const minus = useRef<HTMLButtonElement>(null);
  /** «−» исчезает вместе с последней копией: фокус переходит на «+», а не теряется */
  const leaving = useRef(false);
  useEffect(() => {
    if (count === 0 && leaving.current) plus.current?.focus();
    leaving.current = false;
  }, [count]);

  return (
    <div className={cx(styles.control, count > 0 && styles.owned, confirming && styles.confirming, className)} role="group" aria-label={`${name}: копии в альбоме`}>
      {count > 0 && (
        <>
          <button
            ref={minus}
            type="button"
            className={cx(styles.button, styles.minus)}
            aria-label={confirming ? `Точно убрать ${name} из альбома` : count === 1 ? `Убрать ${name} из альбома` : `Убрать одну копию ${name}`}
            onClick={() => {
              leaving.current = document.activeElement === minus.current;
              remove();
            }}
          >
            {confirming ? 'Убрать?' : <MinusIcon size={16} stroke={2.4} />}
          </button>
          <span className={styles.count}>{count}</span>
        </>
      )}
      {failed && <span className={styles.failed}>Не вышло</span>}
      <button
        ref={plus}
        type="button"
        className={styles.button}
        aria-label={count > 0 ? `Ещё одна копия ${name}` : `Добавить ${name} в альбом`}
        title={count > 0 ? 'Ещё одна копия' : 'Добавить в альбом'}
        disabled={!add}
        onClick={add ?? undefined}
      >
        <PlusIcon size={18} stroke={2.4} />
      </button>
    </div>
  );
}
