/**
 * Общий контракт боя Binder (версия 2, 21 ноября 2026).
 *
 * Источник правды для сессий боя: движок правил, боевые карты, сцена.
 * Лежит в `src/battle/contract.ts`; правки — только через сессию-аудитора.
 *
 * Движок не знает про сцену, сцена не знает про правила. Движок отдаёт события,
 * сцена проигрывает их очередью и никогда не ждёт, пока движок «дождётся анимации».
 *
 * Изменения версии 2 (сведены из отчётов трёх сессий):
 * - действие в журнале несёт игрока и номер (`LoggedAction`), события — номер действия;
 * - `Prompt` и `LegalAction` (допустимые действия с причинами) — в контракте;
 * - `setupDeal` и `takePrize` несут карты, новое событие `reveal`, снимок стола `BoardSnapshot`;
 * - `suddenDeath` → `tiebreaker` (тай-брейк с февраля 2026), действия `mulligan` больше нет;
 * - `provides`: элемент — одна единица энергии, массив внутри — «любой из этих типов»;
 * - `textLang`, `evolvesFromPrinted`, старые EX, TAG TEAM, V-UNION, Prism Star, LEGEND;
 * - `category: null` для карт без данных (`source: 'none'`).
 * Сеть (6.2): в действие, которое открывает карту, кладётся её `docId` (`reveals`);
 * скрытые карты движок соперника держит неизвестными, зёрна сверяются в конце партии.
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

/** Язык текстов атак и эффектов: 'en', если перевод есть, иначе язык карты ('ja', 'zh-cn', …). */
export type TextLang = string;

export interface BattleAttack {
  name: string;               // английское имя, если известно
  printedName?: string;       // как напечатано (японское и т. п.)
  cost: EnergyType[];
  /** Базовый урон числом; модификатор отдельно. 0 — без урона. */
  damage: number;
  damageMod?: '+' | '×' | '-';
  /** Текст эффекта (язык — `BattleCard.textLang`), пустая строка — эффекта нет. */
  text: string;
  /** Ключ сценария: нормализованный английский текст (перепечатки делят один ключ). */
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

export type RuleBox =
  | 'ex' | 'EX' | 'Mega ex' | 'V' | 'VSTAR' | 'VMAX' | 'V-UNION' | 'GX' | 'TAG TEAM'
  | 'Radiant' | 'Prism Star';

export interface BattleCard {
  /** ID документа альбома (`sv03-125`, `SV2a-094_ja`, `x-ja-MBG-3`, `CSV1C-161_zh-cn`). */
  docId: string;
  name: string;               // английское, если известно, иначе напечатанное
  printedName?: string;
  /** null — данных нет (`source: 'none'`), карта играется только руками. */
  category: CardCategory | null;
  source: BattleDataSource;
  /** Язык `text` у атак, способностей и тренера. Нет поля — 'en'. */
  textLang?: TextLang;
  /** Картинка лица: high и low (для WebGL). Может не быть — тогда табличка. */
  image?: { high: string; low: string };

  // Покемон
  hp?: number;
  types?: EnergyType[];
  stage?: 'Basic' | 'Stage1' | 'Stage2' | 'VMAX' | 'VSTAR' | 'MEGA' | 'BREAK' | 'LevelUp' | 'Restored' | 'V-UNION' | 'LEGEND';
  /** Из кого эволюционирует: английское имя, если известно. */
  evolvesFrom?: string;
  /** То же как напечатано. Движок сверяет эволюцию по обоим именам. */
  evolvesFromPrinted?: string;
  /** Сколько призов за нокаут: ex/V/GX/VSTAR/старые EX — 2; Mega ex, VMAX, TAG TEAM, V-UNION — 3. */
  prizeValue?: 1 | 2 | 3;
  ruleBox?: RuleBox | null;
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
  /**
   * Что даёт энергия. Элемент — одна единица: тип или список «любой из этих типов».
   * Double Turbo: ['Colorless', 'Colorless']; «одна единица любого типа» — [[все типы]].
   */
  provides?: (EnergyType | EnergyType[])[];
}

/* ───────────── Состояние стола (то, что видит сцена) ───────────── */

export type PlayerId = 'p1' | 'p2';
/** Экземпляр карты в партии (`p1-07`): номер даётся после тасовки, карту по нему не узнать. */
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
  /** Где карта сейчас; в событиях `attachEnergy` и `playTrainer` — откуда пришла. */
  zone: Zone;
}

