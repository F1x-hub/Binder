import { useMemo, useState, type ReactNode } from 'react';
import { useLocation, useParams } from 'wouter';
import { usePageTitle } from '@/app/usePageTitle';
import { useAuth } from '@/lib/auth-state';
import { clubPerson, friendAlbums } from '@/lib/club';
import { useOwned } from '@/lib/collection-state';
import { CARD_FORMS, SET_FORMS, countLabel, formatInteger, pluralWord } from '@/lib/format';
import { joinedLabel } from '@/lib/friends';
import { groupBySet, sortCards } from '@/lib/library-filters';
import { useMembership } from '@/lib/membership-state';
import { MAX_SHOWCASE, pickShowcase, showcaseOf } from '@/lib/showcase';
import { collectionTotals, useCardViewsState, type CardView } from '@/lib/useCardViews';
import { useClubMember, useFriendAlbum } from '@/lib/useClub';
import { Avatar } from '@/ui/Avatar';
import { Button } from '@/ui/Button';
import { EmptyState } from '@/ui/EmptyState';
import { Chunks } from '@/ui/Chunks';
import { Skeleton, SkeletonArea } from '@/ui/Skeleton';
import { Crumbs } from '@/ui/Crumbs';
import { cx } from '@/ui/cx';
import { PencilIcon, PlusIcon, UserIcon } from '@/ui/Icons';
import { FeedPanel, type FeedOwner } from './FeedPanel';
import { FriendCardViewer } from './FriendCardViewer';
import { CAPTION, CardTile, Stat, byPrice, valueParts } from './ProfileParts';
import { ProfileEditor } from './ProfileEditor';
import { ShowcaseEditor } from './ShowcaseEditor';
import page from './Page.module.css';
import styles from './Profile.module.css';

/** Сколько первых сетов коллекции нарисовать сразу, остальные — когда до них докрутят. */
const EAGER_SETS = 4;

/** Сколько карт показывать в «Нет у тебя»: самые дорогие. */
const MISSING_LIMIT = 12;

const NO_CARDS: never[] = [];

/**
 * Профиль участника по макету Profile: шапка с числами, витрина и альбом, справа — лента
 * новых карт этого участника. `/u/me` и свой uid — свой профиль, где выбирается витрина.
 * Чужой альбом только для чтения: карта открывается в просмотре, а страница карточки
 * (`#/card/…`) показывает только свой альбом.
 */
export function Profile() {
  const { uid } = useParams<{ uid: string }>();
  const auth = useAuth();
  const myUid = auth.status === 'signed-in' ? auth.user.uid : null;
  if (!myUid) return null;
  if (uid === 'me' || uid === myUid) return <MyProfile uid={myUid} />;
  return <FriendProfile key={uid} uid={uid} />;
}

function MyProfile({ uid }: { uid: string }) {
  usePageTitle('Мой профиль');
  const auth = useAuth();
  const membership = useMembership();
  const member = membership.status === 'member' ? membership.member : null;
  const user = auth.status === 'signed-in' ? auth.user : null;
  const { cards, byId, ready, error, retry } = useOwned();
  const { views, pricesLoading } = useCardViewsState(cards, ready);
  const [editing, setEditing] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
  const showcase = showcaseOf(member);
  const name = member?.displayName ?? user?.displayName ?? 'Без имени';
  const photoURL = member?.photoURL ?? user?.photoURL ?? null;
  const owner = useMemo<FeedOwner>(() => ({ uid, displayName: name, photoURL }), [uid, name, photoURL]);
  const sources = useMemo(() => (views ? [{ owner, cards: views }] : null), [owner, views]);

  return (
    <>
      <ProfileView
        name={name}
        photoURL={photoURL}
        since={joinedLabel(member?.joinedAt ?? null)}
        mine
        album={error ? 'error' : ready ? 'ready' : 'loading'}
        albumError={error}
        onRetry={retry}
        views={views}
        priced={!pricesLoading}
        showcase={showcase}
        onEditShowcase={() => setEditing(true)}
        onEditProfile={member ? () => setEditingProfile(true) : undefined}
        tile={(view) => <CardTile view={view} href={cardHref(view)} />}
        feed={
          <FeedPanel
            title="Новое в альбоме"
            note="Так твои новые карты видят друзья в ленте"
            sources={sources}
            href={cardHref}
            empty="Новых карт пока нет. Отсканируй карточки, и они появятся здесь."
          />
        }
      />
      <ShowcaseEditor open={editing} uid={uid} views={views} owned={byId} current={showcase} onClose={() => setEditing(false)} />
      <ProfileEditor
        open={editingProfile}
        uid={uid}
        displayName={name}
        photoURL={photoURL}
        googlePhoto={user?.photoURL && user.photoURL.length <= 2048 ? user.photoURL : null}
        onClose={() => setEditingProfile(false)}
      />
    </>
  );
}

