/**
 * Действия игроков. Каждый обработчик сначала проверяет действие и
 * отказывает `reject(...)` с причиной по-русски, потом меняет копию
 * состояния. Отказ в середине безопасен: копия выбрасывается.
 */
import type { BattleAction, BattleAttack, InstanceId, PlayerId } from '../contract';
import {
  advance,
  benchCount,
  cardOf,
  cardView,
  clearConditions,
  coin,
  draw,
  endTurn,
  findSlot,
  freeBenchIndex,
  gameOver,
  inPlay,
  isBasicPokemon,
  isEnergy,
  isFirstPlayersFirstTurn,
  log,
  moveEvent,
  mustOwnSlot,
  nameOf,
  newSlot,
  placeDamage,
  processKnockouts,
  reject,
  slotZone,
  startTurn,
  toDiscard,
  topCard,
  type Game,
  type SlotRef,
} from './core';
import { abilityEffectFor, attackEffectFor, trainerEffectFor } from './effects/registry';
import type { AttackContext, CardContext } from './effects/types';
import { resolveStep } from './effects/steps';
import { applyManual } from './manual';
import { applyWeaknessResistance, attachedUnits, canPayAttack, isGxAttack, isOncePerTurn, isVstarText, unitsOf } from './rules';
import { PLAYERS, other } from './state';

function takeFromHand(g: Game, player: PlayerId, id: InstanceId): void {
  const hand = g.s.players[player].hand;
  const i = hand.indexOf(id);
  if (i < 0) reject('Этой карты нет у вас в руке.');
  hand.splice(i, 1);
}

function mustBeInHand(g: Game, player: PlayerId, id: InstanceId | undefined): void {
  if (!id || !g.s.players[player].hand.includes(id)) reject('Этой карты нет у вас в руке.');
}

/* ───────────── Подготовка ───────────── */

function setupAction(g: Game, by: PlayerId, action: BattleAction): void {
  const s = g.s;
  const p = s.players[by];
  switch (action.a) {
    case 'placeActive': {
      if (p.ready) reject('Вы уже готовы.');
      if (p.active) reject('Активный покемон уже выбран.');
      mustBeInHand(g, by, action.card);
      if (!isBasicPokemon(cardOf(s, action.card))) reject('Активным можно выложить только базового покемона.');
      takeFromHand(g, by, action.card);
      p.active = newSlot(action.card, 0);
      moveEvent(g, action.card, { kind: 'hand', player: by }, { kind: 'active', player: by }, false);
      return;
    }
    case 'placeBench': {
      if (p.ready) reject('Вы уже готовы.');
      if (!p.active) reject('Сначала выберите активного покемона.');
      mustBeInHand(g, by, action.card);
      if (!isBasicPokemon(cardOf(s, action.card))) reject('На скамейку можно выложить только базового покемона.');
      const slot = freeBenchIndex(p);
      if (slot < 0) reject('Скамейка полна: на ней не больше 5 покемонов.');
      takeFromHand(g, by, action.card);
      p.bench[slot] = newSlot(action.card, 0);
      moveEvent(g, action.card, { kind: 'hand', player: by }, { kind: 'bench', player: by, slot }, false);
      return;
    }
    case 'ready': {
      if (p.ready) reject('Вы уже готовы.');
      if (!p.active) reject('Сначала выберите активного покемона.');
      p.ready = true;
      maybeStartGame(g);
      return;
    }
    case 'concede':
      gameOver(g, other(by), 'concede');
      return;
    default:
      reject('Партия ещё не началась: идёт подготовка.');
  }
}

/** Оба готовы. Если у кого-то есть карты за муллиганы соперника — сначала спросить. */
function maybeStartGame(g: Game): void {
  const s = g.s;
  if (!PLAYERS.every((pl) => s.players[pl].ready)) return;
  const bonus = PLAYERS.find((pl) => s.players[pl].mulliganBonus > 0);
  if (bonus) {
    const n = Math.min(s.players[bonus].mulliganBonus, s.players[bonus].deck.length);
    const options = Array.from({ length: n + 1 }, (_, i) => String(i));
    s.prompt = {
      id: `${s.seq}:mulliganDraw:${bonus}`,
      player: bonus,
      kind: 'mulliganDraw',
      text: `Соперник брал лишние муллиганы. Сколько карт взять (до ${n})?`,
      options,
      min: 1,
      max: 1,
    };
    s.promptStep = null;
    return;
  }
  s.phase = 'play';
  // Покемоны переворачиваются лицом вверх на своих местах.
  const cards = PLAYERS.flatMap((pl) => inPlay(s, pl).map((ref) => cardView(s, ref.slot.top, slotZone(ref))));
  g.ev.push({ t: 'reveal', cards });
  log(g, 'Покемоны открыты, партия началась.');
  startTurn(g, s.first!);
  advance(g);
}

