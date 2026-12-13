import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { attackOptions, energiesOf, hpHeight, hpOf, missingEnergy, placeHp, placeMenu, plural, retreatState, visibleHand } from '@/battle/hud/derive';
import { applyEvents, emptyBoard } from '@/battle/scene/board';
import { DEMO_BOOK } from '@/battle/demo/fixture';
import { DEMO_STEPS, INTRO_EVENTS } from '@/battle/demo/script';

describe('стоимость атак', () => {
  it('бесцветную оплачивает любая энергия, типовую — только своя', () => {
    expect(missingEnergy(['Fire', 'Fire'], ['Fire'])).toBe(1);
    expect(missingEnergy(['Fire', 'Colorless'], ['Fire', 'Water'])).toBe(0);
    expect(missingEnergy(['Fire', 'Colorless'], ['Water', 'Water'])).toBe(1);
    expect(missingEnergy(['Colorless', 'Colorless', 'Colorless'], ['Grass'])).toBe(2);
    expect(missingEnergy([], [])).toBe(0);
  });

  it('недоступная атака объясняет причину по-русски', () => {
    const charmander = DEMO_BOOK.get('sv03.5-004');
    const [blazing, steady] = attackOptions(charmander, ['Fire'], true);
    expect(blazing?.usable).toBe(true);
    expect(steady?.usable).toBe(false);
    expect(steady?.reason).toBe('нужна ещё 1 энергия');
    expect(attackOptions(charmander, [], true)[1]?.reason).toBe('нужна ещё 2 энергии');
    expect(attackOptions(charmander, ['Fire', 'Fire'], false, 'не твой ход')[1]?.reason).toBe('не твой ход');
  });

  it('урон подписан как на карте', () => {
    const arcanine = DEMO_BOOK.get('sv01-032');
    expect(attackOptions(arcanine, [], true).map((o) => o.damageLabel)).toEqual(['30+', '250']);
  });

  it('множественное число', () => {
    expect([1, 2, 5, 11, 21, 22, 25].map((n) => plural(n, 'энергия', 'энергии', 'энергий'))).toEqual([
      'энергия',
      'энергии',
      'энергий',
      'энергий',
      'энергия',
      'энергии',
      'энергий',
    ]);
  });
});

describe('HP после эволюции', () => {
  it('остаток считается от HP новой стадии, удар его только уменьшает', () => {
    const book = new Map([
      ['low', { docId: 'low', name: 'Charmander', category: 'Pokemon', source: 'manual', hp: 70, stage: 'Basic' }],
      ['mid', { docId: 'mid', name: 'Charmeleon', category: 'Pokemon', source: 'manual', hp: 100, stage: 'Stage1', evolvesFrom: 'Charmander' }],
    ] as const);
    const hand = { kind: 'hand', player: 'p1' } as const;
    let board = applyEvents(emptyBoard(), [
      { t: 'move', card: { id: 'c', docId: 'low', zone: hand }, from: hand, to: { kind: 'active', player: 'p1' }, reveal: true },
      { t: 'damage', target: 'c', amount: 30, weakness: false, resistance: false, hpLeft: 40 },
    ]);
    expect(hpOf(board, book, 'c')).toEqual({ left: 40, max: 70 });
    board = applyEvents(board, [{ t: 'evolve', from: 'c', to: { id: 'z', docId: 'mid', zone: hand } }]);
    expect(hpOf(board, book, 'z')).toEqual({ left: 70, max: 100 });
    board = applyEvents(board, [{ t: 'damage', target: 'z', amount: 20, weakness: false, resistance: false, hpLeft: 50 }]);
    expect(hpOf(board, book, 'z')).toEqual({ left: 50, max: 100 });
  });
});

