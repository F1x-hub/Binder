import { KO_IMAGES } from '@/lib/ko-catalog';
import { KOREAN } from './hand-names';
import { addSlot, draftOf, type Draft } from './merge';
import { dexOf, Translator } from './names';
import { bare, catalogInput, emptyCard, emptySet, pad, plain, rarityOf, readTcgdex, type KoreaSet } from './read';
import { complete, printOf, printsIn, ranges, setBy, totalIn, type Print } from './secrets';

/**
 * Корейские карты, которых нет на официальном сайте: секретные старых сетов, часть промо и целые сеты, от Base Set 2000 года до колод
 * Classic. Что такая карта есть, говорит открытый каталог (readKorea), а сведения о ней — та же карта в японском или английском издании.
 */

/** Сеты каталога, которых на сайте нет: наш ID и японский сет с теми же картами. Base Set повторяет английский. */
const NEW_SETS: Record<string, [id: string, twin: string]> = {
  BASE: ['base1', ''], ADVP: ['ADV-P', ''], ADV1: ['ADV1', 'ADV1'], 'ADV1-K': ['ADV1-K', 'tp24133'], 'ADV1-A': ['ADV1-A', 'tp24132'], 'ADV1-M': ['ADV1-M', 'tp24131'],
  '20th': ['20th', '20th'], 'S8a-P': ['S8a-P', 'S8a-P'], CLF: ['CLF', 'tp23819'], CLK: ['CLK', 'tp23817'], CLL: ['CLL', 'tp23818'],
};

/** Секретные карты, которых нет и в каталоге: M7 только вышел, SR 요시다 경부보 из SMP2 видели на фото. */
const UNLISTED: Record<string, [from: number, to: number]> = { smp2: [25, 25], M7: [79, 114] };

/**
 * Промо без страницы на сайте: номер и та же карта в японском списке (en: — в английском, ko: — среди корейских). Рисунки сверены по
 * картинкам. «13–20=lt:SP-9» — восемь карт подряд.
 */
const PROMOS: Record<string, string> = {
  'ADV-P': '1=tp:613633',
  'S-P': '13–20=lt:SP-9 22=lt:SP-29 35=lt:SP-48 122=lt:SP-225 154–156=lt:SP-274',
  'SM-P': '118=lt:SMP-240',
  'SV-P': '106=SV-P-252 107=SV-P-047 108=SV-P-183 109–116=SV-P-202 117–123=SV-P-184 124=SV-P-244 125=SV2a-151 126=SV-P-001 127–130=SV-P-192',
  'XY-P':
    '122=lt:CP6-50 123=lt:XYP-191 162=lt:XYP-NAN78 171=lt:XYP-140 172=lt:XYP-NAN9 173=lt:XYP-37 174–175=lt:XYP-51 176=lt:XYP-256 181–183=en:xyp-XY173 184=lt:XYP-290 185–186=lt:XYP-224 187=lt:XYP-266 188=lt:XYP-NAN24 189=lt:XYP-284 190=lt:XYP-232 191=lt:XYP-228',
  'BW-P':
    '27=lt:MDB-8 28=lt:BWP-99 29=lt:BWP-222 30–31=lt:XYP-NAN57 32=lt:BWP-97 33=lt:KLD-15 34=lt:BWP-12 35=lt:BW1w-7 36=lt:BWP-53 48=en:bwp-BW60 51–52=lt:BWP-145 53=lt:BWP-179 54–56=ko:al:BW-P-001 57–58=lt:BWP-158 59–60=lt:BWP-216 61=lt:BWP-209 62=lt:BWP-219 63=lt:PBG-11 64=lt:BWP-231 65–72=lt:BWP-182',
};

/**
 * Сканы, которых сайт не показывает, а на его сервере они лежат: у секретных карт — рядом с остальными картами сета, у промо — по
 * номеру. Сверено по картинкам: у остальных сетов (Sun & Moon, SGG, SGI) под номерами выше итога лежат энергии и зеркальные печати.
 */
