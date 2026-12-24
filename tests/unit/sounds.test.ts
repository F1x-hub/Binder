import { beforeAll, describe, expect, it } from 'vitest';
import { Atlas } from '@/lib/atlas/format';
import { findCards, fold, heardWords, inEnglish, searchLists } from '@/lib/atlas/query';
import type { TcgdexLanguage } from '@/lib/languages';
import { heardIn, isHeardIn } from '@/lib/sounds';
import { readAtlas } from '../atlas';

/** Русских имён карт нет ни в одной базе: имя, написанное по-русски, ищется на слух среди английских. */
const lists: Atlas[] = [];
const words = new Set<string>();
beforeAll(async () => {
  for (const lang of ['en', 'ja', 'ko', 'zh-tw', 'zh-cn', 'id', 'th'] satisfies TcgdexLanguage[]) lists.push(new Atlas(await readAtlas(lang)));
  for (const atlas of lists) for (const name of atlas.data.dict.english) for (const word of fold(name).split(' ')) words.add(word);
});

describe('имя на слух', () => {
  it.each(
    `бульбазавр bulbasaur, ивизавр ivysaur, чармандер charmander, чаризард charizard, сквиртл squirtle, бластойз blastoise, баттерфри butterfree, пиджи pidgey,
    пикачу pikachu, райчу raichu, сэндшру sandshrew, нидоквин nidoqueen, клефейри clefairy, найнтейлс ninetales, джигглипафф jigglypuff, вайлплум vileplume,
    мяут meowth, псайдак psyduck, праймейп primeape, арканайн arcanine, алаказам alakazam, мачамп machamp, джеодуд geodude, слоупок slowpoke, магнемайт magnemite,
    фарфетчд farfetchd, дьюгонг dewgong, генгар gengar, экзегутор exeggutor, хитмончан hitmonchan, райхорн rhyhorn, ченси chansey, джинкс jynx, мэджикарп magikarp,
    гярадос gyarados, гаярдос gyarados, иви eevee, вапореон vaporeon, поригон porygon, аэродактиль aerodactyl, снорлакс snorlax, артикуно articuno, драгонайт dragonite,
    мьюту mewtwo, мью mew, эспеон espeon, амбреон umbreon, тайфложн typhlosion, сизор scizor, тиранитар tyranitar, лугия lugia, гардевуар gardevoir, рейкваза rayquaza,
    лукарио lucario, гиратина giratina, даркрай darkrai, аркеус arceus, зороарк zoroark, реширам reshiram, кюрем kyurem, грениндзя greninja, гренинджа greninja,
    сильвеон sylveon, ксернеас xerneas, мимикью mimikyu, солгалео solgaleo, зациан zacian, этернатус eternatus, корвинайт corviknight, мяускарада meowscarada,
    корайдон koraidon, огерпон ogerpon, терапагос terapagos, джованни giovanni, эрика erika`
      .split(',')
      .map((pair) => pair.trim().split(' ') as [string, string]),
  )('%s — %s', (russian, english) => expect(heardIn(russian, words)[0]).toEqual({ word: english, whole: true }));

  it('слово ещё печатают: подходит и начало, но не с двух звуков', () => {
    expect(heardIn('бульб', words)).toEqual([{ word: 'bulbasaur', whole: false }]);
    expect(heardIn('пик', words).map(({ word }) => word)).toContain('pikachu');
    expect(heardIn('пи', words).map(({ word }) => word)).not.toContain('pikachu');
  });

  it('у слов, которых на картах нет, ничего похожего', () => {
    for (const word of ['собака', 'привет', 'японская', 'радужная', 'птица']) expect(heardIn(word, words)).toEqual([]);
  });

  it('то, что на картах переводят, переводится: «ех» кириллицей, энергия, мистер', () => {
    expect(heardIn('ех', words)).toEqual([{ word: 'ex', whole: true }]);
    expect(heardIn('энергия', words)).toEqual([{ word: 'energy', whole: true }]);
  });

  it('у имени карты альбома: «хо-ох» — оба слова', () => {
    expect(isHeardIn('хо-ох', 'ho-oh')).toBe(true);
    expect(isHeardIn('хо-ох', 'hoopa')).toBe(false);
    expect(isHeardIn('пикачу', 'captain pikachu')).toBe(true);
    expect(isHeardIn('пикачу', 'pichu')).toBe(false);
  });
});

describe('поиск по спискам', () => {
  const found = (query: string) => {
    const { cards, similar } = searchLists(lists, query);
    return { names: new Set(cards.map(({ atlas, index }) => atlas.englishOf(index))), ids: cards.map(({ atlas, index }) => atlas.idOf(index)), similar };
  };

  it('карта с фото — по-русски, с номером и кодом промо', () => {
    expect(found('эспеон ех 028/30th-P').ids).toEqual(['30thSCZSLH-028']);
    expect(found('амбреон 029/30th-P').ids).toEqual(['30thSCZSLH-029']);
  });

  it('каждое слово обязательно', () => {
    expect(found('мега генгар ех').names).toEqual(new Set(['Mega Gengar ex']));
    expect([...found('мью').names].slice(0, 5).filter((name) => !/\bMew\b/.test(name ?? ''))).toEqual([]);
  });

  it('официальному сайту запрос уходит по-английски', () => {
    expect(inEnglish(lists, 'мега генгар ех MA2')).toBe('mega gengar ex MA2');
    expect(inEnglish(lists, 'хо-ох 001/063')).toBe('ho oh 001/063');
    expect(inEnglish(lists, 'собака')).toBe('собака');
    expect(inEnglish(lists, 'ピカチュウ 25')).toBe('ピカチュウ 25');
  });

  it('имя, которого в одном списке нет, не подменяется там похожим', () => {
    const cn = lists.find(({ lang }) => lang === 'zh-cn')!;
    expect(cn.data.dict.english).not.toContain('Quilladin');
    expect(heardWords(lists, 'квилладин').get('квилладин')).toContainEqual({ word: 'quilladin', whole: true });
    expect(findCards(cn, 'квилладин', heardWords(lists, 'квилладин'))).toEqual([]);
  });

  it('одно напечатанное имя, а по-английски карты разных лет зовут по-разному', () => {
    const ja = lists.find(({ lang }) => lang === 'ja')!;
    const names = findCards(ja, "Team Rocket's Moltres ex").map(({ index }) => ja.englishOf(index));
    expect(names).toContain("Team Rocket's Moltres ex");
  });
});
