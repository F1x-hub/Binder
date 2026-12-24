import { useState } from 'react';
import { useAuth } from '@/lib/auth-state';
import { useOwned } from '@/lib/collection-state';
import { CARD_FORMS, DECK_FORMS, SET_FORMS, formatCardPrice, formatInteger, formatUsd, pluralWord, type WordForms } from '@/lib/format';
import { displayNames } from '@/lib/names';
import { imageFiles } from '@/lib/photo';
import { appUrl, openAppFromPopup } from '@/lib/tabs';
import { collectionTotals, newestFirst, useCardViewsState } from '@/lib/useCardViews';
import { useDecks } from '@/lib/useDecks';
import { UpdateBanner } from '@/popup/UpdateBanner';
import { BottomNav } from '@/ui/BottomNav';
import { Button } from '@/ui/Button';
import { CardCover } from '@/ui/CardCover';
import { cx } from '@/ui/cx';
import { ScanIcon, SlidersIcon } from '@/ui/Icons';
import { HeaderIconButton, PopupHeader } from '@/ui/PopupHeader';
import { Skeleton } from '@/ui/Skeleton';
import { StaleNotice } from '@/ui/StaleNotice';
import styles from './Home.module.css';

type Props = {
  /** Открыть сканер; файлы — если фото перетащили прямо на главную */
  onScan: (files?: File[]) => void;
  onSettings: () => void;
};

export function Home({ onScan, onSettings }: Props) {
  const { cards, ready, error, retry } = useOwned();
  const { views, pricesLoading } = useCardViewsState(cards, ready);
  const priced = views !== null && !pricesLoading;
  const totals = collectionTotals(views ?? cards.map((card) => ({ ...card, price: null })));
  const recent = newestFirst(views ?? []).slice(0, 4);
  const auth = useAuth();
  const decks = useDecks(auth.status === 'signed-in' ? auth.user.uid : null);
  const [dragging, setDragging] = useState(false);

  return (
    <div
      className={cx(styles.screen, dragging && styles.dragging)}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        const files = imageFiles(event.dataTransfer.files);
        if (files.length > 0) onScan(files);
      }}
    >
      <PopupHeader
        end={
          <HeaderIconButton label="Настройки" onClick={onSettings}>
            <SlidersIcon />
          </HeaderIconButton>
        }
      />
      {/* Только когда с обновлениями нужно что-то сделать, и один раз после обновления */}
      <UpdateBanner onOpenSettings={onSettings} />
      <StaleNotice popup />
      <main className={styles.main}>
        {error ? (
          // Альбом не загрузился: причина и «Обновить» вместо нулей и вечного «Загружаем альбом…»
          <section className={styles.error} role="alert">
            <h2 className={styles.errorTitle}>Альбом не загрузился</h2>
            <p className={styles.errorText}>{error}</p>
            <Button variant="link" onClick={retry}>
              Обновить
            </Button>
          </section>
        ) : (
          <section className={styles.value}>
            <div className={styles.label}>Стоимость коллекции</div>
            {/* Пока цены не пришли, сумма была бы неполной */}
            <div className={styles.amount}>{priced ? formatUsd(totals.value, true) : <Skeleton shape="text" width="4.4em" />}</div>
            {priced && totals.euro > 0 && (
              <div className={styles.label}>и {formatCardPrice({ u: null, e: totals.euro })} по ценам Cardmarket</div>
            )}
            <div className={styles.stats}>
              <Stat n={ready ? totals.copies : null} forms={CARD_FORMS} />
              <span className={styles.divider} aria-hidden="true" />
              <Stat n={ready ? totals.sets : null} forms={SET_FORMS} />
              {/* Пока колоды не пришли, их число не показываем, чтобы не мелькал «0 колод» */}
              {decks.status === 'ready' && (
                <>
                  <span className={styles.divider} aria-hidden="true" />
                  <Stat n={decks.decks.length} forms={DECK_FORMS} />
                </>
              )}
            </div>
          </section>
        )}

        <div className={styles.scan}>
          <Button start={<ScanIcon stroke={1.9} />} onClick={() => onScan()}>
            Сканировать карточки
          </Button>
          <div className={styles.hint}>или перетащи фото прямо в это окно</div>
        </div>

        {!error && (
          <section className={styles.recent}>
            <div className={styles.recentHead}>
              <h2 className={styles.recentTitle}>Недавно добавлены</h2>
              <a
                className={styles.textLink}
                href={appUrl('/library')}
                onClick={(event) => {
                  event.preventDefault();
                  void openAppFromPopup('/library');
                }}
              >
                Открыть альбом
              </a>
            </div>
            {recent.length > 0 ? (
              <div className={styles.recentGrid}>
                {recent.map((card) => {
                  const path = `/card/${encodeURIComponent(card.docId)}`;
                  return (
                    <a
                      key={card.docId}
                      className={styles.recentCard}
                      href={appUrl(path)}
                      aria-label={`${displayNames(card.name, card.englishName).primary}: открыть карточку`}
                      onClick={(event) => {
                        event.preventDefault();
                        void openAppFromPopup(path);
                      }}
                    >
                      <CardCover view={card} badge />
                      <span className={styles.recentPrice}>{formatCardPrice(card.price)}</span>
                    </a>
                  );
                })}
              </div>
            ) : (
              <p className={styles.empty}>
                {ready ? 'Здесь появятся карточки, которые ты отсканируешь.' : 'Загружаем альбом…'}
              </p>
            )}
          </section>
        )}
      </main>
      <BottomNav />
    </div>
  );
}

/** n null — альбом ещё грузится. */
function Stat({ n, forms }: { n: number | null; forms: WordForms }) {
  return (
    <div className={styles.stat}>
      <span className={styles.statNumber}>{n === null ? <Skeleton shape="text" width="1.6em" /> : formatInteger(n)}</span>
      <span className={styles.statWord}>{pluralWord(n ?? 0, forms)}</span>
    </div>
  );
}
