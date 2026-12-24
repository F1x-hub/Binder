import { browser } from 'wxt/browser';
import { languageFromScript, normalizeLanguage, type CardLanguage } from '@/lib/languages';
import type { EditionStyle } from '@/lib/photo';
import { namesMatch, normalizeEnergyType, sameNumber, type Box, type CardAttack, type DetectedCard } from '@/lib/matching';

/**
 * Распознавание карт моделью DeepSeek. Ключ общий для клуба (config/deepseek, src/lib/club-deepseek.ts),
 * его добавляет админ; функции здесь получают ключ параметром.
 * Модель deepseek-flash (DeepSeek-V4.1-Flash) принимает картинки и умеет отвечать строго JSON.
 */
const API = 'https://api.deepseek.com';
export const DEEPSEEK_MODEL = 'deepseek-flash';
/** Где лежал личный ключ, пока ключ не стал общим для клуба. */
const LEGACY_KEY_STORAGE = 'deepseekKey';

/** Личный ключ из прежних настроек этого браузера: админ может перенести его в ключ клуба. */
export async function loadLegacyDeepseekKey(): Promise<string> {
  const stored: unknown = (await browser.storage.local.get(LEGACY_KEY_STORAGE))[LEGACY_KEY_STORAGE];
  return typeof stored === 'string' ? stored.trim() : '';
}

export async function forgetLegacyDeepseekKey(): Promise<void> {
  await browser.storage.local.remove(LEGACY_KEY_STORAGE);
}

export type KeyStatus = 'ok' | 'invalid' | 'no-model' | 'offline';

/** Проверка ключа без трат: список моделей бесплатный. */
export async function checkDeepseekKey(key: string): Promise<KeyStatus> {
  let response: Response;
  try {
    response = await fetch(`${API}/models`, { headers: { Authorization: `Bearer ${key.trim()}` } });
  } catch {
    return 'offline';
  }
  if (response.status === 401 || response.status === 403) return 'invalid';
  if (!response.ok) return 'offline';
  const body = (await response.json().catch(() => null)) as { data?: Array<{ id?: string }> } | null;
  return body?.data?.some((model) => model.id === DEEPSEEK_MODEL) ? 'ok' : 'no-model';
}

export type RecognizeFailure = 'invalid-key' | 'no-balance' | 'rate-limit' | 'failed' | 'offline';

export class RecognizeError extends Error {
  readonly reason: RecognizeFailure;

  constructor(reason: RecognizeFailure) {
    super(reason);
    this.name = 'RecognizeError';
    this.reason = reason;
  }
}

/** Правила чтения одной карты: общие для первого прохода (всё фото) и второго (вырезки). */
const FIELD_RULES = `- name: the card name exactly as printed, in the card's own language and script, with suffixes like ex, V, VMAX, VSTAR, GX. Do not translate it.
- englishName: the official English name of the card. If the card is in English, repeat name.
- number: the collector number before the slash, exactly as printed, keeping leading zeros and letters ("057", "TG05").
- total: the number after the slash exactly as printed, or null if there is no slash.
- setCode: the set code printed in small letters near the bottom-left corner, next to the regulation mark letter or the number, copied exactly ("OBF", "SV2a", "M2a", "MBG", "CSV1C"). If you cannot read it clearly, return null. Never guess it from the Pokémon or from the set you think the card belongs to.
- language: the language the card text is printed in: "en", "fr", "de", "it", "es", "pt", "ru", "ja", "zh-tw" (traditional Chinese characters), "zh-cn" (simplified Chinese characters), "ko", "id", "th", or "other". Judge by the printed text, not by the Pokémon.
- holo: true for holographic or reverse holo cards, false for regular ones, null if unsure.
- hp: the HP printed in large digits at the top right, as a number (70), or null for Trainer and Energy cards.
- type: the card's energy type, from the large symbol next to the HP and the card's colour: "Grass", "Fire", "Water", "Lightning", "Psychic", "Fighting", "Darkness", "Metal", "Fairy", "Dragon" or "Colorless"; null for Trainer and Energy cards.
- dexId: the National Pokédex number of the Pokémon whose name you read (Zorua is 570), or null for Trainer and Energy cards.
- illustrator: the artist name printed after "Illus." in small Latin letters, copied exactly, or null if you cannot read it.
- attacks: the card's attacks (not Poké-Body, Poké-Power or Ability), each as {"name": the attack name exactly as printed, "englishName": its official English name or null}; [] for Trainer and Energy cards.
- confidence: from 0 to 1, how sure you are that both name and number are right.
Copy number and total only from what you can actually read on this card. Never fill them in from what you know about the card, its artwork or the set you think it is from: many cards share a name and artwork style across sets. If the total is too small or blurry to read, return null for it. If you cannot read the number clearly, give your best reading of the visible digits and set confidence below 0.5. If you cannot see any digits of the number, return null for number: the card is still needed.
On cards from 2003–2010 the number (like "065/086") is printed very small in the bottom right corner, and Japanese cards of that time have only a set symbol, no set code: return setCode null for them.`;

