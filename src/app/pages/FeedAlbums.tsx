import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { friendAlbums } from '@/lib/club';
import type { FeedSource } from '@/lib/feed';
import type { ClubMember } from '@/lib/friends';
import { useCardViewsState, type CardView } from '@/lib/useCardViews';
import { useFriendAlbum } from '@/lib/useClub';
import { Button } from '@/ui/Button';

/** Альбом друга на экране: views null — ещё грузится; priced ложно — цен многих карт ещё нет; failed — не загрузился, stale — не обновился. */
type FriendViews = { views: CardView[] | null; priced: boolean; problem: 'failed' | 'stale' | null };
export type Report = (uid: string, album: FriendViews) => void;

const NO_CARDS: never[] = [];

/** Карты друга с ценами; отдаёт их ленте через report. */
export function useFriendViews(uid: string, report: Report): FriendViews {
  const album = useFriendAlbum(uid);
  const { views, pricesLoading } = useCardViewsState(album.status === 'ready' ? album.value : NO_CARDS, album.status === 'ready');
  const problem = album.status === 'error' ? 'failed' : album.status === 'ready' && album.stale ? 'stale' : null;
  const shown = useMemo<FriendViews>(() => ({ views, priced: !pricesLoading, problem }), [views, pricesLoading, problem]);
  useEffect(() => report(uid, shown), [report, uid, shown]);
  return shown;
}

/**
 * Лента из альбомов друзей. Альбом читает компонент своего друга (хук не вызвать в цикле) и отдаёт карты
 * сюда. Лента ждёт все альбомы, иначе события прыгали бы по мере загрузки. warning — чьи альбомы
 * не пришли и «Обновить».
 */
export function useFeedAlbums(members: ClubMember[] | null): {
  sources: Array<FeedSource<ClubMember, CardView>> | null;
  report: Report;
  warning: ReactNode;
} {
  const [albums, setAlbums] = useState<Readonly<Record<string, FriendViews>>>({});
  const report = useCallback<Report>((uid, album) => setAlbums((before) => (before[uid] === album ? before : { ...before, [uid]: album })), []);

  const sources = useMemo(() => {
    if (!members?.every(({ uid }) => albums[uid]?.views || albums[uid]?.problem === 'failed')) return null;
    return members.flatMap((owner) => {
      const cards = albums[owner.uid]?.problem === 'failed' ? null : albums[owner.uid]?.views;
      return cards ? [{ owner, cards }] : [];
    });
  }, [members, albums]);

  const withProblem = (problem: FriendViews['problem']) => (members ?? []).filter(({ uid }) => albums[uid]?.problem === problem);
  const failed = withProblem('failed');
  const stale = withProblem('stale');
  const names = (list: ClubMember[]) => list.map((member) => member.displayName).join(', ');
  const warning =
    failed.length + stale.length > 0 ? (
      <>
        <span>
          {failed.length > 0 && `${failed.length === 1 ? 'Не загрузился альбом' : 'Не загрузились альбомы'}: ${names(failed)}. Лента неполная. `}
          {stale.length > 0 && `${stale.length === 1 ? 'Не обновился альбом' : 'Не обновились альбомы'}: ${names(stale)}. Показано то, что было в прошлый раз.`}
        </span>
        <Button variant="link" onClick={() => [...failed, ...stale].forEach(({ uid }) => friendAlbums.retry(uid))}>
          Обновить
        </Button>
      </>
    ) : null;

  return { sources, report, warning };
}
