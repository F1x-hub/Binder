import { describe, expect, it } from 'vitest';
import { rarityOf } from '@/lib/rarity';

describe('редкость одним словом на все базы', () => {
  it.each([
    ['SR', 'Super Rare'], // type-null и ce-dric
    ['rare_sr_c', 'Super Rare'], // официальная японская база
    ['Super rare', 'Super Rare'], // TCGdex
    ['Super Rare Holo', 'Super Rare'], // TCGplayer
    ['Special illustration rare', 'Special Art Rare'],
    ['Kagayaku', 'Radiant Rare'],
    ['K', 'Radiant Rare'],
    ['(빛)', 'Rare Shining'],
    ['rare_s_2', 'Shiny Rare'],
    ['Futuristic Rare', 'Futuristic Rare'],
    [' ◆ ', 'Uncommon'],
  ])('%s → %s', (mark, name) => {
    expect(rarityOf(mark)).toBe(name);
  });

  it('незнакомый знак и пустое место — null', () => {
    for (const mark of ['QQ', '', ' ', null, undefined]) expect(rarityOf(mark)).toBeNull();
  });
});