const SYSTEM_PROMPT = `You read Pokémon Trading Card Game cards in photos.
For every card front that is visible, return what is printed on it. Include every card front, even when its number or set code is too small to read. Skip card backs (the side with the Poké Ball and the Pokémon logo).
Reply with JSON only, in this shape:
{"cards":[{"name":"","englishName":"","number":"","total":"","setCode":"","language":"","holo":false,"hp":0,"type":"","dexId":0,"illustrator":"","attacks":[{"name":"","englishName":""}],"box":[0,0,0,0],"confidence":0}]}
Rules:
${FIELD_RULES}
- box: where the card is in the photo, as [left, top, right, bottom] in thousandths of the photo width and height, from 0 to 1000.
If no card front is visible, reply {"cards":[]}.`;

const REREAD_PROMPT = `You read Pokémon Trading Card Game cards. Each image is one card cut out of a larger photo of a binder page; the images are labelled "Card 1", "Card 2" and so on. Neighbouring cards may show at the edges of an image: read only the card in the middle.
Reply with JSON only, one entry per image, in this shape:
{"cards":[{"index":1,"isCard":true,"name":"","englishName":"","number":"","total":"","setCode":"","language":"","holo":false,"hp":0,"type":"","dexId":0,"illustrator":"","attacks":[{"name":"","englishName":""}],"confidence":0}]}
Rules:
- index: the number of the image label.
- isCard: false if the image shows a card back (the side with the Poké Ball and the Pokémon logo) or no card at all; then leave the other fields null.
${FIELD_RULES}`;

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** Язык карты: письменность имени надёжнее ответа модели, дальше — что ответила модель. */
function languageOf(raw: unknown, name: string): CardLanguage {
  return languageFromScript(name) ?? normalizeLanguage(raw) ?? 'other';
}

/**
 * Рамка карты из ответа модели: углы в тысячных долях снимка (или в долях, если модель
 * ответила так) превращаются в [слева, сверху, ширина, высота] в долях. Кривая рамка отбрасывается.
 */
export function parseBox(value: unknown): Box | null {
  if (!Array.isArray(value) || value.length !== 4) return null;
  const numbers = value.map((item) => (typeof item === 'number' ? item : Number.NaN));
  if (!numbers.every(Number.isFinite)) return null;
  const scale = Math.max(...numbers) <= 1 ? 1 : 1000;
  const [left, top, right, bottom] = numbers.map((item) => Math.min(Math.max(item / scale, 0), 1)) as Box;
  if (right - left < 0.03 || bottom - top < 0.03) return null;
  const round = (value: number) => Math.round(value * 10000) / 10000;
  return [round(left), round(top), round(right - left), round(bottom - top)];
}

/** Номер, как его прочитала модель: без пробелов; «?», «-» и пустая строка — номер не прочитан. */
function numberText(value: unknown): string | null {
  const number = text(value)?.replace(/\s+/g, '') ?? null;
  return number && /[\p{L}\p{N}]/u.test(number) ? number : null;
}

/** Целое число из ответа модели в пределах: «70», 70 и «HP70» дают 70; всё остальное — null. */
function whole(value: unknown, min: number, max: number): number | null {
  const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.replace(/\D+/g, '') || Number.NaN) : Number.NaN;
  return Number.isInteger(number) && number >= min && number <= max ? number : null;
}

