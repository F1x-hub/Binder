/**
 * Общий контракт боя Binder (черновик 1, 21 ноября 2026).
 *
 * Источник правды для трёх параллельных сессий: движок правил, боевые карты, сцена.
 * Каждая сессия копирует этот файл в `src/battle/contract.ts` БЕЗ ИЗМЕНЕНИЙ.
 * Если контракт надо поменять — не меняй сам: опиши нужную правку в отчёте,
 * её утверждает сессия-аудитор и рассылает всем.
 *
 * Движок не знает про сцену, сцена не знает про правила. Движок отдаёт события,
 * сцена проигрывает их очередью и никогда не ждёт, пока движок «дождётся анимации».
 */

/* ───────────── Типы энергии и анимации ───────────── */

export type EnergyType =
  | 'Grass' | 'Fire' | 'Water' | 'Lightning' | 'Psychic' | 'Fighting'
  | 'Darkness' | 'Metal' | 'Dragon' | 'Fairy' | 'Colorless';

/** Общие анимации приёмов. Одна программа на архетип, цвет — из типа атаки. */
export type AttackArchetype =
  | 'punch' | 'kick' | 'bite' | 'slash' | 'tackle' | 'tail' | 'peck'
  | 'fire' | 'water' | 'ice' | 'lightning' | 'grass' | 'poison' | 'psychic'
  | 'dark' | 'rock' | 'metal' | 'dragon' | 'wind' | 'beam' | 'projectile'
  | 'sound' | 'fairy' | 'sleep' | 'heal' | 'buff' | 'summon' | 'energy'
  | 'finisher'
  /** Запасная: общая анимация по типу энергии атаки. */
  | 'typeGeneric';

export type SpecialCondition = 'asleep' | 'burned' | 'confused' | 'paralyzed' | 'poisoned';

/* ───────────── Боевая карта (статические данные) ───────────── */

/** Откуда взяты данные для боя. 'none' — данных нет, карта играется только руками. */
export type BattleDataSource = 'tcgdex' | 'limitless' | 'cn' | 'manual' | 'none';

export interface BattleAttack {
  name: string;               // английское имя, если известно
  printedName?: string;       // как напечатано (японское и т. п.)
  cost: EnergyType[];
  /** Базовый урон числом; модификатор отдельно. 0 — без урона. */
  damage: number;
  damageMod?: '+' | '×' | '-';
  /** Текст эффекта по-английски, пустая строка — эффекта нет. */
  text: string;
  /** Ключ сценария: нормализованный текст (перепечатки делят один ключ). */
  effectKey?: string;
  archetype: AttackArchetype;
}

export interface BattleAbility {
  kind: 'Ability' | 'Poké-Power' | 'Poké-Body' | 'VSTAR Power' | 'Other';
  name: string;
  text: string;
  effectKey?: string;
}

export type CardCategory = 'Pokemon' | 'Trainer' | 'Energy';

export interface BattleCard {
  /** ID документа альбома (`sv03-125`, `SV2a-094_ja`, `x-ja-MBG-3`, `CSV1C-161_zh-cn`). */
  docId: string;
  name: string;               // английское, если известно, иначе напечатанное
  printedName?: string;
  category: CardCategory;
  source: BattleDataSource;
  /** Картинка лица: high и low (для WebGL). Может не быть — тогда табличка. */
  image?: { high: string; low: string };

  // Покемон
  hp?: number;
  types?: EnergyType[];
  stage?: 'Basic' | 'Stage1' | 'Stage2' | 'VMAX' | 'VSTAR' | 'MEGA' | 'BREAK' | 'LevelUp' | 'Restored';
  evolvesFrom?: string;
  /** Сколько призов за нокаут: 1, 2 (ex, V, GX), 3 (Mega ex, VMAX — сверить с правилами). */
  prizeValue?: 1 | 2 | 3;
  ruleBox?: 'ex' | 'Mega ex' | 'V' | 'VSTAR' | 'VMAX' | 'GX' | 'Radiant' | null;
  attacks?: BattleAttack[];
  abilities?: BattleAbility[];
  weakness?: { type: EnergyType; value: string }[];   // '×2'
  resistance?: { type: EnergyType; value: string }[]; // '-30'
  retreat?: number;

  // Тренер
  trainerType?: 'Item' | 'Supporter' | 'Stadium' | 'Tool' | 'Technical Machine';
  aceSpec?: boolean;
  text?: string;
  effectKey?: string;

  // Энергия
  energyKind?: 'Basic' | 'Special';
  provides?: EnergyType[];
}

/* ───────────── Состояние стола (то, что видит сцена) ───────────── */

