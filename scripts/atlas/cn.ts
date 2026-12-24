import type { AtlasSetInput } from '@/lib/atlas/format';
import { buildCnIndex } from '@/lib/cn-catalog';
import type { CatalogFacts } from '@/lib/atlas/input';
import { catalogInput, emptySet, mostCommon, numberOf, plain, readCn } from './read';
import { addSlot, draftOf, fillKinds, fillVariants, finish, settleByEnglish, type Draft } from './merge';
import type { AsiaResult } from './asia';
import { nameAttacks } from './attacks';
import { settleFacts } from './facts';
import { CHINESE, CHINESE_FRAMES } from './hand-names';
import { dexOf, simplifier, Translator } from './names';

/** Опечатки выгрузки в том, что напечатано после дроби. */
const TYPOS: Record<string, string> = { '2V-P': 'SV-P', '30th': '30th-P' };

/**
 * Карты издания для КНР: сеты, номера и ID — как в каталоге приложения (buildCnIndex). Английские имена — по
 * тайваньским парам, переписанным упрощёнными знаками, и по таблице видов.
 */
export function buildCn(taiwan: AsiaResult, japan: readonly Draft[]): { sets: AtlasSetInput[]; drafts: Draft[]; log: string[] } {
  const raw = readCn();
  const dex = new Map<number, number>();
  for (const collection of raw.collections) for (const card of collection.cards ?? []) {
    const number = numberOf((card.details as { pokedexCode?: string } | undefined)?.pokedexCode);
    if (number) dex.set(card.id, number);
  }
  const simple = simplifier();
  const toEnglish = new Translator('zh-cn', 'en');
  for (const draft of taiwan.drafts) for (const { card } of draft.slots) if (card.english) toEnglish.learn(simple(card.name), card.english);
  for (const [chinese, english] of CHINESE) toEnglish.say(chinese, english);
  for (const [chinese, english] of CHINESE_FRAMES) toEnglish.know(chinese, english);

  const drafts: Draft[] = [];
  const lost = new Map<string, number>();
  for (const set of buildCnIndex(raw).sets) {
    const draft = draftOf(emptySet({ id: set.id, name: set.name, date: set.releaseDate, serie: set.serie }), 'catalog');
    for (const card of set.cards) {
      const facts = card.facts as CatalogFacts;
      const written = card.number.includes('/') ? card.number.slice(card.number.indexOf('/') + 1).trim() : null;
      const total = TYPOS[written ?? ''] ?? written;
      const pokemon = facts.category === 'Pokemon';
      const numbers = card.prints.map((print) => dex.get(print.o)).filter((value) => value !== undefined);
      const english = toEnglish.translate(card.name);
      if (!english) lost.set(card.name, (lost.get(card.name) ?? 0) + 1);
      const named = pokemon ? dexOf(card.name, 'zh-cn') : [];
      const dexIds = named.length === 0 && pokemon && numbers[0] ? [numbers[0]] : named;
      addSlot(draft, {
        card: catalogInput(
          { ...facts, id: card.id, localId: card.localId, name: card.name },
          { total, english, dexIds, path: card.prints[0]?.i ?? null },
        ),
      });
    }
    draft.set.total = mostCommon(draft.slots.map((slot) => slot.card.total));
    drafts.push(draft);
  }
  nameAttacks(drafts.flatMap((draft) => draft.slots.map((slot) => slot.card)), japan, 'zh-cn');
  fillKinds(drafts, 'zh-cn');
  const changed = settleByEnglish(drafts, japan);
  const facts = settleFacts(drafts, japan, 'zh-cn');
  fillVariants(drafts);
  const top = [...lost].sort((a, b) => b[1] - a[1]);
  const log = [
    `zh-cn: без английского имени ${top.length} имён: ${top.slice(0, 150).map(([name, count]) => `${name}×${count}`).join(' ')}`,
    `zh-cn: вид исправлен по японской карте у ${changed.length}: ${changed.join('; ')}`,
    `zh-cn: HP, тип и стадия исправлены по японской карте у ${facts.length}: ${facts.join('; ')}`,
  ];
  return { sets: drafts.map(finish).sort((a, b) => (a.date ?? '0').localeCompare(b.date ?? '0')), drafts, log };
}
