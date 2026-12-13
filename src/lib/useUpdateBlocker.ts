import { useEffect } from 'react';
import { holdUpdates, type BlockerId } from '@/lib/update-blockers';

/**
 * Пока `active`, Binder сам не перезагрузится на новую версию: страница отвечает клиенту хаба,
 * что занята. Ставится там, где перезагрузка отняла бы у человека работу (скан, несохранённая
 * форма, партия).
 */
export function useUpdateBlocker(reason: BlockerId, active: boolean): void {
  useEffect(() => {
    if (!active) return undefined;
    return holdUpdates(reason);
  }, [reason, active]);
}
