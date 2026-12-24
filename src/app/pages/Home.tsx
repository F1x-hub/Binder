import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { handOffToScanner } from '@/app/scan-handoff';
import { usePageTitle } from '@/app/usePageTitle';
import { useAuth } from '@/lib/auth-state';
import { CLUB, clubList } from '@/lib/club';
import { useOwned } from '@/lib/collection-state';
import type { Deck } from '@/lib/decks';
import { DECK_SIZE } from '@/lib/deck-rules';
import { CARD_FORMS, DECK_FORMS, SET_FORMS, countLabel, formatCardPrice, formatInteger, formatUsd } from '@/lib/format';
import { displayNames } from '@/lib/names';
import { imageFiles } from '@/lib/photo';
import { collectionTotals, newestFirst, useCardViewsState, type CardView } from '@/lib/useCardViews';
import { useClubMembers } from '@/lib/useClub';
import { useDecks, type DecksState } from '@/lib/useDecks';
import { Button } from '@/ui/Button';
import { CardCover } from '@/ui/CardCover';
import { EmptyState } from '@/ui/EmptyState';
import { ForwardIcon, PlusIcon, ScanIcon } from '@/ui/Icons';
import { Skeleton, SkeletonArea } from '@/ui/Skeleton';
import { useFeedAlbums, useFriendViews, type Report } from './FeedAlbums';
import { FeedPanel, type FeedOwner } from './FeedPanel';
import { FriendCardViewer } from './FriendCardViewer';
import page from './Page.module.css';
import styles from './Home.module.css';

/** Сколько своих карт показывать в «Недавно добавлены» и сколько колод в списке. */
const RECENT = 6;
const DECKS_SHOWN = 4;

/**
 * Главная вкладки (#/home): сюда ведут логотип, пустой адрес и вход. Слева — что нового у друзей,
 * справа — своя коллекция, быстрый скан, недавние карты и колоды.
 *
 * Своих чтений Firestore у главной нет сверх тех, что делают альбом, «Друзья» и колоды: свой альбом
 * и колоды — те же подписки, участники и альбомы друзей — с прошлого раза, а изменения дочитываются
 * следом (src/lib/useClub.ts), цены — из общего кэша.
 */
export function Home() {
  usePageTitle('Главная');
  const auth = useAuth();
  const uid = auth.status === 'signed-in' ? auth.user.uid : null;
  const { cards, ready, error, retry } = useOwned();
  const { views, pricesLoading } = useCardViewsState(cards, ready);
  const decks = useDecks(uid);
  const dragging = usePhotoDrop();

  if (error) {
    return (
      <EmptyState variant="page" tone="error" title="Альбом не загрузился" action={<Button onClick={retry}>Обновить</Button>}>
        {error}
      </EmptyState>
    );
  }

  return (
    <>
      <h1 className={styles.srOnly}>Главная</h1>
      <div className={styles.layout}>
        <div className={styles.feed}>
          <FriendsFeed myUid={uid} />
        </div>
        <aside className={styles.side} aria-label="Моя коллекция">
          <CollectionPanel views={views} priced={!pricesLoading} ready={ready} empty={ready && cards.length === 0} decks={decks} />
          <ScanPanel dragging={dragging} />
          {!(ready && cards.length === 0) && <RecentPanel views={views} />}
          <DecksPanel decks={decks} />
        </aside>
      </div>
      {dragging && (
        <div className={styles.dropOverlay} aria-hidden="true">
          <ScanIcon size={40} stroke={1.6} />
          <span className={styles.dropTitle}>Отпусти фото — откроется сканер</span>
        </div>
      )}
    </>
  );
}

/* ---------- Лента друзей ---------- */