/** HP, тип, номер в покедексе и художник — только прочитанные (поля без значения не пишутся). */
/** Атаки из ответа модели: объекты {name, englishName} или просто строки, не больше четырёх. */
function attacksFrom(value: unknown): CardAttack[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item): CardAttack | null => {
      if (typeof item === 'string') return text(item) ? { name: text(item)!, englishName: null } : null;
      const raw = (item ?? {}) as Record<string, unknown>;
      const name = text(raw.name) ?? text(raw.englishName);
      return name ? { name, englishName: text(raw.englishName) } : null;
    })
    .filter((item): item is CardAttack => item !== null)
    .slice(0, 4);
}

function statsFrom(raw: Record<string, unknown>): Pick<DetectedCard, 'hp' | 'type' | 'dexId' | 'illustrator' | 'attacks'> {
  const hp = whole(raw.hp, 10, 400);
  const type = normalizeEnergyType(raw.type);
  const dexId = whole(raw.dexId, 1, 1100);
  const illustrator = text(raw.illustrator)?.slice(0, 60) ?? null;
  const attacks = attacksFrom(raw.attacks);
  return {
    ...(attacks.length > 0 ? { attacks } : {}),
    ...(hp ? { hp } : {}),
    ...(type ? { type } : {}),
    ...(dexId ? { dexId } : {}),
    ...(illustrator ? { illustrator } : {}),
  };
}

/**
 * Одна карта из ответа модели. Без имени карта не нужна (искать нечего); без номера — нужна:
 * мелкий номер старых карт модель часто не видит, а имя читает. Такая карта ищется по имени.
 */
function cardFrom(raw: Record<string, unknown>, box: DetectedCard['box']): DetectedCard | null {
  const name = text(raw.name) ?? text(raw.englishName);
  if (!name) return null;
  const confidence = typeof raw.confidence === 'number' ? Math.min(Math.max(raw.confidence, 0), 1) : 0.5;
  const number = numberText(raw.number);
  return {
    name,
    englishName: text(raw.englishName),
    number,
    // Число после дроби без номера ничего не даёт: искать по нему нечего
    total: number ? (text(raw.total)?.replace(/\s+/g, '') ?? null) : null,
    setCode: text(raw.setCode),
    holo: typeof raw.holo === 'boolean' ? raw.holo : null,
    language: languageOf(raw.language, name),
    box,
    // Номер не прочитан: карта сама не узнаётся, как бы модель ни была уверена в имени
    confidence: number ? confidence : Math.min(confidence, 0.4),
    ...statsFrom(raw),
  };
}

function cardList(content: string): Record<string, unknown>[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return [];
  }
  const list = (parsed as { cards?: unknown } | null)?.cards;
  return Array.isArray(list) ? list.slice(0, 20).map((item) => (item ?? {}) as Record<string, unknown>) : [];
}

/** Разбор ответа модели. Всё сомнительное отбрасывается, а не угадывается. */
export function parseRecognition(content: string): DetectedCard[] {
  return cardList(content)
    .map((raw) => cardFrom(raw, parseBox(raw.box)))
    .filter((card): card is DetectedCard => card !== null);
}

/** Что второй проход прочитал с вырезки: карта, рубашка (`back`) или ничего (`null` — оставить первый проход). */
export type Reread = DetectedCard | 'back' | null;

/**
 * Разбор ответа второго прохода для `count` вырезок по порядку. Карта ищется по `index`
 * (номер подписи «Card N»), без него — по порядку, если ответов столько же, сколько вырезок.
 */
export function parseRereading(content: string, count: number): Reread[] {
  const list = cardList(content);
  const result: Reread[] = Array.from({ length: count }, () => null);
  const indexed = list.length > 0 && list.every((raw) => typeof raw.index === 'number');
  if (!indexed && list.length !== count) return result;
  const seen = new Set<number>();
  list.forEach((raw, position) => {
    const slot = indexed ? (raw.index as number) - 1 : position;
    if (!Number.isInteger(slot) || slot < 0 || slot >= count || seen.has(slot)) return;
    seen.add(slot);
    result[slot] = raw.isCard === false ? 'back' : cardFrom(raw, null);
  });
  return result;
}

