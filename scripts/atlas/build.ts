import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync, constants } from 'node:zlib';
import { Atlas, packAtlas, type AtlasSetInput } from '@/lib/atlas/format';
import type { TcgdexLanguage } from '@/lib/languages';
import { buildAsia } from './asia';
import { buildCn } from './cn';
import { compare } from './compare';
import { buildEn } from './en';
import { buildJa } from './ja';
import { buildKo } from './ko';
import { source } from './read';

/**
 * Списки всех карт для расширения: npm run atlas:build. Откуда что берётся — SOURCES.md.
 * --lang=ja,ko — только эти языки; --out=<папка> — пробная сборка: вместо public/atlas, с отличиями от него; --log — подробно.
 */
const LISTS = 'public/atlas';
const args = process.argv.slice(2);
source.root = args.find((arg) => !arg.startsWith('--')) ?? source.root;
const only = args.find((arg) => arg.startsWith('--lang='))?.slice(7).split(',');
const verbose = args.includes('--log');
const out = args.find((arg) => arg.startsWith('--out='))?.slice(6) ?? LISTS;
mkdirSync(out, { recursive: true });

function write(lang: TcgdexLanguage, sets: AtlasSetInput[]): void {
  const cards = sets.flatMap((set) => set.cards);
  const data = packAtlas(lang, sets, new Date().toISOString().slice(0, 10));
  const text = JSON.stringify(data);
  const packed = gzipSync(text, { level: constants.Z_BEST_COMPRESSION });
  writeFileSync(`${out}/${lang}.gz`, packed);
  const share = (count: number) => `${count} (${Math.round((count / cards.length) * 100)} %)`;
  const pokemon = cards.filter((card) => card.category === 'Pokemon');
  console.log(
    `${lang}: сетов ${sets.length}, карт ${cards.length}, файл ${(packed.length / 1024).toFixed(0)} КБ (${(text.length / 1048576).toFixed(1)} МБ)`,
    `\n  английское имя ${share(cards.filter((card) => card.english).length)}, скан ${share(cards.filter((card) => card.scans || card.path).length)}, товар ${share(cards.filter((card) => card.product).length)}, художник ${share(cards.filter((card) => card.illustrator).length)}, редкость ${share(cards.filter((card) => card.rarity).length)}`,
    `\n  покемоны ${pokemon.length}: HP нет у ${pokemon.filter((card) => !card.hp).length}, типа нет у ${pokemon.filter((card) => card.types.length === 0).length}, вида нет у ${pokemon.filter((card) => card.dexIds.length === 0).length}, атак нет у ${pokemon.filter((card) => card.attacks.length + card.attacksEnglish.length === 0).length}; без категории ${cards.filter((card) => !card.category).length}`,
    `\n  откуда: ${Object.entries(Object.groupBy(cards, (card) => card.source)).map(([key, list]) => `${key} ${list!.length}`).join(', ')}`,
  );
  const ids = new Set<string>();
  const doubles = cards.filter((card) => ids.has(card.id) || !ids.add(card.id));
  if (doubles.length > 0) console.log(`  повторы ID: ${doubles.length}`, doubles.slice(0, 12).map((card) => card.id).join(' '));
  if (out !== LISTS) console.log(compare(`${LISTS}/${lang}.gz`, data).join('\n'));
}

const wants = (lang: string) => !only || only.includes(lang);
const started = Date.now();
const say = (log: readonly string[]) => (verbose ? console.log(log.join('\n')) : undefined);

// Японский — первым: на него опираются остальные
const ja = buildJa();
if (wants('ja')) {
  say(ja.log);
  write('ja', ja.sets);
}
if (wants('en')) {
  const en = buildEn(ja.drafts);
  say(en.log);
  write('en', en.sets);
}
const list = new Atlas(packAtlas('ja', ja.sets, ''));
if (wants('ko')) {
  const ko = buildKo(ja.drafts, list);
  say(ko.log);
  write('ko', ko.sets);
}
if (['zh-tw', 'zh-cn', 'id', 'th'].some(wants)) {
  const taiwan = buildAsia('zh-tw', ja.drafts, list);
  if (wants('zh-tw')) {
    say(taiwan.log);
    write('zh-tw', taiwan.sets);
  }
  if (wants('zh-cn')) {
    const cn = buildCn(taiwan, ja.drafts);
    say(cn.log);
    write('zh-cn', cn.sets);
  }
  if (wants('id') || wants('th')) {
    // Индонезийские покемоны названы по-английски, а номера у Индонезии и Таиланда общие: по ним узнаются тайские имена
    const latin = buildAsia('id', ja.drafts, list, [taiwan]);
    const th = buildAsia('th', ja.drafts, list, [taiwan, latin]);
    if (wants('th')) {
      say(th.log);
      write('th', th.sets);
    }
    if (wants('id')) {
      const id = buildAsia('id', ja.drafts, list, [taiwan, th]);
      say(id.log);
      write('id', id.sets);
    }
  }
}
console.log(`готово за ${((Date.now() - started) / 1000).toFixed(1)} с`);