const SCANNED = new Set('bw1b bw1w bw7 SMI S8b S12a'.split(' '));
const PROMO_SCANS: Record<string, string> = { 'S-P': 'S/S-P/S-P', 'SV-P': 'SV/SV-P/SV-P' };
const isMissing = (code: string, number: number) => (code === 'S-P' ? number === 22 || number === 122 : code === 'S8b' && ((number >= 226 && number <= 229) || number >= 278));

/** «…/S12a/S12a_001.webp» → «…/S12a/S12a_173.webp». */
const scanOf = ({ set, slots }: Draft, number: string): string | null =>
  (SCANNED.has(set.id) && !isMissing(set.id, Number(number)) && slots.find(({ card }) => card.path?.startsWith('http'))?.card.path?.replace(/_\d+(?:_m)?(?=\.\w+$)/, `_${pad(number)}`)) || null;

/** Каким сетам списка соответствуют сеты каталога: где больше карт с теми же номером и именем. Коды у него местами свои — «XY8-Bb» вместо xy8b. */
export function koreaSets(korea: readonly KoreaSet[], drafts: readonly Draft[]): Map<KoreaSet, Draft> {
  const places = new Map<string, Set<Draft>>();
  for (const draft of drafts) {
    for (const { card } of draft.slots) {
      const key = `${bare(card.number)}|${plain(card.name)}`;
      places.set(key, (places.get(key) ?? new Set()).add(draft));
    }
  }
  return new Map(
    korea.flatMap((set) => {
      const votes = new Map<Draft, number>();
      for (const { number, name } of set.cards) for (const draft of places.get(`${bare(number)}|${plain(name)}`) ?? []) votes.set(draft, (votes.get(draft) ?? 0) + 1);
      const far = ({ slots }: Draft) => Math.abs(slots.length - set.cards.length);
      const [best] = [...votes].sort(([a, left], [b, right]) => right - left || far(a) - far(b));
      return best && best[1] >= set.cards.length / 2 ? [[set, best[0]] as const] : [];
    }),
  );
}

const isTrainer = ({ card }: Print): boolean => card.category === 'Trainer';

/**
 * Секретные карты сета под корейскими номерами. У покемонов номера японские, а тренеры стоят на тех же местах по корейскому алфавиту,
 * латиница первой: место — карты одного вида и одной редкости подряд.
 */
export function inKoreanOrder(prints: ReadonlyMap<string, Print>): Map<string, Print> {
  const rows = [...prints].sort(([a], [b]) => Number(a) - Number(b));
  const keyOf = ({ name }: Print) => (name ?? '').replace(/\(.*\)$|\s/g, '');
  for (let from = 0, to = 0; from < rows.length; from = to) {
    const [first, print] = rows[from]!;
    const isNext = ([number, other]: [string, Print], step: number) => isTrainer(print) && isTrainer(other) && Number(number) === Number(first) + step && other.card.kind === print.card.kind && other.rarity === print.rarity;
    for (to = from + 1; to < rows.length && isNext(rows[to]!, to - from); ) to++;
    const run = rows.slice(from, to).map(([, one]) => one).sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : 1));
    run.forEach((one, step) => (rows[from + step]![1] = one));
  }
  return new Map(rows);
}

/** Энергии каталог нумерует сам: на картах Classic вместо номера буквы, на остальных нет ничего. */
const ENERGIES: Record<string, string> = { 풀: 'GRA', 불꽃: 'FIR', 물: 'WAT', 번개: 'LIG', 초: 'PSY', 격투: 'FIG', 악: 'DAR', 강철: 'MET', 페어리: 'FAI' };
const energyOf = (name: string): string | undefined => ENERGIES[/^(?:기본 )?(\S+) 에너지(?: ?No\.)?$/.exec(name)?.[1] ?? ''];