function FriendsFeed({ myUid }: { myUid: string | null }) {
  const [, navigate] = useLocation();
  const club = useClubMembers();
  const others = useMemo(() => (club.status === 'ready' ? club.value.filter((member) => member.uid !== myUid) : null), [club, myUid]);
  const { sources, report, warning } = useFeedAlbums(others);
  const [open, setOpen] = useState<{ owner: FeedOwner; view: CardView } | null>(null);
  const mine = useOwned();

  if (club.status === 'error') {
    return (
      <EmptyState
        variant="page"
        tone="error"
        art="friends"
        title="Лента не загрузилась"
        action={<Button onClick={() => clubList.retry(CLUB)}>Обновить</Button>}
      >
        Не получилось загрузить участников клуба. Проверь интернет и обнови ленту.
      </EmptyState>
    );
  }

  if (others?.length === 0) {
    return (
      <EmptyState
        variant="page"
        art="friends"
        title="Друзей пока нет"
        action={
          <Button start={<PlusIcon size={16} stroke={2.2} />} onClick={() => navigate('/friends')}>
            Пригласить друга
          </Button>
        }
      >
        Здесь будет видно, какие карты добавляют друзья. Позови их в клуб по коду приглашения.
      </EmptyState>
    );
  }

  return (
    <>
      {others?.map(({ uid }) => <AlbumSource key={uid} uid={uid} report={report} />)}
      {sources === null ? (
        <FeedSkeleton />
      ) : (
        <FeedPanel
          title="Что нового у друзей"
          sources={sources}
          showOwner
          onOpen={(owner, view) => setOpen({ owner, view })}
          empty="Когда друзья добавят карты в альбомы, они появятся здесь."
          warning={warning}
        />
      )}
      <FriendCardViewer
        view={open?.view ?? null}
        owner={open?.owner.displayName ?? ''}
        mine={open ? mine.byId.has(open.view.docId) : false}
        onClose={() => setOpen(null)}
      />
    </>
  );
}

/** Альбом друга для ленты: ничего не рисует, отдаёт карты наверх. */
function AlbumSource({ uid, report }: { uid: string; report: Report }) {
  useFriendViews(uid, report);
  return null;
}

