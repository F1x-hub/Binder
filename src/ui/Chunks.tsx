import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { cx } from '@/ui/cx';
import { watchSeen } from '@/ui/seen';
import styles from './Chunks.module.css';

/** Карт в одной части: в обычном окне это три-четыре ряда сетки. */
const SIZE = 24;
/** За сколько пикселей до экрана часть рисуется по-настоящему. */
const MARGIN = 1200;
/** Наблюдается каждое восьмое пустое место и последнее: прыжок прокрутки в середину части тоже должен быть замечен. */
const WATCHED = 8;

type Props<T> = {
  items: readonly T[];
  /** Элемент списка, с key */
  children: (item: T, index: number) => ReactNode;
  /**
   * Пустое место: тот же тег и та же высота, что у настоящего элемента, иначе прокрутка прыгает. Высота — карта и
   * caption пикселей подписи под ней, а у строки (row) и у строки таблицы (tr, columns колонок) — caption.
   */
  blank: { as: 'li' | 'div' | 'tr'; caption: number; className?: string; columns?: number; row?: boolean };
  /** Первая часть нарисована сразу (по умолчанию). Ложь — для списков, которые точно ниже экрана */
  eager?: boolean;
};

/**
 * Длинный список карт: рядом с экраном элементы настоящие, дальше — пустые места той же величины. Полоса прокрутки
 * и раскладка от этого не меняются, а страница на 1776 карт рисует не 23 тысячи элементов, а две. Один раз
 * нарисованная часть такой и остаётся.
 */
export function Chunks<T>({ items, children, blank, eager = true }: Props<T>) {
  const chunks = useMemo(() => {
    const parts: T[][] = [];
    for (let start = 0; start < items.length; start += SIZE) parts.push(items.slice(start, start + SIZE));
    return parts;
  }, [items]);
  return chunks.map((part, index) => (
    <Chunk key={index} items={part} start={index * SIZE} eager={eager && index === 0} blank={blank}>
      {children}
    </Chunk>
  ));
}

function Chunk<T>({ items, start, eager, blank: { as: Tag, caption, className, columns, row }, children }: Props<T> & { start: number }) {
  const [near, setNear] = useState(eager);
  const places = useRef(new Map<number, Element>());
  const count = items.length;
  useEffect(() => {
    if (near) return;
    const stops = [...places.current.values()].map((place) => watchSeen(place, MARGIN, () => setNear(true)));
    return () => stops.forEach((stop) => stop());
  }, [near, count]);
  if (near) return items.map((item, index) => children(item, start + index));
  return items.map((_, index) => (
    <Tag
      key={index}
      aria-hidden="true"
      className={cx(Tag === 'tr' ? styles.row : row ? styles.line : styles.card, className)}
      style={{ '--caption': `${caption}px` } as CSSProperties}
      ref={
        index % WATCHED === 0 || index === count - 1
          ? (element: Element | null) => {
              if (element) places.current.set(index, element);
              else places.current.delete(index);
            }
          : undefined
      }
    >
      {columns ? <td colSpan={columns} /> : null}
    </Tag>
  ));
}
