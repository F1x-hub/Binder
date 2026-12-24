import { useId, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'wouter';
import { InviteCard } from '@/app/InviteCard';
import { usePageTitle } from '@/app/usePageTitle';
import { useAuth } from '@/lib/auth-state';
import { CLUB, clubList } from '@/lib/club';
import { useOwned } from '@/lib/collection-state';
import { CARD_FORMS, formatInteger, pluralWord, type WordForms } from '@/lib/format';
import { joinedLabel, type ClubMember } from '@/lib/friends';
import { pickShowcase } from '@/lib/showcase';
import { collectionTotals, type CardView } from '@/lib/useCardViews';
import { useClubMembers } from '@/lib/useClub';
import { Avatar } from '@/ui/Avatar';
import { Button } from '@/ui/Button';
import { CardCover } from '@/ui/CardCover';
import { EmptyState } from '@/ui/EmptyState';
import { ForwardIcon } from '@/ui/Icons';
import { Skeleton, SkeletonArea } from '@/ui/Skeleton';
import { useFeedAlbums, useFriendViews, type Report } from './FeedAlbums';
import { FeedPanel, type FeedOwner } from './FeedPanel';
import { FriendCardViewer } from './FriendCardViewer';
import { valueParts } from './ProfileParts';
import styles from './Page.module.css';
import friends from './Friends.module.css';

const MEMBER_FORMS: WordForms = ['участник', 'участника', 'участников'];

/** Кого-то могли только что пригласить: список старше полуминуты «Друзья» перечитывают. */
const LIST_FRESH = 30_000;

/**
 * Друзья: слева лента «кто что добавил» с галереей карт, справа участники клуба
 * (число карт, стоимость альбома, витрина) и «Пригласить в клуб».
 * Список участников и альбом каждого видны сразу, какими были в прошлый раз, а изменения
 * дочитываются следом (src/lib/club.ts), цены — из общего кэша клуба.
 * Лента собирается из тех же альбомов: строки участников отдают ей свои карты,
 * своих чтений у ленты нет.
 */
export function Friends() {
  usePageTitle('Друзья');
  const auth = useAuth();
  const myUid = auth.status === 'signed-in' ? auth.user.uid : null;
  const club = useClubMembers({ freshFor: LIST_FRESH });
  const others = useMemo(() => (club.status === 'ready' ? club.value.filter((member) => member.uid !== myUid) : null), [club, myUid]);
  const { sources, report, warning } = useFeedAlbums(others);
  const [open, setOpen] = useState<{ owner: FeedOwner; view: CardView } | null>(null);
  const mine = useOwned();

  const head = (
    <div className={friends.head}>
      <h1 className={styles.title}>Друзья</h1>
      {club.status === 'ready' && (
        <span className={styles.heroMeta}>
          В клубе {formatInteger(club.value.length)} {pluralWord(club.value.length, MEMBER_FORMS)}
        </span>
      )}
    </div>
  );

  if (club.status === 'error') {
    return (
      <>
        {head}
        <EmptyState
          variant="page"
          tone="error"
          title="Не получилось загрузить участников"
          action={<Button onClick={() => clubList.retry(CLUB)}>Обновить</Button>}
        >
          {club.message}
        </EmptyState>
      </>
    );
  }

  if (others?.length === 0) {
    return (
      <>
        {head}
        <EmptyState
          variant="page"
          art="friends"
          title="В клубе пока только ты"
          action={
            <div className={friends.emptyInvite}>
              <InviteCard />
            </div>
          }
        >
          Дай другу код приглашения: когда он вступит, здесь появятся его новые карты, альбом и витрина.
        </EmptyState>
      </>
    );
  }

  return (
    <>
      {head}
      <div className={friends.layout}>
        <FeedPanel
          layout="wide"
          title="Что нового у друзей"
          sources={sources}
          showOwner
          onOpen={(owner, view) => setOpen({ owner, view })}
          empty="Когда друзья добавят карты в альбомы, они появятся здесь."
          warning={warning}
        />
        <aside className={friends.side}>
          <MembersPanel loading={!others}>
            {others?.map((member) => <FriendRow key={member.uid} member={member} report={report} />)}
          </MembersPanel>
          <InviteCard />
        </aside>
      </div>
      <FriendCardViewer
        view={open?.view ?? null}
        owner={open?.owner.displayName ?? ''}
        mine={open ? mine.byId.has(open.view.docId) : false}
        onClose={() => setOpen(null)}
      />
    </>
  );
}

/** Панель «Участники»: пока список грузится — заглушки строк. */
function MembersPanel({ loading, children }: { loading: boolean; children: ReactNode }) {
  const titleId = useId();
  return (
    <section className={friends.panel} aria-labelledby={titleId}>
      <h2 id={titleId} className={friends.panelTitle}>
        Участники
      </h2>
      {loading ? (
        <SkeletonArea label="Загружаю участников клуба…" className={friends.list}>
          {[0, 1, 2].map((index) => (
            <div key={index} className={friends.skeletonRow}>
              <div className={friends.who}>
                <Skeleton shape="circle" width={44} height={44} />
                <div className={friends.whoText}>
                  <Skeleton shape="text" width="6em" />
                  <Skeleton shape="text" width="9em" className={friends.muted} />
                </div>
              </div>
              <div className={friends.strip}>
                {Array.from({ length: 6 }, (_, card) => (
                  <Skeleton key={card} shape="card" />
                ))}
              </div>
            </div>
          ))}
        </SkeletonArea>
      ) : (
        <ul className={friends.list} aria-label="Участники клуба">
          {children}
        </ul>
      )}
    </section>
  );
}

/**
 * Строка участника: аватар, имя, с какого времени в клубе, число карт, стоимость и витрина.
 * Вся строка ведёт в профиль. Карты альбома отдаёт странице для ленты (report).
 */
function FriendRow({ member, report }: { member: ClubMember; report: Report }) {
  const { views, priced, problem } = useFriendViews(member.uid, report);
  const totals = views ? collectionTotals(views) : null;
  const value = totals ? valueParts(totals) : null;
  const showcase = pickShowcase(member.showcase, views ?? []);
  const since = joinedLabel(member.joinedAt);

  return (
    <li>
      <Link href={`/u/${member.uid}`} className={friends.row}>
        <div className={friends.who}>
          <Avatar src={member.photoURL} name={member.displayName} size={44} />
          <div className={friends.whoText}>
            <span className={friends.name}>{member.displayName}</span>
            {problem === 'failed' ? (
              <span className={friends.muted}>Альбом не загрузился</span>
            ) : totals && value ? (
              <span className={friends.stats}>
                <span className={friends.statsMain}>
                  {formatInteger(totals.copies)} {pluralWord(totals.copies, CARD_FORMS)}
                  {priced && ` · ${value.main}`}
                </span>
                {priced && value.note && <span className={friends.muted}> {value.note}</span>}
              </span>
            ) : (
              <Skeleton shape="text" width="9em" className={friends.muted} />
            )}
            {since && <span className={friends.muted}>{since}</span>}
          </div>
          <span className={friends.chevron}>
            <ForwardIcon size={18} stroke={2} />
          </span>
        </div>

        {showcase.length > 0 && (
          // Превью витрины: подробности — в профиле, поэтому для чтения с экрана она скрыта
          <div className={friends.strip} aria-hidden="true">
            {showcase.map((view) => (
              <CardCover key={view.docId} view={view} />
            ))}
          </div>
        )}
      </Link>
    </li>
  );
}
