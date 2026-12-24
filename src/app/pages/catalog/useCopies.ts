import { useEffect, useRef, useState } from 'react';
import type { Atlas } from '@/lib/atlas/format';
import { MAX_COPIES } from '@/lib/collection';
import type { CardLanguage } from '@/lib/languages';
import { addListed, removeListed } from '@/lib/own-writes';
import { removeThumb } from '@/lib/thumbnails';

type Listed = {
  uid: string;
  atlas: Atlas;
  /** Место карты в списке */
  index: number;
  /** На каком языке карта, которую добавит «+» */
  language: CardLanguage;
  /** Копий в альбоме во всех записях этой карты */
  copies: number;
  /** Что вышло, для скринридера: «в альбоме 2» */
  onChange?: (result: string) => void;
};

export type Copies = {
  /** Сколько копий на экране: нажатие видно сразу, а запись идёт следом */
  count: number;
  add: (() => void) | null;
  remove: () => void;
  /** Следующее «−» уберёт карту из альбома, поэтому кнопка переспрашивает */
  confirming: boolean;
  failed: boolean;
};

/** Сколько обещанных копий осталось показать, когда в альбоме их стало на step больше. */
export function stillAhead(ahead: number, step: number): number {
  if (Math.sign(ahead) !== Math.sign(step)) return ahead;
  return Math.abs(step) >= Math.abs(ahead) ? 0 : ahead - step;
}

/** «+» и «−» у карты списка (src/lib/atlas): копия появляется в альбоме без скана. */
export function useCopies({ uid, atlas, index, language, copies, onChange }: Listed): Copies {
  /** Нажато, но в альбоме ещё не видно */
  const [ahead, setAhead] = useState(0);
  const [shown, setShown] = useState(copies);
  const [state, setState] = useState<'idle' | 'confirming' | 'failed'>('idle');
  /** Копии, добавленные здесь же: их «−» убирает без вопроса, это отмена случайного нажатия */
  const mine = useRef(0);
  const writing = useRef(0);
  if (shown !== copies) {
    setShown(copies);
    setAhead(stillAhead(ahead, copies - shown));
  }
  const count = Math.max(0, copies + ahead);

  useEffect(() => {
    if (state === 'idle') return;
    const timer = setTimeout(() => setState('idle'), 4000);
    return () => clearTimeout(timer);
  }, [state]);

  const write = async (step: 1 | -1, task: () => Promise<unknown>) => {
    setState('idle');
    setAhead((value) => value + step);
    mine.current += step;
    writing.current++;
    const next = count + step;
    try {
      await task();
      onChange?.(next > 0 ? `в альбоме ${next}` : 'убрана из альбома');
    } catch (error) {
      console.warn('[binder] копия карты не записана', error);
      mine.current -= step;
      setState('failed');
      onChange?.('не сохранилось: проверь интернет и нажми ещё раз');
    } finally {
      // Всё записано или не вышло: дальше на экране то, что в альбоме
      if (--writing.current === 0) setAhead(0);
    }
  };

  return {
    count,
    add: count < MAX_COPIES ? () => void write(1, () => addListed(uid, atlas, index, language)) : null,
    remove: () => {
      if (count === 1 && mine.current <= 0 && state !== 'confirming') setState('confirming');
      else
        void write(-1, async () => {
          const { gone } = await removeListed(uid, atlas, index, language);
          if (gone) await removeThumb(gone).catch(() => undefined);
        });
    },
    confirming: state === 'confirming',
    failed: state === 'failed',
  };
}