/** Дополняет корейские сеты; sets — сеты каталога, узнанные среди наших, twins — их японские пары. */
export function addKorea(drafts: Draft[], korea: readonly KoreaSet[], sets: ReadonlyMap<KoreaSet, Draft>, twins: ReadonlyMap<Draft, Draft>, japan: readonly Draft[], toEnglish: Translator): string[] {
  const log: string[] = [];
  const toKorean = new Translator('en', 'ko');
  for (const { card } of drafts.flatMap(({ slots }) => slots)) if (card.english) toKorean.learn(card.english, card.name);
  for (const [name, english] of KOREAN) if (!toKorean.exact(english)) toKorean.learn(english, name);

  // Секретные карты
  const listed = new Map<Draft, Map<string, KoreaSet['cards'][number]>>();
  for (const [set, draft] of sets) listed.set(draft, new Map([...(listed.get(draft) ?? []), ...set.cards.map((card) => [bare(card.number), card] as const)]));
  for (const [draft, twin] of twins) {
    const total = Number(totalIn(draft));
    const own = new Map(draft.slots.map(({ card }) => [plain(card.english), card.name]));
    const [from, to] = UNLISTED[draft.set.id] ?? [1, 0];
    const secret = new Map(
      [...printsIn(twin, 'ja')].filter(([number]) => Number(number) > total).map(([number, print]) => {
        const english = print.card.english ?? '';
        return [number, { ...print, name: own.get(plain(english)) ?? toKorean.translate(english) ?? undefined }] as const;
      }),
    );
    const prints = new Map<string, Print>();
    for (const [number, print] of inKoreanOrder(secret)) {
      if (draft.numbers.has(number) || !(listed.get(draft)?.has(number) || (Number(number) >= from && Number(number) <= to))) continue;
      prints.set(number, { ...print, picture: scanOf(draft, number) ?? print.picture ?? listed.get(draft)?.get(number)?.image ?? null });
    }
    const unknown = [...prints].filter(([, { name }]) => !name).map(([number, { card }]) => `${number} ${card.english}`);
    const added = complete(draft, prints, () => null);
    const lost = [...(listed.get(draft) ?? [])].filter(([number, { name }]) => Number(number) > total && !draft.numbers.has(number) && !energyOf(name)).map(([number]) => number);
    if (added.length > 0 || lost.length > 0) log.push(`ko ${draft.set.id}: секретных добавлено ${added.length}: ${ranges(added)}${unknown.length > 0 ? `; без корейского имени ${unknown.join(', ')}` : ''}${lost.length > 0 ? `; нет печати у ${ranges(lost)}` : ''}`);
  }

  // Сеты, которых на сайте нет
  const english = readTcgdex('en');
  const englishPrint = (id: string): Print => {
    const at = id.lastIndexOf('-');
    const [set, number] = [id.slice(0, at), id.slice(at + 1)];
    const input = catalogInput(english.cards.get(set)!.find(({ localId }) => localId === number)!);
    const serie = /^[a-z]+/.exec(set)![0].replace(/p$/, '');
    return { card: { ...input, english: input.name, attacks: [], attacksEnglish: input.attacks }, rarity: rarityOf(english.rarity.get(id)), picture: `https://assets.tcgdex.net/en/${serie}/${set}/${number}` };
  };
  for (const set of korea) {
    const [id, code] = NEW_SETS[set.code] ?? [];
    if (!id) {
      if (!sets.has(set)) log.push(`ko: сета каталога нет в списке: ${set.code} «${set.name}» (${set.cards.length})`);
      continue;
    }
    const twin = code ? setBy(japan, code)! : undefined;
    const prints = twin ? twin.slots.map(({ card }) => printOf(twin, card, 'ja')) : set.code === 'BASE' ? english.cards.get('base1')!.map(({ id: card }) => englishPrint(card)) : [];
    const draft = draftOf(emptySet({ id, name: set.name, total: set.total, date: set.date ?? twin?.set.date ?? null, serie: twin?.set.serie ?? null }), 'korea');
    drafts.push(draft);
    const found = new Map<string, Print>();
    for (const { number, name: written, image } of id === 'ADV-P' ? [] : set.cards) {
      // «점토도리 lv.45», «렌트라 GL lv.X»; у тёмной и стальной энергии ADV вид — «особая»
      const name = written.replace(/ lv\.\d+$/, '').replace(/ lv\.X$/, ' LV.X').replace(/^기본 (?=(?:악|강철) )/, code === 'ADV1' ? '특수 ' : '$&');
      const known = toEnglish.translate(name);
      const energy = energyOf(written);
      const isNamed = ({ card }: Print) => plain(card.english) === plain(known);
      const same = prints.find(({ card }) => card.number && bare(card.number) === bare(number));
      // Номера те же, что в Японии, но в «20th Anniversary» тренеры стоят по-своему
      const print = same && (id !== '20th' || !known || isNamed(same)) ? same : known ? prints.find(isNamed) : undefined;
      const dex = dexOf(name, 'ko');
      if (print && !energy && !isNamed(print)) log.push(`ko ${id}: ${number} ${name} (${known ?? '?'}) — ${print.card.english} по номеру${dex.length > 0 && !dex.some((one) => print.card.dexIds.includes(one)) ? ': ДРУГОЙ ВИД' : ''}`);
      if (print) found.set(energy && code !== '20th' && id !== 'base1' ? energy : bare(number), { ...print, name, picture: print.picture ?? image });
      else if (energy) addSlot(draft, { card: emptyCard({ id: `al:${id}-.${energy}`, source: 'list', number: '', name, english: known, path: image }) });
      else log.push(`ko ${id}: ${number} ${name} (${known ?? '?'}) — печати нет: ${image}`);
    }
    if (id !== 'ADV-P') log.push(`ko ${id}: новый сет, карт ${complete(draft, found, () => null).length + draft.slots.filter(({ card }) => !card.number).length}`);
  }

  // Промо, которых нет на сайте
  const japanese = new Map(japan.flatMap((draft) => draft.slots.map(({ card }) => [card.id, { draft, card }] as const)));
  const own = new Map(drafts.flatMap((draft) => draft.slots.map(({ card }) => [card.id, { draft, card }] as const)));
  for (const [code, table] of Object.entries(PROMOS)) {
    const draft = setBy(drafts, code)!;
    const names = new Map([...sets].filter(([, one]) => one === draft).flatMap(([set]) => set.cards.map(({ number, name }) => [bare(number), name] as const)));
    if (code === 'ADV-P') names.set('1', '피카츄');
    const prints = new Map<string, Print>();
    for (const [number, id] of table.split(' ').flatMap(rowsOf)) {
      const from = id.startsWith('ko:') ? own.get(id.slice(3)) : japanese.get(id);
      if (!from && !id.startsWith('en:')) throw new Error(`${code} ${number}: карты ${id} нет`);
      const print = from ? printOf(from.draft, from.card, id.startsWith('ko:') ? 'ko' : 'ja') : englishPrint(id.slice(3));
      const scan = PROMO_SCANS[code] && !isMissing(code, Number(number)) ? `${KO_IMAGES}/${PROMO_SCANS[code]}_${pad(number)}.webp` : null;
      prints.set(number, { ...print, name: names.get(number), picture: scan ?? print.picture });
    }
    log.push(`ko ${code}: промо добавлено ${ranges(complete(draft, prints, () => null))}`);
  }
  return log;
}

/** «174–175=lt:XYP-51» → 174 — lt:XYP-51, 175 — lt:XYP-52. */
function rowsOf(item: string): Array<[number: string, id: string]> {
  const [numbers, id] = item.split('=') as [string, string];
  const [from, to = from] = numbers.split('–').map(Number) as [number, number?];
  const [, head, last] = /^(.*?)(\d+)$/.exec(id)!;
  return Array.from({ length: to - from + 1 }, (_, step) => [String(from + step), `${head}${String(Number(last) + step).padStart(last!.length, '0')}`]);
}