/* ───────────── Ответ на запрос ───────────── */

function choose(g: Game, by: PlayerId, promptId: string, picks: string[]): void {
  const s = g.s;
  const prompt = s.prompt;
  if (!prompt) reject('Сейчас ничего выбирать не нужно.');
  if (prompt.player !== by) reject('Сейчас выбирает соперник.');
  if (prompt.id !== promptId) reject('Этот выбор уже не актуален.');
  if (picks.length < prompt.min || picks.length > prompt.max) {
    reject(prompt.min === prompt.max ? `Нужно выбрать ровно ${prompt.min}.` : `Нужно выбрать от ${prompt.min} до ${prompt.max}.`);
  }
  if (new Set(picks).size !== picks.length) reject('Один вариант выбран дважды.');
  for (const pick of picks) if (!prompt.options.includes(pick)) reject('Такого варианта нет.');
  s.prompt = null;
  const step = s.promptStep;
  s.promptStep = null;

  switch (prompt.kind) {
    case 'chooseFirst': {
      s.first = picks[0] === 'first' ? by : other(by);
      s.current = s.first;
      log(g, `Первым ходит: ${s.first}.`);
      return;
    }
    case 'mulliganDraw': {
      const p = s.players[by];
      const n = Number(picks[0]);
      p.mulliganBonus = 0;
      if (n > 0) draw(g, by, n);
      // Взятых базовых можно выложить на скамейку: игрок снова подтверждает готовность.
      if (n > 0) p.ready = false;
      maybeStartGame(g);
      return;
    }
    case 'promote': {
      const p = s.players[by];
      const i = p.bench.findIndex((b) => b?.top === picks[0]);
      if (i < 0 || p.active) reject('Этого покемона нет на скамейке.');
      const slot = p.bench[i]!;
      p.bench[i] = null;
      p.active = slot;
      moveEvent(g, slot.top, { kind: 'bench', player: by, slot: i }, { kind: 'active', player: by }, true);
      advance(g);
      return;
    }
    case 'chooseCards':
    case 'chooseTarget':
    case 'chooseOption': {
      if (!step) throw new Error('choose: у запроса эффекта нет шага');
      resolveStep(g, by, step, picks);
      processKnockouts(g);
      advance(g);
      return;
    }
  }
}

/* ───────────── Ход ───────────── */

function mustBeMyTurn(g: Game, by: PlayerId): void {
  if (g.s.current !== by) reject('Сейчас ход соперника.');
}

function playBasic(g: Game, by: PlayerId, id: InstanceId): void {
  const p = g.s.players[by];
  mustBeInHand(g, by, id);
  if (!isBasicPokemon(cardOf(g.s, id))) reject('На скамейку можно выложить только базового покемона.');
  const slot = freeBenchIndex(p);
  if (slot < 0 || benchCount(p) >= p.benchSize) reject('Скамейка полна: на ней не больше 5 покемонов.');
  takeFromHand(g, by, id);
  p.bench[slot] = newSlot(id, g.s.turn);
  moveEvent(g, id, { kind: 'hand', player: by }, { kind: 'bench', player: by, slot }, true);
}

