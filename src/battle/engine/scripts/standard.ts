/**
 * Сценарии частых тренеров и способностей (слой 1 из BattlePlan.md, «Уровни правил»).
 * Ключ — `effectKey` текста карты: перепечатки с тем же текстом получают тот же сценарий.
 * Движок сам ничего не регистрирует: страница боя и тесты вызывают `registerStandardScripts()`.
 *
 * Что выбирает игрок (какую карту найти, кого вылечить), спрашивается запросом `Prompt`
 * после розыгрыша; что делать с ответом — шаг `EffectStep` (effects/steps.ts).
 */
import { effectKey } from '../../cards/effect-key';
import type { BattleCard } from '../../contract';
import { benchCount, cardOf, draw, freeBenchIndex, inPlay, isBasicPokemon, log, shuffleDeck, toDiscard, type Game } from '../core';
import { registerPassive } from '../effects/passive';
import { registerCardScript } from '../effects/registry';
import { ask, matchesFilter, type CardFilter } from '../effects/steps';
import type { CardContext } from '../effects/types';
import type { PlayerId } from '../../contract';
import { other } from '../state';

/** Тексты карт так, как их отдаёт TCGdex (английские печати SV и Mega Evolution). */
export const TEXTS = {
  nestBall: 'Search your deck for a Basic Pokémon and put it onto your Bench. Then, shuffle your deck.',
  potion: 'Heal 30 damage from 1 of your Pokémon.',
  switch: 'Switch your Active Pokémon with 1 of your Benched Pokémon.',
  professorsResearch: 'Discard your hand and draw 7 cards.',
  bossOrders: "Switch in 1 of your opponent's Benched Pokémon to the Active Spot.",
  braveryCharm: 'The Basic Pokémon this card is attached to gets +50 HP.',
  jammingTower: "Pokémon Tools attached to each Pokémon (both yours and your opponent's) have no effect.",
  quickSearch:
    "Once during your turn, you may search your deck for a card and put it into your hand. Then, shuffle your deck. You can't use more than 1 Quick Search Ability each turn.",
  runErrand:
    "Once during your turn, if this Pokémon is in the Active Spot, you may use this Ability. Draw 2 cards. You can't use more than 1 Run Errand Ability each turn.",
  solarTransfer:
    'As often as you like during your turn, you may use this Ability. Move a Basic {G} Energy from 1 of your Pokémon to another of your Pokémon.',
} as const;

/**
 * Ключ сценария так, как его считает слой карт: имя карты в тексте становится «{self}»
 * (у Switch текст начинается со слова «Switch»), поэтому имя нужно.
 */
function key(text: string, cardName: string): string {
  return effectKey(text, cardName);
}

/** Поиск в колоде: варианты — подходящие карты; нечего найти — колода просто тасуется. */
function searchDeck(ctx: CardContext, filter: CardFilter, to: 'hand' | 'bench', text: string, min: 0 | 1): void {
  const { g, player } = ctx;
  const options = g.s.players[player].deck.filter((id) => matchesFilter(cardOf(g.s, id), filter));
  if (options.length === 0) {
    log(g, 'В колоде нет подходящей карты.');
    shuffleDeck(g, player);
    return;
  }
  ask(g, player, 'chooseCards', text, options, { kind: 'searchDeck', player, filter, to }, min, 1);
}

function benchOf(g: Game, player: PlayerId): string[] {
  return inPlay(g.s, player)
    .filter((r) => r.where !== 'active')
    .map((r) => r.slot.top);
}

function flagged(g: Game, player: PlayerId, flag: string): boolean {
  return g.s.players[player].turnFlags.includes(flag);
}

function isBasicGrassEnergy(card: BattleCard): boolean {
  return card.category === 'Energy' && card.energyKind === 'Basic' && (card.provides ?? []).some((u) => u === 'Grass');
}

