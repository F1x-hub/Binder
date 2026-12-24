import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ASIA_REST, ASIA_STEP, asiaCardFrom, asiaPageFrom, asiaRegionOf, asiaSetsFrom, quotedName, withoutKind } from '@/lib/asia-tw';

/**
 * Разметка страниц — с настоящего сайта asia.pokemon-card.com (декабрь 2026), без шапки, подвала и описаний. Живую проверку
 * делает tests/live/asia-tw.live.test.ts.
 */
const TW_POKEMON = `
<h1 class="pageHeader cardDetail"> <span class="evolveMarker"> 基礎 </span> 滋汁鼴 </h1>
<div class="cardImage"> <img src="https://asia.pokemon-card.com/tw/card-img/tw00014000.png"> </div>
<p class="mainInfomation"> <span class="hitPoint">HP</span> <span class="number">60</span> <span class="slash">/</span> <span class="type">屬性</span> <img src="https://asia.pokemon-card.com/various_images/energy/Darkness.png"> </p>
<div class="skillInformation"> <h3 class="commonHeader"> 招式 </h3> <div class="skill"> <p class="skillHeader"> <span class="skillName">毒擊</span> <span class="skillCost"> <img src="https://asia.pokemon-card.com/various_images/energy/Colorless.png"> </span> <span class="skillDamage">20</span> </p> </div> </div>
<td class="weakpoint"> <img src="https://asia.pokemon-card.com/various_images/energy/Fighting.png"> ×2 </td>
<section class="expansionColumn"> <p> <span class="expansionSymbol"> <img src="https://asia.pokemon-card.com/tw/card-img/mark/twhk_M1L_exp.png"> </span> <span class="alpha"> I </span> <span class="collectorNumber"> 043/063 </span> </p> </section>
<div class="evolution"> <h3 class="commonHeader"> 進化 </h3> <li class="step active"><a href="http://asia.pokemon-card.com/tw/card-search/list/?keyword=滋汁鼴&searchType=evolve">滋汁鼴</a></li> </div>
<div class="extraInformation"> <h3>No.944 毒鼠寶可夢</h3> <p class="size"> 身高<span class="value">0.2m</span> </p> </div>
<div class="illustrator"> <h3>繪師</h3> <a href="/tw/card-search/list/?illustratorName=osare">osare</a> </div>
<section class="expansionLinkColumn"> <h3>收錄商品</h3> <a href="/tw/card-search/list/?expansionCodes=M1L"> 擴充包「超級勇氣」 </a> </section>`;

const ID_TOOL = `
<h1 class="pageHeader cardDetail"> Helm Menakutkan </h1>
<div class="skillInformation"> <h3 class="commonHeader"> Item Pokémon Tool </h3>
<div class="skill"> <p class="skillHeader"> <span class="skillName">[Peraturan Pokémon Tool]</span> </p> </div> <div class="skill"> <p class="skillHeader"> <span class="skillName"></span> </p> </div> </div>
<p> <span class="alpha"> E </span> <span class="collectorNumber"> 138/172 </span> </p>
<div class="illustrator"> <h3>Ilustrator</h3> <a href="/id/card-search/list/?illustratorName=sadaji">sadaji</a> </div>
<section class="expansionLinkColumn"> <h3>Ada di produk</h3> <a href="/id/card-search/list/?expansionCodes=SCC"> V Starter Deck Evolusi </a> </section>`;

const TH_ENERGY = `
<h1 class="pageHeader cardDetail"> เอนเนอร์จี้ฮีท[ไฟ] </h1>
<div class="skillInformation"> <h3 class="commonHeader"> พลังงานพิเศษ </h3> <div class="skill"> <p class="skillHeader"> <span class="skillName"></span> </p> </div> </div>
<span class="collectorNumber"> 156/159 </span>
<div class="illustrator"> <h3>นักวาด</h3> <a href="/th/card-search/list/?illustratorName=n/a">n/a</a> </div>
<a href="/th/card-search/list/?expansionCodes=SC3a"> ไชนี VMAX คอลเลกชัน ชุด A </a>`;

const TH_STAGE = `
<h1 class="pageHeader cardDetail"> <span class="evolveMarker"> ร่าง 1 </span> มารุมายน์ </h1>
<p class="mainInfomation"> <span class="hitPoint">HP</span> <span class="number">90</span> <span class="type">ประเภท</span> <img src="https://asia.pokemon-card.com/various_images/energy/Lightning.png"> </p>
<h3 class="commonHeader"> ท่าต่อสู้ </h3> <span class="skillName">รวบรวมบอล</span> <span class="skillName">โรลลิงแอทแทก</span>
<span class="collectorNumber"> 004/154 </span> <a href="/th/card-search/list/?expansionCodes=SC1a"> ซอร์ด & ชีลด์ ชุด A </a>`;

