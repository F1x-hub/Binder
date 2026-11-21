/**
 * Нормализованный текст эффекта — ключ сценария. Перепечатки одной карты
 * печатают тот же текст, поэтому один сценарий закрывает все печати.
 */
const COMBINING = new RegExp('[\\u0300-\\u036f]', 'g');

export function normalizeEffectText(text: string): string {
  return text
    .normalize('NFD')
    .replace(COMBINING, '')
    .replace(/[‘’`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[−–—]/g, '-')
    .replace(/×/g, 'x')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