function evolve(g: Game, by: PlayerId, id: InstanceId, target: InstanceId): void {
  const s = g.s;
  mustBeInHand(g, by, id);
  const card = cardOf(s, id);
  if (card.category !== 'Pokemon' || isBasicPokemon(card)) reject('Это не карта эволюции.');
  const ref = mustOwnSlot(s, target, by);
  if (ref.slot.top !== target) reject('Эволюционировать можно только верхнюю карту покемона.');
  const base = topCard(s, ref.slot);
  if (!card.evolvesFrom && !card.evolvesFromPrinted) reject('У карты не указано, из кого она эволюционирует.');
  // Эволюция сверяется по английскому и по напечатанному имени: у японских карт без перевода
  // известно только напечатанное.
  const from = [card.evolvesFrom, card.evolvesFromPrinted].filter((x): x is string => !!x);
  const names = [base.name, base.printedName].filter((x): x is string => !!x);
  if (!from.some((f) => names.includes(f))) reject(`${card.name} эволюционирует из ${from[0]}, а не из ${base.name}.`);
  if (s.players[by].turnsTaken <= 1) reject('В свой первый ход эволюционировать нельзя.');
  if (ref.slot.playedTurn >= s.turn) reject('Этот покемон вышел в игру или эволюционировал в этом ходу.');
  takeFromHand(g, by, id);
  // Эволюция снимает особые состояния и эффекты атак (книга, с. 11).
  clearConditions(g, ref);
  const sl = ref.slot;
  const prev = sl.top;
  sl.under.push(prev);
  sl.top = id;
  sl.playedTurn = s.turn;
  sl.abilitiesUsed = [];
  g.ev.push({ t: 'evolve', from: prev, to: cardView(s, id, slotZone(ref)) });
}

function attachEnergy(g: Game, by: PlayerId, id: InstanceId, target: InstanceId): void {
  const p = g.s.players[by];
  mustBeInHand(g, by, id);
  if (!isEnergy(cardOf(g.s, id))) reject('Это не карта энергии.');
  if (p.energyAttached) reject('Энергию из руки можно прикрепить только раз за ход.');
  const ref = mustOwnSlot(g.s, target, by);
  takeFromHand(g, by, id);
  ref.slot.energy.push(id);
  p.energyAttached = true;
  g.ev.push({ t: 'attachEnergy', energy: cardView(g.s, id, { kind: 'attached', to: ref.slot.top, as: 'energy' }), to: ref.slot.top });
}

function cardCtx(g: Game, by: PlayerId, source: InstanceId, targets: InstanceId[] | undefined): CardContext {
  return { g, player: by, opponent: other(by), source, targets: targets ?? [] };
}

function playTrainer(g: Game, by: PlayerId, id: InstanceId, targets: InstanceId[] | undefined): void {
  const s = g.s;
  const p = s.players[by];
  mustBeInHand(g, by, id);
  const card = cardOf(s, id);
  if (card.category !== 'Trainer') reject('Это не карта тренера.');
  const tool = card.trainerType === 'Tool' || card.trainerType === 'Technical Machine';
  if (!tool && targets?.length) reject('Цели этой карты выбираются после розыгрыша.');
  const effect = trainerEffectFor(card);
  const ctx = cardCtx(g, by, id, targets);
  const why = effect?.validate?.(ctx);
  if (why) reject(why);

  switch (card.trainerType) {
    case 'Supporter':
      if (p.supporterPlayed) reject('Помощника можно сыграть только один раз за ход.');
      if (isFirstPlayersFirstTurn(s)) reject('Кто ходит первым, в свой первый ход помощника не играет.');
      p.supporterPlayed = true;
      break;
    case 'Stadium':
      if (p.stadiumPlayed) reject('Стадион можно сыграть только один раз за ход.');
      if (s.stadium && cardOf(s, s.stadium.id).name === card.name) reject('Стадион с таким именем уже в игре.');
      p.stadiumPlayed = true;
      break;
    case 'Tool':
    case 'Technical Machine': {
      const ref = mustOwnSlot(s, targets?.[0], by);
      if (ref.slot.tools.length > 0) reject('На покемоне уже есть инструмент: больше одного нельзя.');
      takeFromHand(g, by, id);
      ref.slot.tools.push(id);
      const zone = { kind: 'attached' as const, to: ref.slot.top, as: 'tool' as const };
      g.ev.push({ t: 'playTrainer', card: cardView(s, id, zone) });
      moveEvent(g, id, { kind: 'hand', player: by }, zone, true);
      runCardEffect(g, ctx, effect, card.text);
      return;
    }
    default:
      break;
  }

  takeFromHand(g, by, id);
  if (card.trainerType === 'Stadium') {
    if (s.stadium) toDiscard(g, s.stadium.id);
    s.stadium = { id, owner: by };
    g.ev.push({ t: 'playTrainer', card: cardView(s, id, { kind: 'stadium' }) });
    moveEvent(g, id, { kind: 'hand', player: by }, { kind: 'stadium' }, true);
    runCardEffect(g, ctx, effect, card.text);
    return;
  }
  // Предмет и помощник: сыграть и сбросить.
  p.discard.push(id);
  g.ev.push({ t: 'playTrainer', card: cardView(s, id, { kind: 'discard', player: by }) });
  moveEvent(g, id, { kind: 'hand', player: by }, { kind: 'discard', player: by }, true);
  runCardEffect(g, ctx, effect, card.text);
}

