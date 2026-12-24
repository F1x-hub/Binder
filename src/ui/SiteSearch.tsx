import { useState } from 'react';
import { AsiaBusy } from '@/lib/asia-tw';
import { openAtlas } from '@/lib/atlas/load';
import { findOnSite, wantedFrom } from '@/lib/atlas/site';
import { CARD_FORMS, countLabel } from '@/lib/format';
import type { TcgdexLanguage } from '@/lib/languages';
import { Button } from '@/ui/Button';
import styles from './SiteSearch.module.css';

/** Чьи карты: «Новые индонезийские и тайские карты…» */
const WHOSE: Partial<Record<TcgdexLanguage, string>> = { id: 'индонезийские', th: 'тайские', 'zh-tw': 'тайваньские' };
const AND = new Intl.ListFormat('ru', { type: 'conjunction' });

/** Сколько страниц выдачи прочитать, по двадцать карт: просил человек, поэтому больше, чем у сканера. */
const PAGES = 10;

/**
 * Поиск на официальном сайте издания: новой карты в списке может ещё не быть (src/lib/atlas/site.ts). Только по кнопке: сайт
 * отвечает небыстро и закрывается, если спрашивать на каждую букву. Найденное встаёт в список, и поиск на экране видит его сам.
 */
export function SiteSearch({ langs, query, onFound }: { langs: readonly TcgdexLanguage[]; query: string; onFound?: () => void }) {
  /** Число — сколько карт добавилось */
  const [state, setState] = useState<'idle' | 'searching' | 'busy' | 'failed' | number>('idle');

  const search = async () => {
    setState('searching');
    try {
      const added = await Promise.all(
        langs.map(async (lang) => {
          const atlas = await openAtlas(lang);
          return atlas ? findOnSite(lang, wantedFrom(atlas, query), PAGES) : 0;
        }),
      );
      setState(added.reduce((sum, count) => sum + count, 0));
      onFound?.();
    } catch (error) {
      setState(error instanceof AsiaBusy ? 'busy' : 'failed');
    }
  };

  let text = `Новые ${AND.format(langs.map((lang) => WHOSE[lang]!))} карты раньше появляются на официальном сайте.`;
  let action: string | null = 'Искать на официальном сайте';
  if (state === 'searching') [text, action] = ['Ищем на официальном сайте…', null];
  else if (state === 'busy') [text, action] = ['Официальный сайт попросил паузу. Попробуй через минуту.', 'Попробовать снова'];
  else if (state === 'failed') [text, action] = ['Официальный сайт не ответил. Проверь интернет и попробуй ещё раз.', 'Попробовать снова'];
  else if (state === 0) [text, action] = ['На официальном сайте таких карт больше нет.', null];
  else if (state !== 'idle') [text, action] = [`С официального сайта добавлено: ${countLabel(state, CARD_FORMS)}.`, null];

  return (
    <div className={styles.row}>
      <p className={styles.text} role="status">
        {text}
      </p>
      {action && (
        <Button variant="link" className={styles.action} onClick={() => void search()}>
          {action}
        </Button>
      )}
    </div>
  );
}