export type PlayerId = 'p1' | 'p2';
/** Экземпляр карты в партии: у двух копий одной карты разные instanceId. */
export type InstanceId = string;

export type Zone =
  | { kind: 'deck'; player: PlayerId }
  | { kind: 'hand'; player: PlayerId; index?: number }
  | { kind: 'active'; player: PlayerId }
  | { kind: 'bench'; player: PlayerId; slot: number }
  | { kind: 'prize'; player: PlayerId; slot: number }
  | { kind: 'discard'; player: PlayerId }
  | { kind: 'lostZone'; player: PlayerId }
  | { kind: 'stadium' }
  /** Прицеплена к покемону: энергия, инструмент, предыдущая стадия эволюции. */
  | { kind: 'attached'; to: InstanceId; as: 'energy' | 'tool' | 'evolution' };

/** Что сцене нужно, чтобы нарисовать карту. Скрытая карта приходит без docId. */
export interface CardView {
  id: InstanceId;
  docId?: string;      // нет — рубашкой вверх (скрыта от этого игрока)
  zone: Zone;
}

export interface PokemonView extends CardView {
  damage: number;                 // в единицах урона (10 = один счётчик)
  conditions: SpecialCondition[];
  attached: CardView[];
}

/* ───────────── События движка ───────────── */

/**
 * Поток событий одного действия. Сцена проигрывает их по порядку.
 * Все события несут `seq` действия, из которого родились, — для журнала и повтора.
 */
export type BattleEvent =
  | { t: 'setupDeal'; player: PlayerId; hand: number; prizes: number }
  | { t: 'coinFlip'; player: PlayerId; heads: boolean; reason: 'firstTurn' | 'effect' | 'condition' }
  | { t: 'turnStart'; player: PlayerId; turn: number }
  | { t: 'move'; card: CardView; from: Zone; to: Zone; reveal: boolean }
  | { t: 'shuffle'; player: PlayerId }
  | { t: 'evolve'; from: InstanceId; to: CardView }
  | { t: 'attachEnergy'; energy: CardView; to: InstanceId }
  | { t: 'playTrainer'; card: CardView }
  | { t: 'useAbility'; source: InstanceId; name: string }
  | { t: 'retreat'; from: InstanceId; to: InstanceId; discarded: InstanceId[] }
  | {
      t: 'attack';
      attacker: InstanceId;
      name: string;
      archetype: AttackArchetype;
      energy: EnergyType;           // тип для цвета анимации
      targets: InstanceId[];
    }
  | { t: 'damage'; target: InstanceId; amount: number; weakness: boolean; resistance: boolean; hpLeft: number }
  | { t: 'heal'; target: InstanceId; amount: number; hpLeft: number }
  | { t: 'condition'; target: InstanceId; add?: SpecialCondition; remove?: SpecialCondition }
  | { t: 'knockout'; target: InstanceId }
  | { t: 'takePrize'; player: PlayerId; count: number }
  | { t: 'manualEffect'; source: InstanceId; text: string }   // ручной режим: показать текст
  | { t: 'log'; text: string }                                // строка журнала по-русски
  | { t: 'gameOver'; winner: PlayerId | null; reason: 'prizes' | 'noPokemon' | 'deckOut' | 'concede' | 'suddenDeath' };

/* ───────────── Действия игрока (вход движка) ───────────── */

export type BattleAction =
  | { a: 'mulligan' }
  | { a: 'placeActive'; card: InstanceId }
  | { a: 'placeBench'; card: InstanceId }
  | { a: 'ready' }
  | { a: 'playBasic'; card: InstanceId }
  | { a: 'evolve'; card: InstanceId; target: InstanceId }
  | { a: 'attachEnergy'; card: InstanceId; target: InstanceId }
  | { a: 'playTrainer'; card: InstanceId; targets?: InstanceId[] }
  | { a: 'useAbility'; source: InstanceId; index: number; targets?: InstanceId[] }
  | { a: 'retreat'; to: InstanceId; discard: InstanceId[] }
  | { a: 'attack'; index: number; targets?: InstanceId[] }
  | { a: 'choose'; promptId: string; picks: InstanceId[] }     // ответ на запрос движка
  | { a: 'manual'; op: ManualOp }                               // ящик инструментов
  | { a: 'endTurn' }
  | { a: 'concede' };

export type ManualOp =
  | { op: 'addDamage'; target: InstanceId; amount: number }
  | { op: 'move'; card: InstanceId; to: Zone }
  | { op: 'condition'; target: InstanceId; add?: SpecialCondition; remove?: SpecialCondition }
  | { op: 'flip' }
  | { op: 'shuffle' }
  | { op: 'draw'; count: number };
