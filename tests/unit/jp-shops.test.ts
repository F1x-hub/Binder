import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cleanShopName, matchingShopItems, parseHareruya2, parseSnkrdunk } from '@/lib/jp-shops';

/**
 * Выдача поиска SNKRDUNK («ナックラー») и Hareruya2 («ビブラーバ»), записанная 22 ноября 2026 (обрезки
 * настоящих страниц). Карты владельца: ナックラー δ 009/024 и ビブラーバ δ 010/024 из колоды
 * «構築済みデッキ 封印!サーナイトex» — у TCGplayer у них нет картинки.
 */
const fixture = (name: string) => readFileSync(new URL(`../fixtures/shops/${name}`, import.meta.url), 'utf8');

describe('имя позиции магазина', () => {
  it('без пометок магазина, δ — отдельным признаком', () => {
    expect(cleanShopName('ナックラーδ-デルタ種 :1ED')).toEqual({ name: 'ナックラー', delta: true });
    expect(cleanShopName('ビブラーバδ-デルタ種(D){超}')).toEqual({ name: 'ビブラーバ', delta: true });
    expect(cleanShopName('フライゴン P')).toEqual({ name: 'フライゴン', delta: false });
    expect(cleanShopName('アブソルex ☆')).toEqual({ name: 'アブソルex', delta: false });
    expect(cleanShopName('スナヘビ:ミラー(CP){闘}')).toEqual({ name: 'スナヘビ', delta: false });
  });
});

describe('SNKRDUNK', () => {
  const items = parseSnkrdunk(fixture('snkrdunk-nakkura.html'));

  it('ナックラー δ 009/024 из колоды «封印! サーナイトex» — со своей картинкой', () => {
    const [item] = matchingShopItems(items, { name: 'ナックラー', number: '009', total: '024', delta: true });
    expect(item).toMatchObject({
      shop: 'snkrdunk',
      name: 'ナックラー',
      delta: true,
      product: '構築済みデッキ「封印! サーナイトex」',
      image: 'https://cdn.snkrdunk.com/upload_bg_removed/9644577c-89b3-4b29-ae45-149f9f02f173.webp',
    });
  });

  it('у каждой позиции своя картинка, а не соседней плитки', () => {
    const images = items.map((item) => item.image);
    expect(new Set(images).size).toBe(images.length);
    expect(items.length).toBeGreaterThan(5);
  });

  it('δ не путается с обычной печатью того же номера, чужой номер и знаменатель не подходят', () => {
    expect(matchingShopItems(items, { name: 'ナックラー', number: '009', total: '024', delta: false })).toEqual([]);
    expect(matchingShopItems(items, { name: 'ナックラー', number: '009', total: '068' })).toEqual([]);
    expect(matchingShopItems(items, { name: 'ビブラーバ', number: '009', total: '024' })).toEqual([]);
  });
});

describe('Hareruya2', () => {
  const items = parseHareruya2(fixture('hareruya2-vibrava.html'));

  it('ビブラーバ δ 010/024 — картинка, в имени файла которой тот же номер', () => {
    const [item] = matchingShopItems(items, { name: 'ビブラーバ', number: '010', total: '024', delta: true });
    expect(item).toMatchObject({ shop: 'hareruya2', name: 'ビブラーバ', delta: true, total: '024' });
    expect(item!.image).toMatch(/^https:\/\/www\.hareruya2\.com\/cdn\/shop\/products\/.*010024.*\.jpg$/);
  });
});
