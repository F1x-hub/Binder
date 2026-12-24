import type { ReactNode } from 'react';
import { Link } from 'wouter';
import { listedSet, setHref } from '@/lib/set-cards';
import { ForwardIcon } from '@/ui/Icons';
import styles from './SetLink.module.css';

/** Адрес страницы, где видны все карты сета, и те, которых в альбоме нет; null — такого сета в списках нет. */
export function setPage(key: string): string | null {
  const found = listedSet(key);
  return found && setHref(found.atlas, found.set);
}

/** «Все карты сета»: там остальные отмечают кнопкой «+», без скана. */
export function SetLink({ of, name, children = 'Все карты сета' }: { /** Ключ группы альбома (setKey) */ of: string; name: string; children?: ReactNode }) {
  const href = setPage(of);
  return href ? (
    <Link href={href} className={styles.link} aria-label={`${children}: ${name}`}>
      {children}
      <ForwardIcon size={16} stroke={2} />
    </Link>
  ) : null;
}