/** Зарегистрировать сценарии (повторный вызов просто перезаписывает те же ключи). */
export function registerStandardScripts(): void {
  registerCardScript(key(TEXTS.nestBall, 'Nest Ball'), {
    validate: ({ g, player }) => (freeBenchIndex(g.s.players[player]) < 0 ? 'Скамейка полна: класть найденного некуда.' : null),
    run: (ctx) => searchDeck(ctx, 'basicPokemon', 'bench', 'Nest Ball: выберите базового покемона на скамейку.', 0),
  });

  registerCardScript(key(TEXTS.potion, 'Potion'), {
    validate: ({ g, player }) => (inPlay(g.s, player).some((r) => r.slot.damage > 0) ? null : 'Лечить некого: на ваших покемонах нет урона.'),
    run: ({ g, player }) => {
      const options = inPlay(g.s, player)
        .filter((r) => r.slot.damage > 0)
        .map((r) => r.slot.top);
      ask(g, player, 'chooseTarget', 'Potion: кого вылечить на 30?', options, { kind: 'heal', player, amount: 30 });
    },
  });

  registerCardScript(key(TEXTS.switch, 'Switch'), {
    validate: ({ g, player }) => (benchCount(g.s.players[player]) === 0 ? 'На скамейке никого: меняться не с кем.' : null),
    run: ({ g, player }) =>
      ask(g, player, 'chooseTarget', 'Switch: кто выходит в активные?', benchOf(g, player), { kind: 'switchOwn', player }),
  });

  registerCardScript(key(TEXTS.professorsResearch, "Professor's Research"), {
    run: ({ g, player }) => {
      // Сыгранная карта уже в сбросе: сбрасывается остальная рука
      for (const id of [...g.s.players[player].hand]) toDiscard(g, id);
      const n = draw(g, player, 7);
      log(g, `Рука сброшена, взято карт: ${n}.`);
    },
  });

  registerCardScript(key(TEXTS.bossOrders, "Boss's Orders"), {
    validate: ({ g, opponent }) => (benchCount(g.s.players[opponent]) === 0 ? 'На скамейке соперника никого нет.' : null),
    run: ({ g, player }) =>
      ask(g, player, 'chooseTarget', "Boss's Orders: кого из скамейки соперника вывести в активные?", benchOf(g, other(player)), {
        kind: 'gust',
        player,
      }),
  });

  registerCardScript(key(TEXTS.braveryCharm, 'Bravery Charm'), { run: () => {} });
  registerPassive(key(TEXTS.braveryCharm, 'Bravery Charm'), { hpBonus: (pokemon) => (isBasicPokemon(pokemon) ? 50 : 0) });

  registerCardScript(key(TEXTS.jammingTower, 'Jamming Tower'), { run: ({ g }) => log(g, 'Jamming Tower: инструменты не действуют.') });
  registerPassive(key(TEXTS.jammingTower, 'Jamming Tower'), { disablesTools: true });

  registerCardScript(key(TEXTS.quickSearch, 'Pidgeot ex'), {
    validate: ({ g, player }) => {
      if (flagged(g, player, 'Quick Search')) return 'Quick Search уже использована в этом ходу.';
      if (g.s.players[player].deck.length === 0) return 'Колода пуста: искать нечего.';
      return null;
    },
    run: (ctx) => {
      ctx.g.s.players[ctx.player].turnFlags.push('Quick Search');
      searchDeck(ctx, 'any', 'hand', 'Quick Search: какую карту взять из колоды?', 1);
    },
  });

  registerCardScript(key(TEXTS.runErrand, 'Mega Kangaskhan ex'), {
    validate: ({ g, player, source }) => {
      if (g.s.players[player].active?.top !== source) return 'Run Errand работает, только когда покемон активный.';
      if (flagged(g, player, 'Run Errand')) return 'Run Errand уже использована в этом ходу.';
      if (g.s.players[player].deck.length === 0) return 'Колода пуста.';
      return null;
    },
    run: ({ g, player }) => {
      g.s.players[player].turnFlags.push('Run Errand');
      draw(g, player, 2);
    },
  });

  registerCardScript(key(TEXTS.solarTransfer, 'Mega Venusaur ex'), {
    validate: ({ g, player }) => {
      const mine = inPlay(g.s, player);
      if (mine.length < 2) return 'Переносить некуда: нужен второй покемон в игре.';
      const any = mine.some((r) => r.slot.energy.some((id) => isBasicGrassEnergy(cardOf(g.s, id))));
      return any ? null : 'На ваших покемонах нет базовой энергии травы.';
    },
    run: ({ g, player }) => {
      const options = inPlay(g.s, player).flatMap((r) => r.slot.energy.filter((id) => isBasicGrassEnergy(cardOf(g.s, id))));
      ask(g, player, 'chooseCards', 'Solar Transfer: какую энергию травы перенести?', options, { kind: 'moveEnergyPick', player });
    },
  });
}

/** Для отладки и тестов: какие тексты закрыты сценарием. */
export function scriptedTexts(): string[] {
  return Object.values(TEXTS);
}