/**
 * Итог двух проходов для одной карты: прочитанное с вырезки заменяет прочитанное с общего фото,
 * рамка остаётся от первого прохода. Рубашка выбрасывается (null). Если второй проход
 * ничего не дал, остаётся первый. Если номер видел только первый проход, номер (с числом
 * после дроби) берётся оттуда, но с уверенностью не выше 0.5: на общем фото он мог быть угадан.
 */
export function mergeReread(first: DetectedCard, second: Reread): DetectedCard | null {
  if (second === 'back') return null;
  if (!second) return first;
  // Крупные надписи, которые второй проход не вернул, берутся из первого
  const stats = {
    ...(first.hp && !second.hp ? { hp: first.hp } : {}),
    ...(first.type && !second.type ? { type: first.type } : {}),
    ...(first.illustrator && !second.illustrator ? { illustrator: first.illustrator } : {}),
    ...(first.attacks && !second.attacks ? { attacks: first.attacks } : {}),
  };
  // Проходы назвали карту по-разному: чтение первого остаётся запасным, ищутся оба
  const { box: _box, alt: _alt, ...firstReading } = first;
  const alt = namesMatch(first.name, second.name) < 0.5 ? { alt: firstReading } : {};
  // Номера прочитаны разные: на вырезке он верен чаще, но не всегда, поэтому прочитанный первым не теряется
  const differs = first.number && second.number && !(sameNumber(first.number, second.number) && first.total === second.total);
  const line = differs && !alt.alt ? { otherLine: { number: first.number, total: first.total, setCode: first.setCode } } : {};
  if (!second.number && first.number) {
    return { ...second, ...stats, ...alt, number: first.number, total: first.total, box: first.box, confidence: Math.min(first.confidence, 0.5) };
  }
  return { ...second, ...stats, ...alt, ...line, box: first.box };
}

/** Сколько ждать ответа модели: обычный ответ — 3–15 с. */
const VISION_TIMEOUT = 60_000;

/** Часть сообщения для модели: текст или фото (JPEG в base64 из src/lib/photo.ts). */
export type VisionPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string; detail: 'high' } };

/**
 * Запрос к модели с фото и ответом строго в JSON: общий для сканера и оценки состояния.
 * Размышления выключены: так быстрее и дешевле, а для чтения фото их не нужно.
 */
export async function askVision(key: string, system: string, parts: VisionPart[], maxTokens: number): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${API}/chat/completions`, {
      // Без срока зависший запрос держал бы сканер вечно (на стенде 22 ноября 2026 один запрос второго
      // прохода не ответил за 9 минут). Второй проход при сбое оставляет прочитанное первым
      signal: AbortSignal.timeout(VISION_TIMEOUT),
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key.trim()}` },
      body: JSON.stringify({
        model: DEEPSEEK_MODEL,
        thinking: { type: 'disabled' },
        response_format: { type: 'json_object' },
        temperature: 0,
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: parts },
        ],
      }),
    });
  } catch {
    throw new RecognizeError('offline');
  }
  if (response.status === 401 || response.status === 403) throw new RecognizeError('invalid-key');
  if (response.status === 402) throw new RecognizeError('no-balance');
  if (response.status === 429) throw new RecognizeError('rate-limit');
  if (!response.ok) throw new RecognizeError('failed');
  const body = (await response.json()) as { choices?: Array<{ message?: { content?: string | null } }> };
  return body.choices?.[0]?.message?.content ?? '';
}

/** Итог двух проходов для всех карт фото: рубашки выброшены, где второго прохода нет — первый. */
export function mergePasses(first: DetectedCard[], rereads: Reread[]): DetectedCard[] {
  return first.flatMap((card, index) => {
    const merged = mergeReread(card, rereads[index] ?? null);
    return merged ? [merged] : [];
  });
}

/**
 * Чтения карт из записанных ответов модели (отчёт скана, фикстуры тестов): первый проход и пачки
 * второго с номерами карт — тот же разбор и то же слияние, что у сканера.
 */
