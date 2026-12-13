import { useId } from 'react';
import { usePageTitle } from '@/app/usePageTitle';
import { UpdateBanner } from '@/popup/UpdateBanner';
import { UpdatesField } from '@/settings/UpdatesField';
import styles from './Page.module.css';
import own from './UpdatesTestPage.module.css';

/**
 * `#/updates` — только в сборке для тестового хаба (WXT_HUB_CHANNEL=test). Вход через Google
 * в ней не работает (OAuth-клиент привязан к настоящему ID), а настройки и главная поп-апа
 * открыты только участнику, поэтому раздел «Обновления» и полоса поп-апа здесь доступны без входа.
 */
export function UpdatesTestPage() {
  usePageTitle('Обновления');
  const titleId = useId();
  return (
    <>
      <h1 id={titleId} className={styles.title}>
        Обновления
      </h1>
      <p className={styles.heroMeta}>Сборка для проверки с тестовым хабом. Настоящую установку Binder она не задевает.</p>
      <UpdatesField labelledBy={titleId} />
      <h2 className={own.heading}>Полоса на главной поп-апа</h2>
      <p className={styles.heroMeta}>Появляется, когда нужно действие человека, и один раз после обновления. Сейчас её может не быть.</p>
      <div className={own.popup}>
        <UpdateBanner onOpenSettings={() => undefined} />
      </div>
    </>
  );
}
