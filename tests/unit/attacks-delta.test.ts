import { describe, expect, it } from 'vitest';
import { parseRecognition, parseRereading, mergeReread } from '@/lib/deepseek';
import { attacksAgree, byScore, deltaParts, namesMatch, otherCard, searchName, type Candidate } from '@/lib/matching';
import { attackName, productFrom } from '@/lib/tcgplayer';

/**
 * Chrome владельца, 22 ноября 2026 (снимок real5-vibrava): «ビブラーバ δ-デルタ種 · HP 70» без номера.
 * Из-за пометки δ в имени печать колоды «封印!サーナイトex» 010/024 из TCGplayer не находилась, и первой с
 * «Похоже больше всего» вставала PCG9-036 — δ с тем же HP, но с другими атаками.
 */
describe('пометки δ в имени', () => {
  it('«δ-デルタ種», «（デルタ種）», «(Delta Species)» и «δ» снимаются, признак δ — отдельно', () => {
    expect(deltaParts('ビブラーバ δ-デルタ種')).toEqual({ name: 'ビブラーバ', delta: true });
    expect(deltaParts('ビブラバ（デルタ種）')).toEqual({ name: 'ビブラバ', delta: true });
    expect(deltaParts('Vibrava (Delta Species)')).toEqual({ name: 'Vibrava', delta: true });
    expect(deltaParts('Vibrava δ Delta Species')).toEqual({ name: 'Vibrava', delta: true });
    expect(deltaParts('Vibrava')).toEqual({ name: 'Vibrava', delta: false });
    expect(searchName('ビブラーバ δ-デルタ種')).toBe('ビブラーバ');
  });

  it('имена сравниваются без пометок; δ и не-δ — не одно имя', () => {
    expect(namesMatch('Vibrava δ Delta Species', 'Vibrava (Delta Species)')).toBe(1);
    expect(namesMatch('ビブラーバ δ-デルタ種', 'ビブラーバ')).toBeLessThan(0.8);
    expect(namesMatch('Vibrava', 'Vibrava')).toBe(1);
  });
});

describe('атаки', () => {
  it('модель отдаёт атаки объектами или строками, не больше четырёх; второй проход без атак — из первого', () => {
    const [card] = parseRecognition(
      JSON.stringify({
        cards: [{ name: 'ビブラーバ δ-デルタ種', number: null, hp: 70, attacks: [{ name: 'かみつく', englishName: 'Bite' }, 'ソニックノイズ', {}, '', 'a', 'b', 'c'] }],
      }),
    );
    expect(card!.attacks).toEqual([
      { name: 'かみつく', englishName: 'Bite' },
      { name: 'ソニックノイズ', englishName: null },
      { name: 'a', englishName: null },
      { name: 'b', englishName: null },
    ]);
    const [second] = parseRereading(JSON.stringify({ cards: [{ index: 1, name: 'ビブラーバ', hp: 70 }] }), 1);
    expect(mergeReread({ ...card!, box: [0, 0, 0.5, 0.5] }, second!)?.attacks).toEqual(card!.attacks);
  });

  it('имя атаки TCGplayer: без стоимости, урона и текста', () => {
    expect(attackName('[Colorless][Colorless] Knock Away (20+)<br> Flip a coin.')).toBe('Knock Away');
    expect(attackName('[Psychic] Sonic Noise (30)')).toBe('Sonic Noise');
    expect(
      productFrom({ productId: 1, productName: 'Vibrava (Delta Species)', customAttributes: { number: '010/024', hp: '70', attack1: '[Colorless] Bite (20)', attack2: '[Psychic][Colorless] Sonic Noise (30)<br>If…' } })?.attacks,
    ).toEqual(['Bite', 'Sonic Noise']);
  });

  const read = { attacks: [{ name: 'かみつく', englishName: 'Bite' }, { name: 'ソニックノイズ', englishName: 'Sonic Noise' }] };

  it('английские имена — с английскими (TCGplayer), японские — с японскими (TCGdex новых сетов)', () => {
    expect(attacksAgree(read, { attacks: { names: ['Bite', 'Sonic Noise'], lang: 'en' } })).toBe(true);
    expect(attacksAgree(read, { attacks: { names: ['Quick Attack'], lang: 'en' } })).toBe(false);
    expect(attacksAgree(read, { attacks: { names: ['かみつく'], lang: 'ja' } })).toBe(true);
    expect(attacksAgree(read, {})).toBeNull();
    expect(attacksAgree({}, { attacks: { names: ['Bite'], lang: 'en' } })).toBeNull();
    // Английских имён модель не дала — с английскими атаками сравнить нечего
    expect(attacksAgree({ attacks: [{ name: 'かみつく', englishName: null }] }, { attacks: { names: ['Bite'], lang: 'en' } })).toBeNull();
  });

  it('другие атаки — только минус к оценке, не «другая карта»: имена атак модель иногда придумывает', () => {
    const wrong = { cardId: 'PCG9-036', score: 0.025, attackMismatch: true } as Candidate;
    const right = { cardId: 'tp:611292', score: 0.55 } as Candidate;
    expect(otherCard(wrong)).toBe(false);
    expect([wrong, right].sort(byScore).map((item) => item.cardId)).toEqual(['tp:611292', 'PCG9-036']);
  });

  it('совпадение засчитывается и по английскому имени, если напечатанное прочитано неверно', () => {
    const charizard = { attacks: [{ name: 'バーニングダーク', englishName: 'Combustion Blast' }] };
    expect(attacksAgree(charizard, { attacks: { names: ['Combustion Blast'], lang: 'en' } })).toBe(true);
    // У TCGdex японское «かえんばく»: напечатанное прочитано неверно, английского там нет — не совпало
    expect(attacksAgree(charizard, { attacks: { names: ['かえんばく'], lang: 'ja' } })).toBe(false);
  });
});