describe('подписи по демо-партии', () => {
  const steps = DEMO_STEPS.flatMap((s) => (s.kind === 'events' ? s.events : []));
  const board = applyEvents(emptyBoard(), [...INTRO_EVENTS, ...steps]);

  it('HP и энергия своей активной карты', () => {
    expect(hpOf(board, DEMO_BOOK, 'a1')).toEqual({ left: 50, max: 70 });
    expect(energiesOf(board, DEMO_BOOK, 'a1')).toEqual(['Fire', 'Fire']);
    expect(energiesOf(board, DEMO_BOOK, 'b1')).toEqual(['Grass', 'Grass']);
  });

  it('карта без данных боя — HP неизвестен, а не ноль', () => {
    expect(hpOf(board, DEMO_BOOK, 'b4')).toBeNull();
  });

  it('отступление: хватает энергии и есть кем заменить', () => {
    expect(retreatState(board, DEMO_BOOK, 'p1')).toEqual({ usable: true });
    expect(retreatState(emptyBoard(), DEMO_BOOK, 'p1').usable).toBe(false);
  });

  it('новая карта видна в руке только после анимации', () => {
    const before = board;
    const after = applyEvents(before, [
      { t: 'move', card: { id: 'zz', docId: 'sv03-230', zone: { kind: 'deck', player: 'p1' } }, from: { kind: 'deck', player: 'p1' }, to: { kind: 'hand', player: 'p1' }, reveal: false },
    ]);
    expect(visibleHand(after, before, 'p1')).not.toContain('zz');
    expect(visibleHand(after, after, 'p1')).toContain('zz');
  });
});

/* ───────────── Контраст цветов --battle-* ───────────── */

function tokens(): Map<string, string> {
  const css = readFileSync(new URL('../../../../src/battle/hud/Hud.module.css', import.meta.url), 'utf8');
  const out = new Map<string, string>();
  for (const [, name = '', value = ''] of css.matchAll(/--battle-([\w-]+)\s*:\s*(#[0-9a-f]{6})\s*;/gi)) out.set(name, value);
  return out;
}

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('контраст интерфейса боя', () => {
  const t = tokens();
  const pairs: Array<[string, string]> = [
    ['text', 'bg'],
    ['text', 'panel'],
    ['text', 'panel-2'],
    ['muted', 'bg'],
    ['muted', 'panel'],
    ['muted', 'panel-2'],
    ['on-accent', 'accent'],
    ['on-danger', 'danger'],
    ['gold', 'panel'],
  ];
  it.each(pairs)('%s на %s не ниже 4.5:1', (fg, bg) => {
    const a = t.get(fg);
    const b = t.get(bg);
    expect(a, `нет --battle-${fg}`).toBeDefined();
    expect(b, `нет --battle-${bg}`).toBeDefined();
    expect(contrast(a!, b!)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('раскладка подписей', () => {
  const card = { x: 500, top: 400, bottom: 560, w: 115 };

  it('HP над картой, если между ней и картой выше хватает места', () => {
    const p = placeHp(card, 320, 'left');
    expect(p.mode).toBe('above');
    expect(p.y + hpHeight(card.w)).toBeLessThanOrEqual(card.top);
    expect(p.y).toBeGreaterThan(320);
  });

  it('HP сбоку, если места над картой нет, и не налезает на саму карту', () => {
    const p = placeHp(card, 390, 'right');
    expect(p.mode).toBe('side');
    expect(p.x - p.w / 2).toBeGreaterThanOrEqual(card.x + card.w / 2);
    const l = placeHp(card, 390, 'left');
    expect(l.x + l.w / 2).toBeLessThanOrEqual(card.x - card.w / 2);
  });

  it('меню атак между активной картой и колодой, не шире места до колоды', () => {
    const m = placeMenu(card, 900, 700, 2);
    expect(m.left).toBeGreaterThan(card.x + card.w / 2);
    expect(m.left + m.width).toBeLessThanOrEqual(900);
    expect(m.compact).toBe(false);
    // Тесно: меню поднимается к низу карты соперника, а не налезает на скамью
    const up = placeMenu(card, 900, 520, 2, 300);
    expect(up.top).toBeLessThan(card.top);
    expect(up.top).toBeGreaterThan(300);
    // Совсем тесно — сжатый вид
    expect(placeMenu(card, 900, 520, 2, 390).compact).toBe(true);
  });
});
