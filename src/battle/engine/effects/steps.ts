/**
 * Шаги эффектов, которые ждут выбора игрока: поиск в колоде, цель, энергия для переноса.
 * Сценарий карты ставит запрос (`ask`) и кладёт в состояние, что сделать с ответом
 * (`EffectStep`). Шаг — чистые данные: состояние партии по-прежнему сериализуется в JSON,
 * повтор журнала даёт тот же результат.
 */
import type { BattleCard, InstanceId, PlayerId, Prompt } from '../../contract';
import {
  cardOf,
  clearConditions,
  freeBenchIndex,
  heal,
  inPlay,
  isBasicPokemon,
  log,
  moveEvent,
  nameOf,
  newSlot,
  reject,
  shuffleDeck,
  findSlot,
  type Game,
} from '../core';

/** Какие карты колоды подходят под поиск. */
export type CardFilter = 'any' | 'basicPokemon' | 'pokemon';

export type EffectStep =
  /** Найти в колоде до `max` карт и положить в руку или на скамейку, потом перетасовать. */
  | { kind: 'searchDeck'; player: PlayerId; filter: CardFilter; to: 'hand' | 'bench' }
  /** Вылечить выбранного своего покемона. */
  | { kind: 'heal'; player: PlayerId; amount: number }
  /** Поменять своего активного с выбранным со скамейки. */
  | { kind: 'switchOwn'; player: PlayerId }
  /** Вывести выбранного покемона скамейки соперника в активные. */
  | { kind: 'gust'; player: PlayerId }
  /** Перенос энергии, шаг 1: какую энергию. */
  | { kind: 'moveEnergyPick'; player: PlayerId }
  /** Перенос энергии, шаг 2: на кого. */
  | { kind: 'moveEnergyTo'; player: PlayerId; energy: InstanceId };

export function matchesFilter(card: BattleCard, filter: CardFilter): boolean {
  if (filter === 'any') return true;
  if (filter === 'pokemon') return card.category === 'Pokemon';
  return isBasicPokemon(card);
}

/** Поставить запрос эффекта. Вариантов нет — запрос не нужен, вызывающий решает сам. */
export function ask(
  g: Game,
  player: PlayerId,
  kind: Prompt['kind'],
  text: string,
  options: string[],
  step: EffectStep,
  min = 1,
  max = 1,
): void {
  g.s.prompt = { id: `${g.s.seq}:${kind}:${player}:${g.ev.length}`, player, kind, text, options, min, max };
  g.s.promptStep = step;
}

/** Ответ на запрос эффекта. Проверка вариантов уже сделана в `choose`. */
export function resolveStep(g: Game, by: PlayerId, step: EffectStep, picks: string[]): void {
  const s = g.s;
  const p = s.players[by];
  switch (step.kind) {
    case 'searchDeck': {
      for (const id of picks) {
        const i = p.deck.indexOf(id);
        if (i < 0) reject('Этой карты нет в колоде.');
        if (step.to === 'bench') {
          const slot = freeBenchIndex(p);
          if (slot < 0) reject('Скамейка полна.');
          p.deck.splice(i, 1);
          p.bench[slot] = newSlot(id, s.turn);
          moveEvent(g, id, { kind: 'deck', player: by }, { kind: 'bench', player: by, slot }, true);
        } else {
          p.deck.splice(i, 1);
          p.hand.push(id);
          moveEvent(g, id, { kind: 'deck', player: by }, { kind: 'hand', player: by, index: p.hand.length - 1 }, true);
        }
        log(g, `Найдено в колоде: ${nameOf(s, id)}.`);
      }
      if (picks.length === 0) log(g, 'В колоде ничего не выбрано.');
      shuffleDeck(g, by);
      return;
    }
    case 'heal': {
      const ref = findSlot(s, picks[0]!);
      if (!ref || ref.owner !== by) reject('Выберите своего покемона.');
      heal(g, ref, step.amount);
      return;
    }
    case 'switchOwn': {
      const i = p.bench.findIndex((b) => b?.top === picks[0]);
      if (i < 0 || !p.active) reject('Выберите покемона на своей скамейке.');
      const active = p.active;
      clearConditions(g, { owner: by, slot: active, where: 'active' });
      const benched = p.bench[i]!;
      p.bench[i] = active;
      p.active = benched;
      g.ev.push({ t: 'retreat', from: active.top, to: benched.top, discarded: [] });
      log(g, `${nameOf(s, benched.top)} выходит в активные.`);
      return;
    }
    case 'gust': {
      const opp = by === 'p1' ? 'p2' : 'p1';
      const q = s.players[opp];
      const i = q.bench.findIndex((b) => b?.top === picks[0]);
      if (i < 0 || !q.active) reject('Выберите покемона на скамейке соперника.');
      const active = q.active;
      clearConditions(g, { owner: opp, slot: active, where: 'active' });
      const benched = q.bench[i]!;
      q.bench[i] = active;
      q.active = benched;
      g.ev.push({ t: 'retreat', from: active.top, to: benched.top, discarded: [] });
      log(g, `${nameOf(s, benched.top)} соперника выходит в активные.`);
      return;
    }
    case 'moveEnergyPick': {
      const energy = picks[0]!;
      const holder = inPlay(s, by).find((r) => r.slot.energy.includes(energy));
      if (!holder) reject('Эта энергия не на ваших покемонах.');
      const options = inPlay(s, by)
        .filter((r) => r.slot !== holder.slot)
        .map((r) => r.slot.top);
      ask(g, by, 'chooseTarget', `Куда перенести ${nameOf(s, energy)}?`, options, { kind: 'moveEnergyTo', player: by, energy });
      return;
    }
    case 'moveEnergyTo': {
      const from = inPlay(s, by).find((r) => r.slot.energy.includes(step.energy));
      const to = findSlot(s, picks[0]!);
      if (!from || !to || to.owner !== by || to.slot === from.slot) reject('Выберите другого своего покемона.');
      from.slot.energy.splice(from.slot.energy.indexOf(step.energy), 1);
      to.slot.energy.push(step.energy);
      moveEvent(g, step.energy, { kind: 'attached', to: from.slot.top, as: 'energy' }, { kind: 'attached', to: to.slot.top, as: 'energy' }, true);
      log(g, `${cardOf(s, step.energy).name}: перенесена на ${nameOf(s, to.slot.top)}.`);
      return;
    }
  }
}
