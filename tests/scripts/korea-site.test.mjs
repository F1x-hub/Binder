// Корейские карты со страниц pokemoncard.co.kr (scripts/atlas/korea-site.mjs): новых сетов в открытой выгрузке ещё нет.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newKoreanCards, siteCard } from '../../scripts/atlas/korea-site.mjs';

/** Страница карты: только то, что читает скрипт, в той же разметке. */
const page = ({ name = '모다피', file = 'MEGA/M7/M7_001.webp', code = '001/078 C', kind = '기본 포켓몬', pokemon = true } = {}) => `
<img src="/public-assets/home/data/cards.image_www/data/wmimages/${file}?w=512&v=1798016364" class="feature_image">
<span class="card-hp title">${name}</span>
${pokemon ? '<span class="hp_num">HP60</span> <img src="/x/type1.png" class="type_b" title="풀">' : ''}
<div class="pokemon-info"> 카드 종류 : ${kind}</div>
<div class="area-parent"><img src="/x/poke-ability.png"><h4><span class="skil_name">특성 이름</span></h4></div>
<div class="area-parent"><h4 class="left label"><span class="skil_name">친구찾기</span> </h4></div>
<div class="area-parent"><h4 class="left label"><span class="skil_name"><b>ex</b> 룰</span> </h4></div>
<a href="/cards?s=M7" class="search_href">MEGA 확장팩 「파동시커」</a>
${pokemon ? '<!--No. 069-->\n No. 069 꽃포켓몬 <br />' : ''}
<div><span class="p_num">${code.replace(/ (.+)/, '<span id="no_wrap_by_admin"> $1 </span>')} </span></div>
<p class="illustrator">일러스트<br />Tomokazu Komiya</p>`;
const NO_CARD = '<html><body><span class="card-hp title"></span></body></html>';

test('страница карты читается в запись открытой выгрузки', () => {
  const card = siteCard(page(), 'BS2026012001');
  assert.equal(card.path, 'site/M7/BS2026012001.json');
  assert.deepEqual([card.name, card.number, card.set_total, card.rarity, card.hp, card.pokedex_number], ['모다피', '001', '078', 'C', 60, 69]);
  assert.deepEqual([card.card_type, card.stage, card.types, card.author], ['Pokémon', '기본', ['Grass'], ['Tomokazu Komiya']]);
  // Способность и правило карты — не атаки
  assert.deepEqual(card.attacks, [{ name: '친구찾기' }]);
  assert.equal(card.set_full_name, 'MEGA 확장팩 「파동시커」');
  assert.equal(card.img, 'https://cards.image.pokemonkorea.co.kr/data/wmimages/MEGA/M7/M7_001.webp');
});

test('энергия без номера, промо без номера и страница без карты', () => {
  const energy = siteCard(page({ name: '기본 풀 에너지', code: 'GRA', kind: '기본 에너지', pokemon: false }), 'BS2026012100');
  assert.deepEqual([energy.number, energy.set_total, energy.card_type, 'hp' in energy], ['GRA', '-1', '기본 에너지', false]);
  const promo = siteCard(page({ file: 'MEGA/M-P/M-P_051.webp', code: 'M-P' }), 'MP000000051');
  assert.deepEqual([promo.number, promo.set_total, promo.path], ['', 'M-P', 'site/promo/MP000000051.json']);
  assert.equal(siteCard(NO_CARD, 'BS2026099001'), null);
});

test('читаются товары после последнего известного и новые промо; пропуск внутри ряда его не обрывает', async () => {
  const site = new Set(['BS2026012001', 'BS2026012002', 'BS2026012006', 'BS2026014001', 'MP000000052']);
  const asked = [];
  const cards = await newKoreanCards(
    new Set(['BS2025020001', 'BS2026011003', 'MP000000051']),
    async (id) => {
      asked.push(id);
      return site.has(id) ? page() : NO_CARD;
    },
    new Date('2026-12-24'),
  );
  assert.deepEqual(cards.map((card) => card.ko_id), [...site]);
  assert.ok(!asked.includes('BS2026011003') && !asked.includes('MP000000051'), 'известное второй раз не читается');
});