function runCardEffect(g: Game, ctx: CardContext, effect: ReturnType<typeof trainerEffectFor>, text: string | undefined): void {
  if (effect) {
    effect.run(ctx);
    processKnockouts(g);
    advance(g);
  } else if (text?.trim()) {
    g.ev.push({ t: 'manualEffect', source: ctx.source, text });
  }
}

function useAbility(g: Game, by: PlayerId, source: InstanceId, index: number, targets: InstanceId[] | undefined): void {
  const s = g.s;
  const ref = mustOwnSlot(s, source, by);
  if (ref.slot.top !== source) reject('Способность есть только у верхней карты покемона.');
  const ability = topCard(s, ref.slot).abilities?.[index];
  if (!ability) reject('У покемона нет такой способности.');
  const vstar = ability.kind === 'VSTAR Power' || isVstarText(ability.text);
  if (vstar && s.players[by].vstarUsed) reject('Силу VSTAR можно использовать только один раз за партию.');
  if (isOncePerTurn(ability.text) && ref.slot.abilitiesUsed.includes(index)) {
    reject('Эту способность можно использовать только раз за ход.');
  }
  const effect = abilityEffectFor(ability);
  const ctx = cardCtx(g, by, source, targets);
  const why = effect?.validate?.(ctx);
  if (why) reject(why);
  if (vstar) s.players[by].vstarUsed = true;
  if (isOncePerTurn(ability.text)) ref.slot.abilitiesUsed.push(index);
  g.ev.push({ t: 'useAbility', source, name: ability.name });
  runCardEffect(g, ctx, effect, ability.text);
}

function retreat(g: Game, by: PlayerId, to: InstanceId, discard: InstanceId[]): void {
  const s = g.s;
  const p = s.players[by];
  const active = p.active;
  if (!active) reject('Нет активного покемона.');
  if (p.retreated) reject('Отступить можно только раз за ход.');
  if (active.conditions.includes('asleep')) reject('Спящий покемон не может отступить.');
  if (active.conditions.includes('paralyzed')) reject('Парализованный покемон не может отступить.');
  if (!p.bench.some(Boolean)) reject('На скамейке никого: отступать некому.');
  const benchIndex = p.bench.findIndex((b) => b?.top === to);
  if (benchIndex < 0) reject('Выберите покемона на своей скамейке.');
  const cost = topCard(s, active).retreat ?? 0;
  if (new Set(discard).size !== discard.length) reject('Одна энергия выбрана дважды.');
  for (const id of discard) if (!active.energy.includes(id)) reject('Сбросить можно только энергию с активного покемона.');
  const units = attachedUnits(s, discard).length;
  if (units < cost) reject(`Для отступления нужно сбросить энергию на ${cost}.`);
  // Лишнего не сбрасывают: без любой из выбранных карт стоимость уже не покрыта.
  for (const id of discard) {
    if (units - unitsOf(cardOf(s, id)).length >= cost) reject('Выбрано больше энергии, чем нужно для отступления.');
  }
  const activeRef: SlotRef = { owner: by, slot: active, where: 'active' };
  clearConditions(g, activeRef);
  for (const id of discard) toDiscard(g, id);
  const benched = p.bench[benchIndex]!;
  p.bench[benchIndex] = active;
  p.active = benched;
  p.retreated = true;
  g.ev.push({ t: 'retreat', from: active.top, to, discarded: discard });
}