export function readingsFromLog(firstPass: string, secondPass: readonly RereadLog[]): DetectedCard[] {
  const first = parseRecognition(firstPass);
  if (first.length < 2) return first;
  const rereads: Reread[] = first.map(() => null);
  for (const batch of secondPass) {
    if (!batch.raw) continue;
    parseRereading(batch.raw, batch.cards.length).forEach((reread, position) => {
      const index = batch.cards[position];
      if (index !== undefined && index < rereads.length) rereads[index] = reread;
    });
  }
  return mergePasses(first, rereads);
}

/**
 * Сколько вырезок за один запрос второго прохода — по одной. Замер на стенде 22 ноября 2026: вырезка
 * ゾロア в пачке из шести читалась как «ソルロック» или «ソロア» в 3 прогонах из 8, одна в запросе —
 * «ゾロア» 3 из 3. Запросы идут параллельно, так что не дольше; токенов больше только на подсказку.
 */
const REREAD_BATCH = 1;

/**
 * Второй проход: каждая карта по своей вырезке (src/lib/photo.ts, readingCrops), каждая вырезка
 * своим запросом (REREAD_BATCH), с подписью «Card 1». Вырезка null и неудачный запрос дают null — у этой карты
 * остаётся прочитанное первым проходом.
 */
/** Сырой ответ одной пачки второго прохода (для отчёта скана): номера карт и текст или ошибка. */
export type RereadLog = { cards: number[]; raw: string | null; error?: string };

export async function rereadCards(
  key: string,
  crops: Array<string | null>,
  onRaw?: (log: RereadLog) => void,
): Promise<Reread[]> {
  const result: Reread[] = crops.map(() => null);
  const slots = crops.flatMap((crop, index) => (crop ? [{ crop, index }] : []));
  const batches: Array<typeof slots> = [];
  for (let start = 0; start < slots.length; start += REREAD_BATCH) batches.push(slots.slice(start, start + REREAD_BATCH));
  await Promise.all(
    batches.map(async (batch) => {
      const parts: VisionPart[] = [{ type: 'text', text: `Read each of these ${batch.length} Pokémon cards and reply with JSON.` }];
      batch.forEach(({ crop }, position) => {
        parts.push({ type: 'text', text: `Card ${position + 1}:` });
        parts.push({ type: 'image_url', image_url: { url: crop, detail: 'high' } });
      });
      try {
        const content = await askVision(key, REREAD_PROMPT, parts, 300 + 220 * batch.length);
        onRaw?.({ cards: batch.map(({ index }) => index), raw: content });
        parseRereading(content, batch.length).forEach((reread, position) => {
          result[batch[position]!.index] = reread;
        });
      } catch (error) {
        // Второй проход — уточнение: без него остаётся прочитанное с общего фото
        onRaw?.({ cards: batch.map(({ index }) => index), raw: null, error: error instanceof Error ? error.message : 'failed' });
      }
    }),
  );
  return result;
}

/** Метка первого издания на фото: есть, точно нет, не разглядеть. */
export type EditionMark = 'first' | 'none' | 'unclear';