/** Правило Терасталь, способность и атака: сайт перечисляет их одинаково. */
const TW_RULES = `
<h1 class="pageHeader cardDetail"> <span class="evolveMarker"> 2階進化 </span> 大食花 </h1>
<p class="mainInfomation"> <span class="hitPoint">HP</span> <span class="number">150</span> <img src="https://asia.pokemon-card.com/various_images/energy/Grass.png"> </p>
<h3 class="commonHeader"> 招式 </h3> <span class="skillName">[太晶]</span> <span class="skillName">\u200c[特性] 酸液陷阱</span> <span class="skillName">綠葉吸取</span>
<span class="collectorNumber"> 003/078 </span> <a href="/tw/card-search/list/?expansionCodes=M7"> 擴充包「波導探求者」 </a>`;

/** Номера на промо нет, имя с видом карты и знаком нулевой ширины в конце. */
const TH_BARE = `<h1 class="pageHeader cardDetail"> มาสเตอร์บอล [ไอเท็ม]\u200b </h1> <h3 class="commonHeader"> การ์ดไอเท็ม </h3>`;

describe('страница карты официального сайта', () => {
  it('покемон: имя, номер, сет, HP, тип, стадия, вид, атаки и художник', () => {
    expect(asiaCardFrom('tw', 14000, TW_POKEMON)).toEqual({
      detailId: 14000,
      name: '滋汁鼴',
      number: '043',
      total: '063',
      also: [],
      setCode: 'M1L',
      setName: '超級勇氣',
      image: 'https://asia.pokemon-card.com/tw/card-img/tw00014000.png',
      facts: { category: 'Pokemon', stage: 'Basic', hp: 60, types: ['Darkness'], dexId: [944], illustrator: 'osare', attacks: [{ name: '毒擊' }] },
    });
    expect(asiaCardFrom('th', 4, TH_STAGE)?.facts).toMatchObject({ stage: 'Stage1', hp: 90, types: ['Lightning'], attacks: [{ name: 'รวบรวมบอล' }, { name: 'โรลลิงแอทแทก' }] });
  });

  it('карта без HP: вид — по заголовку над текстом, инструмент не принимается за предмет', () => {
    expect(asiaCardFrom('id', 137, ID_TOOL)).toMatchObject({ name: 'Helm Menakutkan', number: '138', total: '172', setCode: 'SCC', setName: 'V Starter Deck Evolusi', facts: { category: 'Trainer', trainerType: 'Tool', hp: null, types: [], dexId: [], illustrator: 'sadaji', attacks: [] } });
    expect(asiaCardFrom('th', 877, TH_ENERGY)).toMatchObject({ name: 'เอนเนอร์จี้ฮีท[ไฟ]', number: '156', facts: { category: 'Energy', energyType: 'Special', attacks: [] } });
  });

  it('правила и способности — не атаки', () => {
    expect(asiaCardFrom('tw', 20130, TW_RULES)?.facts).toMatchObject({ stage: 'Stage2', hp: 150, attacks: [{ name: '綠葉吸取' }] });
    expect(asiaCardFrom('th', 1, TH_STAGE.replace('รวบรวมบอล', 'เทรัสตัล'))?.facts.attacks).toEqual([{ name: 'โรลลิงแอทแทก' }]);
    expect(asiaCardFrom('th', 877, TH_ENERGY.replace('skillName"><', 'skillName">กฎซัพพอร์ต<'))?.facts.attacks).toEqual([]);
    for (const rule of ['Peraturan TAG TEAM', '[Peraturan V]', 'กฎV-UNION', '{Peraturan Pokémon-GX}']) {
      expect(asiaCardFrom('th', 1, TH_STAGE.replace('รวบรวมบอล', rule))?.facts.attacks, rule).toEqual([{ name: 'โรลลิงแอทแทก' }]);
    }
    expect(asiaCardFrom('id', 1, TH_STAGE.replace('รวบรวมบอล', 'Tag Bolt {GX}'))?.facts.attacks?.[0]).toEqual({ name: 'Tag Bolt GX' });
  });

  it('карта из двух или четырёх частей: все её номера; у промо без номера — только код', () => {
    const numbers = (printed: string) => {
      const { number, total, also } = asiaCardFrom('tw', 1, TW_POKEMON.replace('043/063', printed))!;
      return [number, total, also];
    };
    expect(numbers('168/174,169/174')).toEqual(['168', '174', ['169']]);
    expect(numbers('170/174,171/174,')).toEqual(['170', '174', ['171']]);
    expect(numbers('182/130 , 183/130')).toEqual(['182', '130', ['183']]);
    expect(numbers('137/S-P 138/S-P 139/S-P 140/S-P')).toEqual(['137', 'S-P', ['138', '139', '140']]);
    expect(numbers('SV-P')).toEqual(['', 'SV-P', []]);
  });

  it('стадия — по имени, если она в нём стоит: сайт пишет «lainnya» и «Basic»', () => {
    const stage = (name: string, marker: string) => asiaCardFrom('tw', 1, TW_POKEMON.replace('滋汁鼴 </h1>', `${name} </h1>`).replace(' 基礎 ', marker))?.facts.stage;
    expect([stage('Dialga & Palkia LEGEND', 'lainnya'), stage('Mewtwo V-UNION', 'basic'), stage('Charizard VMAX', '1階進化')]).toEqual(['LEGEND', 'V-UNION', 'VMAX']);
  });

  it('картинка — со страницы: в AS4D сканы лежат в .jpg', () => {
    expect(asiaCardFrom('tw', 14000, TW_POKEMON.replace('tw00014000.png', 'tw00013999.jpg'))?.image).toBe('https://asia.pokemon-card.com/tw/card-img/tw00013999.jpg');
    expect(asiaCardFrom('id', 137, ID_TOOL)?.image).toBe('https://asia.pokemon-card.com/id/card-img/id00000137.png');
  });

  it('имя с прописной буквы и с пробелом перед GX', () => {
    const named = (name: string) => asiaCardFrom('id', 1, ID_TOOL.replace('Helm Menakutkan', name))?.name;
    expect(['combusken', 'LurantisGX', 'Raichu & Alolan Raichu-GX', 'Porygon-ZGX', 'Venusaur & Snivy GX'].map(named)).toEqual(['Combusken', 'Lurantis GX', 'Raichu & Alolan Raichu GX', 'Porygon-Z GX', 'Venusaur & Snivy GX']);
    expect(asiaCardFrom('tw', 1, TW_POKEMON.replace('滋汁鼴 </h1>', '雷丘GX </h1>'))?.name).toBe('雷丘GX');
  });

  it('карта без номера и сета остаётся картой; чужая страница — null', () => {
    expect(asiaCardFrom('th', 9, TH_BARE)).toMatchObject({ name: 'มาสเตอร์บอล', number: '', total: null, setCode: null, setName: null, facts: { trainerType: 'Item' } });
    expect(asiaCardFrom('id', 1, '<h1>403 Forbidden</h1>')).toBeNull();
  });

  it('вид карты в скобках отрезается, тип энергии остаётся', () => {
    expect(withoutKind('ไนท์บอล [ไอเท็ม]')).toBe('ไนท์บอล');
    expect(withoutKind('เข็มขัด [ไอเท็มติดโปเกมอน]')).toBe('เข็มขัด');
    expect(withoutKind('พลังงานพื้นฐาน [ไฟ]')).toBe('พลังงานพื้นฐาน [ไฟ]');
  });

  it('имя сета — то, что в кавычках, а без них весь текст', () => {
    expect(quotedName('擴充包「超級勇氣」')).toBe('超級勇氣');
    expect(quotedName('Booster Pack "Berani"')).toBe('Berani');
    expect(quotedName('V Starter Deck Evolusi')).toBe('V Starter Deck Evolusi');
  });

  it('сайт есть только у трёх изданий', () => {
    expect((['zh-tw', 'id', 'th', 'zh-cn', 'ja', 'en'] as const).map(asiaRegionOf)).toEqual(['tw', 'id', 'th', null, null, null]);
  });
});

