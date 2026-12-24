import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useLive, type Live } from '@/lib/live-store';
import type { Member } from '@/lib/membership';
import { ownMember } from '@/lib/own';

export type MembershipState =
  | { status: 'loading' }
  | { status: 'member'; member: Member }
  | { status: 'not-member' }
  | { status: 'error'; message: string };

const MembershipContext = createContext<MembershipState>({ status: 'loading' });

/** Нет документа — не участник, но только если так ответил сервер: без связи это ошибка (src/lib/live-store.ts). */
export function membershipOf(live: Live<Member | null>): MembershipState {
  if (live.status === 'loading') return { status: 'loading' };
  if (live.status === 'error') return { status: 'error', message: live.problem.message };
  return live.value ? { status: 'member', member: live.value } : { status: 'not-member' };
}

/**
 * Членство вошедшего пользователя: живая подписка на его документ в members.
 * Вступил — экран сменится сам, удалили из клуба в консоли — тоже.
 */
export function MembershipProvider({ uid, children }: { uid: string; children: ReactNode }) {
  const live = useLive(ownMember, uid);
  const state = useMemo(() => membershipOf(live), [live]);
  return <MembershipContext.Provider value={state}>{children}</MembershipContext.Provider>;
}

export function useMembership(): MembershipState {
  return useContext(MembershipContext);
}
