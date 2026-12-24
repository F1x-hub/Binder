import type { CardView } from '@/lib/card-view';
import { NO_NUMBER } from '@/lib/collection';

/** Карты без номера Limitless и TCGdex нумеруют сами («NAN150», «NaN1», «no3»): в ID и адресе скана это нужно, на экране — нет. */
const MADE_UP = /^(?:NAN\d*|no\d+)$/i;

/** Есть ли у карты номер, который можно показать. */
export const hasNumber = (number: string | null | undefined): number is string =>
  Boolean(number) && number !== NO_NUMBER && !MADE_UP.test(number!);

/** Номер карты для показа: «065/086», а если его нет — почему. У части промо вместо номера напечатан только код: «SV-P». */
export function numberText(number: string | null | undefined, total?: string | number | null): string {
  if (hasNumber(number)) return total && (total !== number || /\d/.test(number)) ? `${number}/${total}` : number;
  return number && MADE_UP.test(number) ? 'без номера' : 'номер не прочитан';
}

/** Номер карты альбома или сета, как на ней: «065/086», «028/30th-P». */
export function viewNumber({ localId, total, printedTotal, listed }: Pick<CardView, 'localId' | 'total' | 'printedTotal' | 'listed'>): string {
  if (!listed) return numberText(localId, total ?? printedTotal);
  // Список знает карту точно: нет номера или числа после дроби — значит, на карте их не печатали
  return hasNumber(localId) ? numberText(localId, total) : 'без номера';
}
