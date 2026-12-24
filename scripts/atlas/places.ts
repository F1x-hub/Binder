/**
 * Сайт Pokémon Asia выдаёт карты сета по номерам, поэтому по нескольким прочитанным страницам известны и остальные: скан
 * карты лежит под номером её страницы. Общее у сборки списков (asia.ts) и у чтения сайта (asia-pages.mjs).
 */

/** Страницы карт сета по порядку выдачи; null — это место ещё не читали. */
export type Order = ReadonlyArray<number | null>;
/** Номера карт со страницы: у карты из двух частей их два, у карты без номера — ни одного. null — страница не прочитана. */
type NumbersOf = (page: number) => readonly number[] | null;

/** Прочитанные страницы с номерами по порядку мест: у каждой место и номера прежней. */
function* steps(order: Order, numbersOf: NumbersOf) {
  let [place, number] = [-1, 0];
  for (const [at, page] of order.entries()) {
    const numbers = page ? (numbersOf(page) ?? []) : [];
    if (numbers.length === 0) continue;
    yield { place, number, at, next: Math.min(...numbers) };
    [place, number] = [at, Math.max(...numbers)];
  }
}

/** Номер → страница непрочитанной карты. Между двумя прочитанными карты идут подряд, если номеров там столько же, сколько мест. */
export function pagesByNumber(order: Order, numbersOf: NumbersOf): Map<number, number> {
  const pages = new Map<number, number>();
  for (const { place, number, at, next } of steps(order, numbersOf)) {
    if (next - number !== at - place) continue;
    for (let step = 1; step < at - place; step++) {
      const page = order[place + step];
      if (page) pages.set(number + step, page);
    }
  }
  return pages;
}

/**
 * Какие страницы прочитать, чтобы узнать номера остальных: последнюю непрочитанную — за ней бывают только карты без номера —
 * и по одной из середины там, где счёт сбит (узоры реверса стоят отдельными страницами). Повторять, пока есть что читать.
 */
export function pagesToRead(order: Order, numbersOf: NumbersOf): number[] {
  const unread = (from: number, to: number) => order.slice(from, to).filter((page): page is number => Boolean(page) && numbersOf(page!) === null);
  const wanted: number[] = [];
  let last = -1;
  for (const { place, number, at, next } of steps(order, numbersOf)) {
    last = at;
    const between = next - number === at - place ? [] : unread(place + 1, at);
    if (between.length > 0) wanted.push(between[between.length >> 1]!);
  }
  const tail = unread(last + 1, order.length).at(-1);
  return tail ? [...wanted, tail] : wanted;
}
