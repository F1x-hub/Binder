import { describe, expect, it } from 'vitest';
import { effectKey, SELF } from '@/battle/cards/effect-key';

/** Тексты перепечаток из английской выгрузки TCGdex (21 ноября 2026): одна атака, разные печати. */
const REPRINTS: string[][] = [
  [
    "This attack does 30 more damage for each {C} in your opponent's Active Pokémon's Retreat Cost.",
    'This attack does 30 more damage for each Colorless in your opponent’s Active Pokémon’s Retreat Cost.',
    "This attack does 30 more damage for each Colorless in your opponent's Active Pokémon's Retreat Cost.",
  ],
  [
    "If the Defending Pokémon tries to attack during your opponent's next turn, your opponent flips a coin. If tails, that attack does nothing.",
    'If the Defending Pokémon tries to attack during your opponent’s next turn, your opponent flips a coin. If tails, that attack does nothing.',
    "If the Defending Pokemon tries to attack during your opponent's next turn, your opponent flips a coin. If tails, that attack does nothing.",
    "If the Defending Pokémon tries to attack during your opponent's next turn, your opponent flips a coin.  If tails, that attack does nothing.",
  ],
  ['Discard a Lightning Energy from this Pokémon', 'Discard a {L} Energy from this Pokémon.', 'Discard a Lightning Energy from this Pokémon.'],
  [
    "If your opponent's Active Pokémon is a {G} Pokémon, this attack does 30 more damage.",
    "If your opponent's Active Pokémon is a Grass Pokémon, this attack does 30 more damage.",
    'If your opponent’s Active Pokémon is a Grass Pokémon, this attack does 30 more damage.',
  ],
  [
    "During your opponent’s next turn, any damage done by attacks from the Defending Pokémon is reduced by 20 (before applying Weakness and Resistance).",
    "During your opponent's next turn, any damage done by attacks from the Defending Pokémon is reduced by 20 (before applying weakness and resistance).",
  ],
];

describe('effectKey', () => {
  it.each(REPRINTS.map((texts) => [texts[0]!.slice(0, 40), texts]))('перепечатки делят ключ: %s…', (_, texts) => {
    const keys = new Set((texts as string[]).map((text) => effectKey(text)));
    expect(keys.size).toBe(1);
  });

  it('числа остаются частью ключа: 30 и 60 урона — разные сценарии', () => {
    expect(effectKey('Flip a coin. If heads, this attack does 30 more damage.')).not.toBe(
      effectKey('Flip a coin. If heads, this attack does 60 more damage.'),
    );
  });

  it('японские обозначения энергии «[D]» тоже словом', () => {
    expect(effectKey('Whenever any of your [D] Pokémon is Knocked Out')).toBe('whenever any of your darkness pokemon is knocked out');
  });

  it('имя самой карты заменяется меткой, в том числе без механики в имени', () => {
    const old = effectKey("Flip a coin. If heads, Pikachu does 10 more damage.", 'Pikachu');
    const modern = effectKey("Flip a coin. If heads, Pikachu does 10 more damage.", 'Pikachu V');
    expect(old).toBe(`flip a coin. if heads, ${SELF} does 10 more damage`);
    expect(modern).toBe(old);
    // «Mew» внутри «Mewtwo» не трогается
    expect(effectKey('Search your deck for Mewtwo.', 'Mew')).toBe('search your deck for mewtwo');
    expect(effectKey("During your next turn, this Pokémon can't use Torrential Cannon.", 'Radiant Blastoise')).toBe(
      "during your next turn, this pokemon can't use torrential cannon",
    );
  });

  it('пустой текст — пустой ключ', () => {
    expect(effectKey('')).toBe('');
    expect(effectKey(null)).toBe('');
  });
});
