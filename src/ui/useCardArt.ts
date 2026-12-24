import { useEffect, useState, type RefObject } from 'react';
import { artKey, cardArt, type ArtCard, type ArtFound } from '@/lib/card-art';
import { watchSeen } from '@/ui/seen';

/** За сколько пикселей до экрана искать скан карты. */
const MARGIN = 300;

/** Показался ли элемент хоть раз (без ref — сразу да). Пока enabled ложно, не следит. */
export function useSeen(ref: RefObject<Element | null> | undefined, enabled: boolean): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!enabled || seen) return;
    const element = ref?.current;
    if (element) return watchSeen(element, MARGIN, () => setSeen(true));
    setSeen(true);
  }, [enabled, seen, ref]);
  return seen;
}

/**
 * Скан карты из сети (src/lib/card-art.ts). card — null, если искать не нужно: известный скан
 * загрузился или карту никто не знает. С ref поиск начинается, только когда элемент показался.
 * Что уже нашлось в этой вкладке, приходит сразу, без мигания таблички.
 */
export function useCardArt(card: ArtCard | null, ref?: RefObject<Element | null>): ArtFound | null {
  const key = card ? artKey(card) : null;
  const seen = useSeen(ref, key !== null);
  const [state, setState] = useState<{ key: string; found: ArtFound | null } | null>(null);
  useEffect(() => {
    if (!card || !key || !seen) return;
    const known = cardArt.peek(card);
    if (known !== undefined) {
      setState({ key, found: known });
      return;
    }
    let active = true;
    void cardArt.find(card).then((found) => {
      if (active) setState({ key, found });
    });
    return () => {
      active = false;
    };
    // card меняется вместе с key
  }, [key, seen]);
  if (!card || !key) return null;
  if (state?.key === key) return state.found;
  return cardArt.peek(card) ?? null;
}