const cardHref = (view: CardView) => `/card/${encodeURIComponent(view.docId)}`;

function FriendProfile({ uid }: { uid: string }) {
  const onRetry = () => {
    clubPerson.retry(uid);
    friendAlbums.retry(uid);
  };
  const member = useClubMember(uid);
  const album = useFriendAlbum(uid);
  const { views, pricesLoading } = useCardViewsState(album.status === 'ready' ? album.value : NO_CARDS, album.status === 'ready');
  const mine = useOwned();
  const [open, setOpen] = useState<CardView | null>(null);
  const person = member.status === 'ready' ? member.value : null;
  const sources = useMemo(() => (person && views ? [{ owner: person, cards: views }] : null), [person, views]);
  usePageTitle(person?.displayName ?? 'Профиль');
  const [, navigate] = useLocation();

  if (member.status === 'loading') return <ProfileSkeleton />;
  if (member.status === 'error') {
    return (
      <EmptyState variant="page" tone="error" title="Не получилось открыть профиль" action={<Button onClick={onRetry}>Обновить</Button>}>
        {member.message}
      </EmptyState>
    );
  }
  if (!person) {
    return (
      <EmptyState
        variant="page"
        art="friends"
        title="Участник не найден"
        action={<Button onClick={() => navigate('/friends')}>Все участники клуба</Button>}
      >
        В клубе нет участника с таким адресом. Возможно, его убрали из клуба.
      </EmptyState>
    );
  }

  // Карты витрины уже стоят выше: в «Нет у тебя» — только остальные карты альбома, и дорогие первыми, когда цены известны
  const showcased = new Set(person.showcase);
  const missing =
    mine.ready && views && !pricesLoading ? views.filter((view) => !mine.byId.has(view.docId) && !showcased.has(view.docId)).sort(byPrice) : null;

  return (
    <>
      <div className={styles.crumbs}>
        <Crumbs items={[{ label: 'Друзья', href: '/friends' }, { label: person.displayName }]} />
      </div>
      <ProfileView
        name={person.displayName}
        photoURL={person.photoURL}
        since={joinedLabel(person.joinedAt)}
        mine={false}
        album={album.status}
        albumError={album.status === 'error' ? album.message : null}
        onRetry={onRetry}
        views={views}
        priced={!pricesLoading}
        showcase={person.showcase}
        tile={(view) => <CardTile view={view} onOpen={() => setOpen(view)} />}
        feed={
          <FeedPanel
            title="Новое в альбоме"
            sources={sources}
            onOpen={(_, view) => setOpen(view)}
            empty={views && views.length === 0 ? 'Альбом пока пуст.' : 'Новых карт пока нет.'}
          />
        }
        extra={
          missing && missing.length > 0 ? (
            <section className={styles.section} aria-labelledby="missing-title">
              <div className={styles.sectionHead}>
                <h2 id="missing-title" className={styles.sectionTitle}>
                  Нет у тебя
                </h2>
                <span className={styles.muted}>
                  {showcased.size > 0 ? 'Кроме витрины, этих' : 'Этих'} карт нет в твоём альбоме: {countLabel(missing.length, CARD_FORMS)}
                  {missing.length > MISSING_LIMIT ? ', здесь самые дорогие' : ''}
                </span>
              </div>
              <div className={styles.cards}>
                {missing.slice(0, MISSING_LIMIT).map((view) => (
                  <CardTile key={view.docId} view={view} onOpen={() => setOpen(view)} />
                ))}
              </div>
            </section>
          ) : null
        }
      />
      <FriendCardViewer view={open} owner={person.displayName} mine={open ? mine.byId.has(open.docId) : false} onClose={() => setOpen(null)} />
    </>
  );
}