function FeedSkeleton() {
  return (
    <SkeletonArea label="Загружаю ленту друзей…" className={styles.panel}>
      <h2 className={styles.panelTitle}>Что нового у друзей</h2>
      <div className={styles.feedRows}>
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className={styles.feedRow}>
            <Skeleton shape="circle" width={40} height={40} />
            <div className={styles.feedRowText}>
              <Skeleton shape="text" width={row % 2 ? '14em' : '18em'} />
              <div className={styles.feedThumbs}>
                {[0, 1, 2].map((card) => (
                  <Skeleton key={card} shape="card" />
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
    </SkeletonArea>
  );
}

/* ---------- Правая колонка ---------- */

function CollectionPanel({
  views,
  priced,
  ready,
  empty,
  decks,
}: {
  views: CardView[] | null;
  priced: boolean;
  ready: boolean;
  empty: boolean;
  decks: DecksState;
}) {
  const totals = views ? collectionTotals(views) : null;
  const meta = totals
    ? [
        countLabel(totals.copies, CARD_FORMS),
        countLabel(totals.sets, SET_FORMS),
        // Пока колоды не пришли, их число не показываем, чтобы не мелькал «0 колод»
        decks.status === 'ready' ? countLabel(decks.decks.length, DECK_FORMS) : null,
      ]
        .filter((part): part is string => part !== null)
        .join(' · ')
    : null;

  return (
    <section className={styles.panel} aria-labelledby="home-collection">
      <div className={styles.panelHead}>
        <h2 id="home-collection" className={styles.panelLabel}>
          Моя коллекция
        </h2>
        {!empty && (
          <Link href="/library" className={page.textLink}>
            Открыть альбом
          </Link>
        )}
      </div>
      {empty ? (
        <p className={styles.muted}>Альбом пока пуст. Отсканируй первые карточки, и здесь появится их стоимость.</p>
      ) : (
        <>
          {/* Стоимость известна, когда карты разложены и цены подтянулись */}
          <div className={styles.value}>{totals && priced ? formatUsd(totals.value, true) : <Skeleton shape="text" width="4.4em" />}</div>
          {totals && priced && totals.euro > 0 && (
            <div className={styles.muted}>и {formatCardPrice({ u: null, e: totals.euro })} по ценам Cardmarket</div>
          )}
          <div className={styles.muted}>{ready && meta ? meta : <Skeleton shape="text" width="14em" />}</div>
        </>
      )}
    </section>
  );
}

/**
 * Фото можно бросить на любое место главной, как на главную поп-апа: откроется сканер с ними.
 * Слушаем окно целиком, иначе файл, брошенный мимо колонок, Chrome открыл бы вместо вкладки.
 * Реагируем только на перетаскивание файлов, а не карт и ссылок со страницы.
 */
function usePhotoDrop(): boolean {
  const [, navigate] = useLocation();
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const withFiles = (event: DragEvent) => Boolean(event.dataTransfer?.types.includes('Files'));
    const onDragOver = (event: DragEvent) => {
      if (!withFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      setDragging(true);
    };
    // relatedTarget null — курсор ушёл за окно (или Esc): подсветку снимаем
    const onDragLeave = (event: DragEvent) => {
      if (event.relatedTarget === null) setDragging(false);
    };
    const onDrop = (event: DragEvent) => {
      if (!withFiles(event)) return;
      event.preventDefault();
      setDragging(false);
      const files = imageFiles(event.dataTransfer?.files);
      if (files.length === 0) return;
      handOffToScanner(files);
      navigate('/scan');
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [navigate]);

  return dragging;
}

function ScanPanel({ dragging }: { dragging: boolean }) {
  const [, navigate] = useLocation();
  return (
    <section className={styles.panel} aria-labelledby="home-scan">
      <h2 id="home-scan" className={styles.panelTitle}>
        Добавить карточки
      </h2>
      <p className={styles.muted}>Сфотографируй карты: Binder узнает их, положит в альбом и покажет цены.</p>
      <Button className={styles.wide} start={<ScanIcon stroke={1.9} />} onClick={() => navigate('/scan')}>
        Сканировать карточки
      </Button>
      <p className={styles.hint}>{dragging ? 'Отпусти фото — откроется сканер' : 'или перетащи фото на эту страницу'}</p>
    </section>
  );
}

function RecentPanel({ views }: { views: CardView[] | null }) {
  const recent = views ? newestFirst(views).slice(0, RECENT) : null;
  return (
    <section className={styles.panel} aria-labelledby="home-recent">
      <h2 id="home-recent" className={styles.panelTitle}>
        Недавно добавлены
      </h2>
      {recent === null ? (
        <SkeletonArea label="Загружаю недавние карточки…" className={styles.recentGrid}>
          {Array.from({ length: RECENT }, (_, index) => (
            <div key={index} className={styles.recentCard}>
              <Skeleton shape="card" />
              <Skeleton shape="text" width="4em" />
            </div>
          ))}
        </SkeletonArea>
      ) : (
        <ul className={styles.recentGrid}>
          {recent.map((view) => {
            const name = displayNames(view.name, view.englishName).primary;
            return (
              <li key={view.docId}>
                <Link href={`/card/${encodeURIComponent(view.docId)}`} className={styles.recentCard} aria-label={`${name}: открыть карточку`}>
                  <CardCover view={view} badge />
                  <span className={styles.price}>{formatCardPrice(view.price)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Сколько карт в колоде: сумма копий по записям. */
function deckSize(deck: Deck): number {
  return Object.values(deck.cards).reduce((sum, count) => sum + count, 0);
}

function DecksPanel({ decks }: { decks: DecksState }) {
  const shown =
    decks.status === 'ready'
      ? [...decks.decks].sort((a, b) => (b.updatedAt?.toMillis() ?? 0) - (a.updatedAt?.toMillis() ?? 0)).slice(0, DECKS_SHOWN)
      : [];
  return (
    <section className={styles.panel} aria-labelledby="home-decks">
      <div className={styles.panelHead}>
        <h2 id="home-decks" className={styles.panelTitle}>
          Колоды
        </h2>
        {decks.status === 'ready' && decks.decks.length > 0 && (
          <Link href="/decks" className={page.textLink}>
            Все колоды
          </Link>
        )}
      </div>
      {decks.status === 'loading' && (
        <SkeletonArea label="Загружаю колоды…" className={styles.deckList}>
          <Skeleton height={48} />
          <Skeleton height={48} />
        </SkeletonArea>
      )}
      {decks.status === 'error' && <p className={styles.muted}>Колоды не загрузились. Они есть на странице «Колоды».</p>}
      {decks.status === 'ready' && decks.decks.length === 0 && (
        <p className={styles.muted}>
          Колод пока нет.{' '}
          <Link href="/decks" className={page.textLink}>
            Собрать колоду
          </Link>
        </p>
      )}
      {shown.length > 0 && (
        <ul className={styles.deckList}>
          {shown.map((deck) => {
            const size = deckSize(deck);
            return (
              <li key={deck.id}>
                <Link href={`/decks/${deck.id}`} className={styles.deck}>
                  <span className={styles.deckName}>{deck.name}</span>
                  <span className={styles.deckSize}>
                    {formatInteger(size)} из {DECK_SIZE}
                  </span>
                  <ForwardIcon size={16} stroke={2} />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