function attack(g: Game, by: PlayerId, index: number, targets: InstanceId[] | undefined): void {
  const s = g.s;
  const p = s.players[by];
  if (isFirstPlayersFirstTurn(s)) reject('Кто ходит первым, в свой первый ход не атакует.');
  const active = p.active;
  if (!active) reject('Нет активного покемона.');
  if (active.conditions.includes('asleep')) reject('Спящий покемон не может атаковать.');
  if (active.conditions.includes('paralyzed')) reject('Парализованный покемон не может атаковать.');
  const card = topCard(s, active);
  const atk: BattleAttack | undefined = card.attacks?.[index];
  if (!atk) reject('У покемона нет такой атаки.');
  if (!canPayAttack(s, atk, active.energy)) reject(`Для атаки ${atk.name} не хватает энергии.`);
  const gx = isGxAttack(atk);
  const vstar = isVstarText(atk.text);
  if (gx && p.gxUsed) reject('Атаку GX можно использовать только один раз за партию.');
  if (vstar && p.vstarUsed) reject('Силу VSTAR можно использовать только один раз за партию.');

  const opp = other(by);
  const defSlot = s.players[opp].active;
  const ctx: AttackContext = {
    g,
    player: by,
    opponent: opp,
    attacker: { owner: by, slot: active, where: 'active' },
    defender: defSlot ? { owner: opp, slot: defSlot, where: 'active' } : null,
    attack: atk,
    targets: targets ?? [],
    damage: atk.damage,
    cancelled: false,
  };
  const effect = attackEffectFor(atk);
  const why = effect?.validate?.(ctx);
  if (why) reject(why);

  if (gx) p.gxUsed = true;
  if (vstar) p.vstarUsed = true;

  if (active.conditions.includes('confused') && !coin(g, by, 'condition')) {
    log(g, `${card.name} в смятении: атака не удалась.`);
    placeDamage(g, ctx.attacker, 30);
    processKnockouts(g);
    endTurn(g);
    return;
  }

  const benchTargets = (targets ?? []).filter((id) => {
    const r = findSlot(s, id);
    return r && r.where !== 'active';
  });
  g.ev.push({
    t: 'attack',
    attacker: active.top,
    name: atk.name,
    archetype: atk.archetype,
    energy: card.types?.[0] ?? 'Colorless',
    targets: [...(defSlot ? [defSlot.top] : []), ...benchTargets],
  });

  // Атака «×» без разобранного эффекта: урон неизвестен, его кладут руками.
  if (!effect && atk.damageMod === '×') ctx.damage = 0;
  effect?.beforeDamage?.(ctx);
  if (!ctx.cancelled && ctx.defender && ctx.damage > 0) {
    const r = applyWeaknessResistance(ctx.damage, card, topCard(s, ctx.defender.slot));
    placeDamage(g, ctx.defender, r.amount, r);
  }
  if (!ctx.cancelled) effect?.afterDamage?.(ctx);
  if (ctx.cancelled) log(g, `${atk.name}: атака ничего не сделала.`);

  const manual = !effect && atk.text.trim().length > 0;
  if (manual) g.ev.push({ t: 'manualEffect', source: active.top, text: atk.text });
  processKnockouts(g);
  if (manual && s.phase === 'play') {
    // Эффект делают руками, ход завершает сам игрок.
    s.afterAttack = true;
    advance(g);
    return;
  }
  endTurn(g);
}

/* ───────────── Разбор действия ───────────── */

export function playAction(g: Game, by: PlayerId, action: BattleAction): void {
  const s = g.s;
  if (s.phase === 'over') reject('Партия окончена.');
  if (action.a === 'concede') {
    gameOver(g, other(by), 'concede');
    return;
  }
  if (s.prompt) {
    if (action.a !== 'choose') {
      reject(s.prompt.player === by ? 'Сначала ответьте на запрос.' : 'Ждём, пока соперник сделает выбор.');
    }
    choose(g, by, action.promptId, action.picks);
    return;
  }
  if (action.a === 'choose') reject('Сейчас ничего выбирать не нужно.');
  if (s.phase === 'setup') {
    setupAction(g, by, action);
    return;
  }
  mustBeMyTurn(g, by);
  if (s.afterAttack && action.a !== 'manual' && action.a !== 'endTurn') {
    reject('Атака уже была: доделайте её эффект ящиком инструментов и завершите ход.');
  }
  switch (action.a) {
    case 'playBasic':
      return playBasic(g, by, action.card);
    case 'evolve':
      return evolve(g, by, action.card, action.target);
    case 'attachEnergy':
      return attachEnergy(g, by, action.card, action.target);
    case 'playTrainer':
      return playTrainer(g, by, action.card, action.targets);
    case 'useAbility':
      return useAbility(g, by, action.source, action.index, action.targets);
    case 'retreat':
      return retreat(g, by, action.to, action.discard);
    case 'attack':
      return attack(g, by, action.index, action.targets);
    case 'manual':
      applyManual(g, by, action.op);
      processKnockouts(g);
      advance(g);
      return;
    case 'endTurn':
      endTurn(g);
      return;
    case 'placeActive':
    case 'placeBench':
    case 'ready':
      reject('Подготовка уже закончилась.');
  }
}