const EDITION_PROMPTS: Record<EditionStyle, { system: string; labels: [string, string] }> = {
  asian: {
    labels: ['Image 1, bottom-left:', 'Image 2, bottom-right:'],
    system: `You look at the two bottom corners of one Pokémon Trading Card Game card, cut out of a photo: image 1 is the bottom-left corner, enlarged and with stronger contrast, image 2 is the bottom-right part. Below or beside the card you may see the plastic pocket of a binder, a finger or a neighbouring card: ignore those.
Decide whether the card has the 1st Edition print mark. On Asian cards it is the bold numeral 1 standing on the tiny word EDITION between two thin bars. On a photo it often looks like a small dark "1" or upside-down "T" on a short dark line.
Where it can be:
- in the very bottom-left corner of the card face, to the left of the tiny illustration code and the © line (cards of 2003–2016);
- at the bottom right, above or beside the collector number and the set symbol (cards of 2001–2002).
These are NOT the mark: the "1" in "1進化", collector numbers such as 011/019, years, weakness, resistance and retreat symbols, regulation letters, set codes such as "sv7a", rarity symbols, set symbols at the bottom right, and round shop logos such as 7-Eleven.
Answer "first" only if you see the numeral 1 itself. Answer "none" if you clearly see the place and the mark is not there. Answer "unclear" if the corner is cut off, too blurred or covered by glare.
Reply with JSON only: {"left":"what is printed in the bottom-left corner of the card","right":"what is printed at the bottom right","mark":"first|none|unclear"}`,
  },
  western: {
    labels: ['Image 1, left side below the artwork:', 'Image 2, bottom-left corner:'],
    system: `You look at two parts of one Pokémon Trading Card Game card, cut out of a photo: image 1 is the left side just below the artwork, image 2 is the bottom-left corner. You may also see the plastic pocket of a binder, a finger or a neighbouring card: ignore those.
Decide whether the card has the 1st Edition stamp of 1999–2002: a small round black stamp with a white numeral 1 and the word EDITION curved over it. On Pokémon cards it is at the left edge just below the artwork, beside the line with the Pokémon's species, length and weight; on Trainer and Energy cards it is in the bottom-left corner.
These are NOT the stamp: evolution pictures, stage badges, energy symbols, set symbols, level and numbers.
Answer "first" only if you see the stamp itself. Answer "none" if you clearly see the place and there is no stamp. Answer "unclear" if the place is cut off, too blurred or covered by glare.
Reply with JSON only: {"left":"what is printed at the left edge just below the artwork","right":"what is printed in the bottom-left corner","mark":"first|none|unclear"}`,
  },
};

/** Ответ модели о метке; всё непонятное — «не разглядеть», а не «нет». */
export function parseEdition(content: string): EditionMark {
  try {
    const mark = (JSON.parse(content) as { mark?: unknown } | null)?.mark;
    return mark === 'first' || mark === 'none' ? mark : 'unclear';
  } catch {
    return 'unclear';
  }
}

/**
 * Метка первого издания — отдельный запрос по двум вырезкам (editionCrops в src/lib/photo.ts), и только у
 * карт, у которых первое издание бывает (mayHaveEdition): на современных картах модель принимала за
 * «1» знак регуляции. Общая подсказка чтения карты от этого не меняется.
 */
export async function readEdition(key: string, crops: readonly [string, string], style: EditionStyle, onRaw?: (content: string) => void): Promise<EditionMark> {
  const { system, labels } = EDITION_PROMPTS[style];
  const content = await askVision(
    key,
    system,
    crops.flatMap((crop, index): VisionPart[] => [
      { type: 'text', text: labels[index]! },
      { type: 'image_url', image_url: { url: crop, detail: 'high' } },
    ]),
    200,
  );
  onRaw?.(content);
  return parseEdition(content);
}

/** Карты на одном фото. imageDataUrl — JPEG в base64 (src/lib/photo.ts). */
export async function recognizeCards(key: string, imageDataUrl: string, onRaw?: (content: string) => void): Promise<DetectedCard[]> {
  // До 20 карт по ~130 токенов с рамкой, языком, HP и художником
  const content = await askVision(
    key,
    SYSTEM_PROMPT,
    [
      { type: 'text', text: 'Read the Pokémon cards in this photo and reply with JSON.' },
      { type: 'image_url', image_url: { url: imageDataUrl, detail: 'high' } },
    ],
    3200,
  );
  onRaw?.(content);
  return parseRecognition(content);
}

export function recognizeErrorMessage(error: unknown): string {
  if (error instanceof RecognizeError) {
    switch (error.reason) {
      case 'invalid-key':
        return 'Ключ DeepSeek клуба не подошёл. Скажи админу: он меняет ключ на странице «Админ».';
      case 'no-balance':
        return 'На счёте DeepSeek клуба закончились деньги. Скажи админу.';
      case 'rate-limit':
        return 'DeepSeek просит подождать. Попробуй через минуту.';
      case 'offline':
        return 'Нет связи с DeepSeek. Проверь интернет.';
      case 'failed':
        return 'DeepSeek не смог разобрать фото. Попробуй ещё раз.';
    }
  }
  return 'Не получилось распознать фото.';
}
