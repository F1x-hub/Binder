import { useCallback, useEffect, useState } from 'react';
import { clubDeepseekKey, forgetClubDeepseekKey } from '@/lib/club-deepseek';
import { binderDb } from '@/lib/db';

export type ClubDeepseekKey = {
  /** null — ещё читается, '' — админ ключ не добавил */
  key: string | null;
  /** Документ не прочитался (нет связи): это не «ключа нет» */
  failed: boolean;
  retry: () => void;
};

/**
 * Ключ DeepSeek клуба для сканера и оценки состояния (src/lib/club-deepseek.ts). `active` —
 * читать ли сейчас: оценка состояния читает ключ, только когда открыто её окно.
 */
export function useClubDeepseekKey(active = true): ClubDeepseekKey {
  const [key, setKey] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!active) return undefined;
    let alive = true;
    setFailed(false);
    clubDeepseekKey(binderDb())
      .then((value) => {
        if (alive) setKey(value);
      })
      .catch(() => {
        if (!alive) return;
        setKey(null);
        setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [active, attempt]);

  const retry = useCallback(() => {
    forgetClubDeepseekKey();
    setKey(null);
    setAttempt((value) => value + 1);
  }, []);

  return { key, failed, retry };
}
