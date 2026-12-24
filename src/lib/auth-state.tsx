import { onAuthStateChanged } from 'firebase/auth/web-extension';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { forgetClub } from '@/lib/club';
import { binderAuth } from '@/lib/firebase';
import { sameData } from '@/lib/live-store';
import { forgetOwn } from '@/lib/own';
import { rememberUser, startRecord, type SessionUser } from '@/lib/start';

export type AuthState =
  | { status: 'loading' }
  | { status: 'signed-out' }
  | { status: 'signed-in'; user: SessionUser }
  | { status: 'unavailable'; message: string };

const AuthContext = createContext<AuthState>({ status: 'loading' });

/**
 * Кто вошёл в прошлый раз, если вход ещё не подтверждён. Auth создаётся здесь же, до подписок страниц:
 * тогда Firestore ничего не спрашивает у сервера, пока Firebase не восстановит сессию из IndexedDB
 * (в прошлом расширении на этом была гонка).
 */
function firstState(): AuthState {
  try {
    binderAuth();
  } catch (error) {
    return { status: 'unavailable', message: error instanceof Error ? error.message : String(error) };
  }
  const record = startRecord();
  return record?.member ? { status: 'signed-in', user: record.user } : { status: 'loading' };
}

/**
 * Состояние входа для окна. Восстановление сессии — это запрос к Google на каждом открытии, поэтому
 * участника страница встречает по записи с прошлого раза (src/lib/start.ts), а если сессии больше нет,
 * стирает его данные и показывает вход. Без записи статус loading, пока Firebase не ответит.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(firstState);
  const usable = state.status !== 'unavailable';

  useEffect(() => {
    if (!usable) return;
    let active = true;
    let stop = () => {};
    const auth = binderAuth();
    void auth.authStateReady().then(() => {
      if (!active) return;
      stop = onAuthStateChanged(auth, (account) => {
        if (!account) {
          forgetOwn();
          forgetClub();
          setState({ status: 'signed-out' });
          return;
        }
        const { uid, email, displayName, photoURL } = account;
        const user = { uid, email, displayName, photoURL };
        rememberUser(user);
        setState((before) => (before.status === 'signed-in' && sameData(before.user, user) ? before : { status: 'signed-in', user }));
      });
    });
    return () => {
      active = false;
      stop();
    };
  }, [usable]);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  return useContext(AuthContext);
}