describe('выдача и форма поиска', () => {
  const list = `
    <p class="resultNumber">184</p> <p class="resultTotalPages">/ Total 10 halaman</p>
    <li class="card"> <a href="/id/card-search/detail/16488/"><img src="…/id00016488.png"></a> </li>
    <li class="card"> <a href="/id/card-search/detail/16489/"></a> <a href="/id/card-search/detail/16489/"></a> </li>`;

  it('число карт и страниц, карты по порядку и без повторов', () => {
    expect(asiaPageFrom(list, 'id')).toEqual({ cards: 184, pages: 10, ids: [16488, 16489] });
    expect(asiaPageFrom('<p>Tidak ada kartu</p>', 'id')).toEqual({ cards: 0, pages: 0, ids: [] });
  });

  it('сеты из формы: код и имя без слов «Booster Pack»', () => {
    const form = `
      <input id="checkbox95" type="checkbox" class="expansionCode" value="MA7" > <label for="checkbox95"> Booster Pack &quot;Fajar&quot; </label>
      <input id="checkbox90" type="checkbox" class="expansionCode" value="MATL" >
      <label for="checkbox90"> Starter Deck Lucario </label>`;
    expect(asiaSetsFrom(form)).toEqual([
      { code: 'MA7', name: 'Fajar' },
      { code: 'MATL', name: 'Starter Deck Lucario' },
    ]);
  });
});

