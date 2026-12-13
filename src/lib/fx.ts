import { cached } from '@/lib/kv-cache';

/**
 * Курсы к доллару — ЕЦБ через Frankfurter (https://frankfurter.dev: без ключа, CORS *), раз в сутки.
 * Основная валюта Binder — доллар США: евро Cardmarket, иены японских магазинов и воны корейского рынка
 * показываются в долларах.
 */

const DAY = 24 * 60 * 60 * 1000;

/** Границы правдоподобного курса: опечатка в ответе не должна превратить $3 в $3000. */
const LIMITS = { EUR: [0.5, 2], JPY: [0.001, 0.1], KRW: [0.00001, 0.01] } as const;

export type ForeignCurrency = keyof typeof LIMITS;

/** Сколько долларов в единице валюты. */
export function toUsdRate(currency: ForeignCurrency): Promise<number> {
  return cached(`fx:${currency}-USD`, DAY, async () => {
    const response = await fetch(`https://api.frankfurter.dev/v1/latest?base=${currency}&symbols=USD`);
    if (!response.ok) throw new Error(`frankfurter ${response.status}`);
    const rate = ((await response.json()) as { rates?: { USD?: number } }).rates?.USD;
    const [low, high] = LIMITS[currency];
    if (typeof rate !== 'number' || !(rate > low && rate < high)) throw new Error('frankfurter: нет курса');
    return rate;
  });
}
