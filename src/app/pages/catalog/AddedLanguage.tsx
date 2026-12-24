import { useId } from 'react';
import type { CardLanguage } from '@/lib/languages';
import { ENGLISH_LIST_LANGUAGES } from '@/lib/set-cards';
import { LANGUAGE_FILTER_LABELS } from '@/lib/library-filters';
import { Select } from '@/ui/Select';
import styles from './AddedLanguage.module.css';

const LANGUAGES = ENGLISH_LIST_LANGUAGES.map((value) => ({ value, label: LANGUAGE_FILTER_LABELS[value].toLowerCase() }));

/** «Добавлять английские»: европейские издания лежат в том же списке, что и английские, и язык карты знает только человек. */
export function AddedLanguage({ value, onChange }: { value: CardLanguage; onChange: (value: CardLanguage) => void }) {
  const id = useId();
  return (
    <span className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        «+» добавляет
      </label>
      <Select<CardLanguage> id={id} variant="inline" value={value} options={LANGUAGES} onChange={onChange} />
    </span>
  );
}