describe('запросы к сайту', () => {
  const START = Date.UTC(2026, 11, 23);
  let calls: Array<{ url: URL; after: number }>;
  let answer: () => Response;

  // Очередь и пауза живут в модуле: каждому случаю — свой
  const fresh = () => {
    vi.resetModules();
    return import('@/lib/asia-tw');
  };

  beforeEach(() => {
    vi.useFakeTimers({ now: START });
    calls = [];
    answer = () => new Response(ID_TOOL);
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push({ url: new URL(url), after: Date.now() - START });
      return answer();
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('тридцать уходят сразу, дальше по одному в 1,2 секунды; за тишину место копится снова', async () => {
    const { readAsiaCard } = await fresh();
    const all = Promise.all(Array.from({ length: 33 }, (_, at) => readAsiaCard('id', at + 1)));
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(30);
    await vi.advanceTimersByTimeAsync(3 * ASIA_STEP);
    expect((await all).every((card) => card?.name === 'Helm Menakutkan')).toBe(true);
    expect(calls.slice(30).map(({ after }) => after)).toEqual([1200, 2400, 3600]);

    await vi.advanceTimersByTimeAsync(5 * ASIA_STEP);
    const before = calls.length;
    const more = Promise.all(Array.from({ length: 7 }, (_, at) => readAsiaCard('id', at + 100)));
    await vi.advanceTimersByTimeAsync(0);
    expect(calls.length - before).toBe(5);
    await vi.advanceTimersByTimeAsync(2 * ASIA_STEP);
    await more;
  });

  it('403 — минута без единого запроса, потом чтение продолжается', async () => {
    const { AsiaBusy, readAsiaCard } = await fresh();
    answer = () => new Response('Forbidden', { status: 403 });
    await expect(readAsiaCard('id', 1)).rejects.toBeInstanceOf(AsiaBusy);
    answer = () => new Response(ID_TOOL);
    await expect(readAsiaCard('id', 2)).rejects.toBeInstanceOf(AsiaBusy);
    await vi.advanceTimersByTimeAsync(ASIA_REST - 1);
    await expect(readAsiaCard('id', 2)).rejects.toBeInstanceOf(AsiaBusy);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await readAsiaCard('id', 2)).toMatchObject({ detailId: 2 });
  });

  it('другая ошибка — не пауза', async () => {
    const { AsiaBusy, readAsiaCard } = await fresh();
    answer = () => new Response('', { status: 500 });
    const failure = await readAsiaCard('id', 1).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(AsiaBusy);
    answer = () => new Response(ID_TOOL);
    expect(await readAsiaCard('id', 1)).not.toBeNull();
  });

  it('поиск: имя, несколько сетов одним запросом, HP и страница', async () => {
    const { asiaPage } = await fresh();
    await asiaPage('id', { keyword: 'Pikachu', codes: ['MA1', 'MA2'], hp: 60 }, 2);
    await asiaPage('th', { codes: ['M-P'], hp: 330 });
    await asiaPage('tw', { hp: 20 });
    const asked = calls.map(({ url }) => [url.pathname, Object.fromEntries(url.searchParams)]);
    expect(asked).toEqual([
      ['/id/card-search/list/', { keyword: 'Pikachu', expansionCodes: 'MA1,MA2', hpLowerLimit: '60', hpUpperLimit: '60', pageNo: '2' }],
      // В форме сайта HP от 30 до 300: за краем — «без границы»
      ['/th/card-search/list/', { expansionCodes: 'M-P', hpLowerLimit: '300', hpUpperLimit: 'none' }],
      ['/tw/card-search/list/', { hpLowerLimit: 'none', hpUpperLimit: '30' }],
    ]);
  });

  it('скан промо: карта с тем же именем нашлась девятой', async () => {
    const { findAsiaCard } = await fresh();
    const ids = Array.from({ length: 9 }, (_, at) => 500 + at);
    vi.stubGlobal('fetch', async (url: string) => {
      const id = /detail\/(\d+)/.exec(url)?.[1];
      return new Response(id ? ID_TOOL.replace('138/172', `${String(Number(id) - 400).padStart(3, '0')}/SV-P`) : ids.map((one) => `<a href="/id/card-search/detail/${one}/"></a>`).join(''));
    });
    expect(await findAsiaCard('id', { name: 'Helm Menakutkan', number: '108', setCode: 'SCC' })).toMatchObject({ detailId: 508, number: '108' });
  });

  it('форма без сетов — ошибка, а не «сетов нет»', async () => {
    const { asiaSets } = await fresh();
    await expect(asiaSets('id')).rejects.toThrow('нет сетов');
  });
});
