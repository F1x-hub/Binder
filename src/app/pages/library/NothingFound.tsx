import { Link } from 'wouter';
import { searchInCatalog } from '../catalog/catalog-state';
import styles from './NothingFound.module.css';

/** Под фильтры не подошла ни одна карта альбома. Искали по имени или номеру — та же карта ищется среди всех. */
export function NothingFound({ query, onReset }: { query: string; onReset: () => void }) {
  const search = query.trim();
  return (
    <section className={styles.panel} aria-label="Карточки">
      <p className={styles.text}>
        {search ? `По запросу «${search}» в альбоме ничего не нашлось.` : 'Под эти фильтры ни одна карточка не подходит.'}
      </p>
      {search && (
        <Link href="/catalog" className={styles.reset} onClick={() => searchInCatalog(search)}>
          Искать среди всех карт
        </Link>
      )}
      <button type="button" className={styles.reset} onClick={onReset}>
        Сбросить фильтры
      </button>
    </section>
  );
}