type ViewProps = {
  name: string;
  photoURL: string | null;
  since: string | null;
  mine: boolean;
  album: 'loading' | 'ready' | 'error';
  albumError?: string | null;
  /** «Обновить» после ошибки альбома */
  onRetry?: () => void;
  views: CardView[] | null;
  /** Цены карт уже известны: до этого сумма была бы неполной */
  priced: boolean;
  showcase: string[];
  onEditShowcase?: () => void;
  /** «Изменить профиль»: имя и фото (только свой профиль) */
  onEditProfile?: () => void;
  tile: (view: CardView) => ReactNode;
  /** Разделы под витриной */
  extra?: ReactNode;
  /** Правая колонка из макета: лента новых карт */
  feed?: ReactNode;
};

function ProfileView({
  name,
  photoURL,
  since,
  mine,
  album,
  albumError,
  onRetry,
  views,
  priced,
  showcase,
  onEditShowcase,
  onEditProfile,
  tile,
  extra,
  feed,
}: ViewProps) {
  const [, navigate] = useLocation();
  const [tab, setTab] = useState<'show' | 'all'>('show');
  const loaded = views ?? [];
  const totals = views ? collectionTotals(views) : null;
  const value = totals ? valueParts(totals) : null;
  // Пока альбом грузится — заглушки чисел, после ошибки — прочерк
  const pending = album === 'error' ? '—' : <Skeleton shape="text" width="2.2em" />;
  const shown = pickShowcase(showcase, loaded);
  const emptySlots = mine && views && views.length > 0 ? MAX_SHOWCASE - shown.length : 0;
  const empty = album === 'ready' && views !== null && views.length === 0;
  const canEditShowcase = mine && Boolean(onEditShowcase) && album !== 'error' && !empty;

  let body: ReactNode;
  if (album === 'error') {
    body = (
      <EmptyState
        variant="page"
        tone="error"
        title={mine ? 'Твой альбом не загрузился' : 'Альбом не загрузился'}
        action={onRetry ? <Button onClick={onRetry}>Обновить</Button> : undefined}
      >
        {albumError}
      </EmptyState>
    );
  } else if (empty) {
    body = mine ? (
      <EmptyState
        variant="page"
        art="album"
        title="Сначала добавь карты в альбом"
        action={
          <Button start={<PlusIcon size={16} stroke={2.2} />} onClick={() => navigate('/scan')}>
            Добавить карточки
          </Button>
        }
      >
        Сфотографируй свои карточки: Binder узнает их и сложит в альбом. Потом выбери до шести для витрины — их друзья увидят первыми.
      </EmptyState>
    ) : (
      <EmptyState variant="page" art="friends" title="Альбом пока пуст">
        {`Когда ${name} добавит карты, они появятся здесь и в ленте друзей.`}
      </EmptyState>
    );
  } else {
    body = (
      <>
        <nav aria-label="Разделы профиля" className={styles.tabs}>
          <button type="button" aria-pressed={tab === 'show'} className={styles.tab} onClick={() => setTab('show')}>
            Витрина
          </button>
          <button type="button" aria-pressed={tab === 'all'} className={styles.tab} onClick={() => setTab('all')}>
            Коллекция
            {totals && <span className={styles.tabCount}>{formatInteger(totals.copies)}</span>}
          </button>
        </nav>

        <div className={page.split}>
          {tab === 'show' ? (
            <div className={styles.column}>
              <section className={styles.section} aria-labelledby="showcase-title">
                <div className={styles.sectionHead}>
                  <h2 id="showcase-title" className={styles.sectionTitle}>
                    Витрина
                  </h2>
                  <span className={styles.muted}>
                    {mine ? 'Эти карты друзья видят первыми в твоём профиле' : `Карты, которые ${name} показывает клубу`}
                  </span>
                </div>
                {!views ? (
                  <SkeletonArea label="Загружаю альбом…" className={styles.cards}>
                    {Array.from({ length: MAX_SHOWCASE }, (_, index) => (
                      <Skeleton key={index} shape="card" />
                    ))}
                  </SkeletonArea>
                ) : shown.length === 0 && !mine ? (
                  <p className={styles.muted}>Витрина пока пуста.</p>
                ) : (
                  <div className={styles.cards}>
                    {shown.map((view) => (
                      <div key={view.docId}>{tile(view)}</div>
                    ))}
                    {Array.from({ length: emptySlots }, (_, index) => (
                      <button key={index} type="button" className={styles.slot} onClick={onEditShowcase}>
                        <PlusIcon size={20} stroke={2} />
                        <span>{shown.length === 0 && index === 0 ? 'Выбрать карты' : 'Добавить карту'}</span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
              {extra}
            </div>
          ) : (
            <div className={styles.column}>
              {!views && (
                <SkeletonArea label="Загружаю альбом…" className={styles.panel}>
                  <Skeleton shape="text" width="9em" />
                  <div className={styles.cards}>
                    {Array.from({ length: 8 }, (_, index) => (
                      <Skeleton key={index} shape="card" />
                    ))}
                  </div>
                </SkeletonArea>
              )}
              {groupBySet(sortCards(loaded, 'number')).map((group, index) => (
                <section key={group.key} className={styles.panel} aria-label={group.set.primary}>
                  <div className={styles.panelHead}>
                    <h2 className={styles.setName} lang={group.set.lang}>
                      {group.set.primary}
                    </h2>
                    {group.set.secondary && (
                      <span className={styles.muted} lang={group.set.secondaryLang}>
                        {group.set.secondary}
                      </span>
                    )}
                    <span className={styles.muted}>{countLabel(group.cards.length, CARD_FORMS)}</span>
                    {group.note && <span className={styles.muted}>{group.note}</span>}
                  </div>
                  <div className={styles.cards}>
                    <Chunks items={group.cards} eager={index < EAGER_SETS} blank={{ as: 'div', caption: CAPTION }}>
                      {(view) => <div key={view.docId}>{tile(view)}</div>}
                    </Chunks>
                  </div>
                </section>
              ))}
            </div>
          )}
          {feed && <aside className={page.side}>{feed}</aside>}
        </div>
      </>
    );
  }

  return (
    <>
      <section className={styles.top}>
        <span className={styles.avatar}>
          <Avatar src={photoURL} name={name} size={88} />
        </span>
        <div className={styles.identity}>
          <h1 className={styles.name}>{name}</h1>
          {(since || mine) && (
            <span className={styles.meta}>{[since, mine ? 'так твой профиль видят друзья' : null].filter(Boolean).join(' · ')}</span>
          )}
        </div>
        <div className={styles.stats}>
          <Stat value={totals ? formatInteger(totals.copies) : pending} label={totals ? pluralWord(totals.copies, CARD_FORMS) : 'карточек'} />
          <Stat value={value && priced ? value.main : pending} label="стоимость" note={priced ? value?.note : null} />
          <Stat value={totals ? formatInteger(totals.sets) : pending} label={totals ? pluralWord(totals.sets, SET_FORMS) : 'сетов'} />
        </div>
        {mine && (onEditProfile || canEditShowcase) && (
          <div className={styles.actions}>
            {onEditProfile && (
              <Button className={cx(styles.action, styles.secondary)} start={<UserIcon size={16} stroke={2} />} onClick={onEditProfile}>
                Изменить профиль
              </Button>
            )}
            {canEditShowcase && (
              <Button className={styles.action} start={<PencilIcon size={16} stroke={2} />} onClick={onEditShowcase}>
                Изменить витрину
              </Button>
            )}
          </div>
        )}
      </section>
      {body}
    </>
  );
}

/** Профиль друга, пока читается документ участника: шапка и витрина заглушками. */
function ProfileSkeleton() {
  return (
    <SkeletonArea label="Загружаю профиль…" className={styles.skeleton}>
      <div className={styles.top}>
        <span className={styles.avatar}>
          <Skeleton shape="circle" width={88} height={88} />
        </span>
        <div className={styles.identity}>
          <Skeleton shape="text" width="6em" className={styles.name} />
          <Skeleton shape="text" width="9em" className={styles.meta} />
        </div>
        <div className={styles.stats}>
          <Stat value={<Skeleton shape="text" width="2.2em" />} label="карточек" />
          <Stat value={<Skeleton shape="text" width="3.6em" />} label="стоимость" />
          <Stat value={<Skeleton shape="text" width="1.6em" />} label="сетов" />
        </div>
      </div>
      <div className={styles.tabs}>
        <Skeleton shape="text" width="12em" className={styles.skeletonTabs} />
      </div>
      <div className={styles.cards}>
        {Array.from({ length: MAX_SHOWCASE }, (_, index) => (
          <Skeleton key={index} shape="card" />
        ))}
      </div>
    </SkeletonArea>
  );
}
