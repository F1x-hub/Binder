// Корейские карты, которых ещё нет в выгрузке type-null: новые сеты и промо со страниц https://pokemoncard.co.kr/cards/detail/{ID}.
// Страница карты становится записью того же вида, что в выгрузке, — дальше её читает тот же код (ko.ts).

const TYPES = { 풀: 'Grass', 불꽃: 'Fire', 물: 'Water', 번개: 'Lightning', 초: 'Psychic', 격투: 'Fighting', 악: 'Darkness', 강철: 'Metal', 페어리: 'Fairy', 드래곤: 'Dragon', 무색: 'Colorless' };
const IMAGES = 'https://cards.image.pokemonkorea.co.kr/data/wmimages/';

const words = (html) =>
  html.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

/** Карта со страницы; null — такой карты нет: сайт отвечает не 404, а страницей без карты. */
export function siteCard(html, id) {
  const at = (pattern) => words(pattern.exec(html)?.[1] ?? '');
  const name = at(/class="card-hp title">([\s\S]*?)<\/span>/);
  const picture = /\/data\/wmimages\/([^"?]+)[^"]*" class="feature_image"/.exec(html)?.[1];
  if (!name || !picture) return null;
  // «001/078 C», «GRA» у энергии, «M-P» у промо без номера
  const [code, rarity] = at(/class="p_num">([\s\S]*?)<\/div>/).split(' ');
  const [number, total] = code.includes('/') ? code.split('/') : /-P$/.test(code) ? ['', code] : [code, '-1'];
  const kind = at(/카드 종류 :([^<]*)</);
  const stage = /^(\S+) 포켓몬(?: \||$)/.exec(kind)?.[1];
  const dex = /No\. 0*(\d+)\s/.exec(html)?.[1];
  // У способности перед именем знак «특성», у правила карты («ex 룰») в имени разметка
  const attacks = [...html.matchAll(/<div class="area-parent">([\s\S]*?)<\/div>/g)]
    .filter(([, block]) => !block.includes('poke-ability'))
    .map(([, block]) => words(/class="skil_name">([\s\S]*?)<\/span>/.exec(block)?.[1] ?? ''))
    .filter((attack) => attack && !/ 룰$/.test(attack));
  const product = at(/class="search_href">([^<]*)</);
  const folder = decodeURIComponent(picture.split('/').at(-2));
  return {
    path: `site/${/-P$/.test(folder) ? 'promo' : folder}/${id}.json`,
    ko_id: id, name, number, set_total: total, set_name: folder, set_full_name: product, card_type: stage ? 'Pokémon' : kind, img: IMAGES + picture,
    author: [at(/class="illustrator">일러스트<br \/>([\s\S]*?)<\/p>/)].filter((author) => author && author !== 'undefined'),
    ...(rarity ? { rarity } : {}),
    ...(stage ? { stage, hp: Number(at(/class="hp_num">HP([^<]*)</)) || undefined, types: [TYPES[/class="hp_num">[\s\S]*?title="([^"]*)"/.exec(html)?.[1]]].filter(Boolean), pokedex_number: dex && Number(dex), attacks: attacks.map((attack) => ({ name: attack })) } : {}),
  };
}

/** Страниц подряд без карты, после которых ряд кончился: внутри ряда промо бывает пропуск из трёх. */
const GAP = 8;

/**
 * Карты сайта, которых выгрузка не знает: сеты после последнего известного и промо «MP…». known — ID из выгрузки, page(id) — страница карты.
 * ID сета — «BS2026012001»: год, номер товара в году, номер карты.
 */
export async function newKoreanCards(known, page, now = new Date()) {
  const row = async (prefix, width, from) => {
    const cards = [];
    for (let at = from, empty = 0; empty < GAP; at += 4) {
      const ids = [0, 1, 2, 3].map((step) => prefix + String(at + step).padStart(width, '0'));
      for (const card of await Promise.all(ids.map(async (id) => siteCard(await page(id), id)))) {
        empty = card ? 0 : empty + 1;
        if (card) cards.push(card);
      }
    }
    return cards;
  };
  const ids = [...known];
  const last = ids.map((id) => /^BS(\d{7})\d{3}/.exec(id)?.[1] ?? '').sort().at(-1);
  const cards = [];
  for (let year = Number(last.slice(0, 4)); year <= now.getFullYear(); year++) {
    // Товары идут подряд, но один пропустить могут
    for (let box = year === Number(last.slice(0, 4)) ? Number(last.slice(4)) + 1 : 1, empty = 0; empty < 2; box++) {
      const found = await row(`BS${year}${String(box).padStart(3, '0')}`, 3, 1);
      empty = found.length > 0 ? 0 : empty + 1;
      cards.push(...found);
    }
  }
  const promos = ids.map((id) => Number(/^MP(0000\d{5})$/.exec(id)?.[1] ?? 0));
  cards.push(...(await row('MP', 9, Math.max(...promos) + 1)));
  return cards.filter(({ ko_id: id }) => !known.has(id));
}