export interface PokemonView extends CardView {
  damage: number;                 // в единицах урона (10 = один счётчик)
  conditions: SpecialCondition[];
  attached: CardView[];
}

/** Стол целиком глазами одного игрока: для переподключения и «только итог» с середины. */
export interface BoardSnapshot {
  viewer: PlayerId;
  /** Номер последнего применённого действия. */
  seq: number;
  turn: number;
  current: PlayerId;
  players: Record<PlayerId, {
    deck: number;
    hand: CardView[];             // у соперника — без docId
    active: PokemonView | null;
    bench: (PokemonView | null)[];
    prizes: (CardView | null)[];  // null — приз взят
    discard: CardView[];
    lostZone: CardView[];
  }>;
  stadium: CardView | null;
  winner?: PlayerId | null;
}

/* ───────────── События движка ───────────── */

/**
 * Поток событий одного действия. Сцена проигрывает их по порядку.
 * Номер действия, из которого родились события, — в `EventBatch.seq`.
 */
export type BattleEvent =
  | { t: 'setupDeal'; player: PlayerId; hand: CardView[]; prizes: CardView[] }
  | { t: 'coinFlip'; player: PlayerId; heads: boolean; reason: 'firstTurn' | 'effect' | 'condition' }
  | { t: 'turnStart'; player: PlayerId; turn: number }
  | { t: 'move'; card: CardView; from: Zone; to: Zone; reveal: boolean }
  /** Карты переворачиваются лицом вверх на месте (конец подготовки, показ руки). */
  | { t: 'reveal'; cards: CardView[] }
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
  /** Какие призы взяты; у соперника карты без docId. */
  | { t: 'takePrize'; player: PlayerId; cards: CardView[] }
  | { t: 'manualEffect'; source: InstanceId; text: string }   // ручной режим: показать текст
  | { t: 'log'; text: string }                                // строка журнала по-русски
  | { t: 'gameOver'; winner: PlayerId | null; reason: 'prizes' | 'noPokemon' | 'deckOut' | 'concede' | 'tiebreaker' };

export interface EventBatch {
  seq: number;
  by: PlayerId | null;            // null — события раздачи и проверки между ходами
  events: BattleEvent[];
}

/* ───────────── Запросы движка ───────────── */

/** Движок ждёт выбора игрока. Ответ — действие `choose` с этим `id`. */
export interface Prompt {
  id: string;
  player: PlayerId;
  kind: 'chooseFirst' | 'promote' | 'mulliganDraw' | 'chooseCards' | 'chooseTarget' | 'chooseOption';
  /** Пояснение по-русски. */
  text: string;
  /** Варианты: ID карт или строковые значения ('first', 'second', '2'). */
  options: string[];
  min: number;
  max: number;
}

/* ───────────── Действия игрока (вход движка) ───────────── */

export type BattleAction =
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
  | { a: 'choose'; promptId: string; picks: string[] }         // ответ на Prompt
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

/** Запись журнала партии. По сети уходит именно она. */
export interface LoggedAction {
  seq: number;
  by: PlayerId;
  action: BattleAction;
  /** Карты, которые это действие открывает сопернику: ID → docId (6.2). */
  reveals?: Record<InstanceId, string>;
}

/** Допустимое действие для интерфейса; недоступное — с причиной по-русски. */
export interface LegalAction {
  action: BattleAction;
  ok: boolean;
  reason?: string;               // «нужна ещё 1 энергия»
}
