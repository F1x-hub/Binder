/**
 * Разборщик шаблонов: частые формулировки атак превращаются в эффект без
 * сценария. Текст режется на предложения; каждое должно узнаться, иначе
 * атака целиком уходит в ручной режим (полуавтомат опаснее ручного).
 * Пояснения в скобках («Don't apply Weakness and Resistance for Benched
 * Pokémon») пропускаются: движок и так их соблюдает.
 */
import type { EnergyType, SpecialCondition } from '../../contract';
import {
  addCondition,
  cardOf,
  coin,
  heal,
  inPlay,
  placeDamage,
  toDiscard,
  type SlotRef,
} from '../core';
import { unitMatches, unitsOf } from '../rules';
import { normalizeEffectText } from './normalize';
import type { AttackContext, AttackEffect } from './types';

type Part = Omit<AttackEffect, 'source'>;

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};

function num(word: string): number {
  return NUMBER_WORDS[word] ?? Number(word);
}

const CONDITIONS: Record<string, SpecialCondition> = {
  asleep: 'asleep',
  burned: 'burned',
  confused: 'confused',
  paralyzed: 'paralyzed',
  poisoned: 'poisoned',
};

const TYPE_WORDS: Record<string, EnergyType> = {
  grass: 'Grass', fire: 'Fire', water: 'Water', lightning: 'Lightning', psychic: 'Psychic',
  fighting: 'Fighting', darkness: 'Darkness', metal: 'Metal', dragon: 'Dragon', fairy: 'Fairy',
  colorless: 'Colorless',
  g: 'Grass', r: 'Fire', w: 'Water', l: 'Lightning', p: 'Psychic', f: 'Fighting', d: 'Darkness',
  m: 'Metal', n: 'Dragon', y: 'Fairy', c: 'Colorless',
};

/** «Fire», «[R]», «{R}» → тип. */
function typeOf(word: string | undefined): EnergyType | undefined {
  if (!word) return undefined;
  return TYPE_WORDS[word.replace(/[[\]{}]/g, '')];
}

const TYPE_RE = '(grass|fire|water|lightning|psychic|fighting|darkness|metal|dragon|fairy|colorless|[[{][grwlpfdmnyc][\\]}])';
const COUNT_RE = '(a|an|one|two|three|four|five|six|seven|eight|nine|ten|\\d+)';
const COND_RE = '(asleep|burned|confused|paralyzed|poisoned)';

function energyUnits(ctx: AttackContext, ref: SlotRef, type?: EnergyType): number {
  let n = 0;
  for (const id of ref.slot.energy) {
    const units = unitsOf(cardOf(ctx.g.s, id));
    n += type ? units.filter((u) => unitMatches(u, type)).length : units.length;
  }
  return n;
}

/** Что считать в «for each …». */
function counter(phrase: string): ((ctx: AttackContext) => number) | null {
  let m: RegExpExecArray | null;
  if (phrase === 'energy attached to this pokemon') return (c) => energyUnits(c, c.attacker);
  if ((m = new RegExp(`^${TYPE_RE} energy attached to this pokemon$`).exec(phrase))) {
    const t = typeOf(m[1]!);
    return (c) => energyUnits(c, c.attacker, t);
  }
  if (phrase === "energy attached to your opponent's active pokemon") {
    return (c) => (c.defender ? energyUnits(c, c.defender) : 0);
  }
  if (phrase === 'damage counter on this pokemon') return (c) => c.attacker.slot.damage / 10;
  if (phrase === "damage counter on your opponent's active pokemon") {
    return (c) => (c.defender ? c.defender.slot.damage / 10 : 0);
  }
  if (phrase === 'of your benched pokemon') return (c) => inPlay(c.g.s, c.player).filter((r) => r.where !== 'active').length;
  if (phrase === "of your opponent's benched pokemon") {
    return (c) => inPlay(c.g.s, c.opponent).filter((r) => r.where !== 'active').length;
  }
  if (phrase === 'of your pokemon in play') return (c) => inPlay(c.g.s, c.player).length;
  return null;
}

function condOf(word: string): SpecialCondition {
  const c = CONDITIONS[word];
  if (!c) throw new Error(`Неизвестное состояние: ${word}`);
  return c;
}

function conditionsOf(a: string, b?: string): SpecialCondition[] {
  return [condOf(a), ...(b ? [condOf(b)] : [])];
}

function opponentBenchTarget(ctx: AttackContext): SlotRef | null {
  const bench = inPlay(ctx.g.s, ctx.opponent).filter((r) => r.where !== 'active');
  return bench.find((r) => ctx.targets.includes(r.slot.top)) ?? null;
}

/** Энергия для сброса: выбранная в `targets`, иначе последняя прикреплённая подходящая. */
function discardEnergy(ctx: AttackContext, count: number | 'all', type?: EnergyType): void {
  const sl = ctx.attacker.slot;
  const fits = (id: string) => !type || unitsOf(cardOf(ctx.g.s, id)).some((u) => unitMatches(u, type));
  if (count === 'all') {
    for (const id of sl.energy.filter(fits)) toDiscard(ctx.g, id);
    return;
  }
  const chosen = ctx.targets.filter((id) => sl.energy.includes(id) && fits(id));
  const rest = sl.energy.filter((id) => fits(id) && !chosen.includes(id)).reverse();
  for (const id of [...chosen, ...rest].slice(0, count)) toDiscard(ctx.g, id);
}

interface Pattern {
  /** Сколько предложений берёт шаблон. */
  sentences: number;
  re: RegExp;
  build(m: RegExpExecArray): Part | null;
}

const PATTERNS: Pattern[] = [
  {
    sentences: 2,
    re: /^flip a coin\. if tails, this attack does nothing\.$/,
    build: () => ({
      beforeDamage(ctx) {
        if (!coin(ctx.g, ctx.player, 'effect')) ctx.cancelled = true;
      },
    }),
  },
  {
    sentences: 2,
    re: /^flip a coin\. if heads, this attack does (\d+) more damage\.$/,
    build: (m) => ({
      beforeDamage(ctx) {
        if (coin(ctx.g, ctx.player, 'effect')) ctx.damage += Number(m[1]!);
      },
    }),
  },
  {
    sentences: 2,
    re: new RegExp(`^flip ${COUNT_RE} coins\\. this attack does (\\d+) damage for each heads\\.$`),
    build: (m) => ({
      beforeDamage(ctx) {
        let heads = 0;
        for (let i = 0; i < num(m[1]!); i++) if (coin(ctx.g, ctx.player, 'effect')) heads++;
        ctx.damage = Number(m[2]!) * heads;
      },
    }),
  },
  {
    sentences: 2,
    re: new RegExp(`^flip ${COUNT_RE} coins\\. this attack does (\\d+) more damage for each heads\\.$`),
    build: (m) => ({
      beforeDamage(ctx) {
        let heads = 0;
        for (let i = 0; i < num(m[1]!); i++) if (coin(ctx.g, ctx.player, 'effect')) heads++;
        ctx.damage += Number(m[2]!) * heads;
      },
    }),
  },
  {
    sentences: 2,
    re: /^flip a coin until you get tails\. this attack does (\d+) (more )?damage for each heads\.$/,
    build: (m) => ({
      beforeDamage(ctx) {
        let heads = 0;
        // Монетка честная, но цикл ограничен, чтобы испорченный ГПСЧ не повесил партию.
        while (heads < 100 && coin(ctx.g, ctx.player, 'effect')) heads++;
        ctx.damage = (m[2] !== undefined ? ctx.damage : 0) + Number(m[1]!) * heads;
      },
    }),
  },
  {
    sentences: 2,
    re: new RegExp(`^flip a coin\\. if heads, your opponent's active pokemon is now ${COND_RE}( and ${COND_RE})?\\.$`),
    build: (m) => ({
      afterDamage(ctx) {
        if (!coin(ctx.g, ctx.player, 'effect') || !ctx.defender) return;
        for (const c of conditionsOf(m[1]!, m[3])) addCondition(ctx.g, ctx.defender, c);
      },
    }),
  },
  {
    sentences: 1,
    re: new RegExp(`^your opponent's active pokemon is now ${COND_RE}( and ${COND_RE})?\\.$`),
    build: (m) => ({
      afterDamage(ctx) {
        if (!ctx.defender) return;
        for (const c of conditionsOf(m[1]!, m[3])) addCondition(ctx.g, ctx.defender, c);
      },
    }),
  },
  {
    sentences: 1,
    re: new RegExp(`^this pokemon is now ${COND_RE}\\.$`),
    build: (m) => ({
      afterDamage(ctx) {
        addCondition(ctx.g, ctx.attacker, condOf(m[1]!));
      },
    }),
  },
  {
    sentences: 1,
    re: /^this attack does (\d+) more damage for each (.+)\.$/,
    build: (m) => {
      const count = counter(m[2]!);
      if (!count) return null;
      return {
        beforeDamage(ctx) {
          ctx.damage += Number(m[1]!) * count(ctx);
        },
      };
    },
  },
  {
    sentences: 1,
    re: /^this attack does (\d+) damage for each (.+)\.$/,
    build: (m) => {
      const count = counter(m[2]!);
      if (!count) return null;
      return {
        beforeDamage(ctx) {
          ctx.damage = Number(m[1]!) * count(ctx);
        },
      };
    },
  },
  {
    sentences: 1,
    re: new RegExp(`^discard (all|${COUNT_RE}) (?:${TYPE_RE} )?energy from this pokemon\\.$`),
    build: (m) => {
      const type = typeOf(m[3]);
      const count: number | 'all' = m[1]! === 'all' ? 'all' : num(m[1]!);
      return {
        afterDamage(ctx) {
          discardEnergy(ctx, count, type);
        },
      };
    },
  },
  {
    sentences: 1,
    re: /^this attack (?:also )?does (\d+) damage to 1 of your opponent's benched pokemon\.$/,
    build: (m) => ({
      needs: 'opponentBench',
      validate(ctx) {
        const hasBench = inPlay(ctx.g.s, ctx.opponent).some((r) => r.where !== 'active');
        if (hasBench && !opponentBenchTarget(ctx)) return 'Выберите покемона на скамейке соперника.';
        return null;
      },
      afterDamage(ctx) {
        const target = opponentBenchTarget(ctx);
        if (target) placeDamage(ctx.g, target, Number(m[1]!));
      },
    }),
  },
  {
    sentences: 1,
    re: /^this attack (?:also )?does (\d+) damage to each of your opponent's benched pokemon\.$/,
    build: (m) => ({
      afterDamage(ctx) {
        for (const r of inPlay(ctx.g.s, ctx.opponent)) {
          if (r.where !== 'active') placeDamage(ctx.g, r, Number(m[1]!));
        }
      },
    }),
  },
  {
    sentences: 1,
    re: /^this pokemon (?:also )?does (\d+) damage to itself\.$/,
    build: (m) => ({
      afterDamage(ctx) {
        placeDamage(ctx.g, ctx.attacker, Number(m[1]!));
      },
    }),
  },
  {
    sentences: 2,
    re: /^flip a coin\. if tails, this pokemon (?:also )?does (\d+) damage to itself\.$/,
    build: (m) => ({
      afterDamage(ctx) {
        if (!coin(ctx.g, ctx.player, 'effect')) placeDamage(ctx.g, ctx.attacker, Number(m[1]!));
      },
    }),
  },
  {
    sentences: 1,
    re: /^heal (\d+) damage from this pokemon\.$/,
    build: (m) => ({
      afterDamage(ctx) {
        heal(ctx.g, ctx.attacker, Number(m[1]!));
      },
    }),
  },
];

function sentencesOf(normalized: string): string[] {
  const noReminders = normalized.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  return noReminders.match(/[^.]+\./g)?.map((s) => s.trim()) ?? (noReminders ? [noReminders] : []);
}

/** Эффект атаки из текста или null, если хоть одно предложение не узналось. */
export function parseAttackText(text: string): AttackEffect | null {
  const sentences = sentencesOf(normalizeEffectText(text));
  if (sentences.length === 0) return null;
  const parts: Part[] = [];
  for (let i = 0; i < sentences.length; ) {
    let matched = false;
    for (const p of PATTERNS) {
      if (i + p.sentences > sentences.length) continue;
      const chunk = sentences.slice(i, i + p.sentences).join(' ');
      const m = p.re.exec(chunk) as RegExpExecArray | null;
      if (!m) continue;
      const part = p.build(m);
      if (!part) continue;
      parts.push(part);
      i += p.sentences;
      matched = true;
      break;
    }
    if (!matched) return null;
  }
  return {
    source: 'template',
    needs: parts.find((p) => p.needs)?.needs,
    validate(ctx) {
      for (const p of parts) {
        const why = p.validate?.(ctx);
        if (why) return why;
      }
      return null;
    },
    beforeDamage(ctx) {
      for (const p of parts) p.beforeDamage?.(ctx);
    },
    afterDamage(ctx) {
      for (const p of parts) p.afterDamage?.(ctx);
    },
  };
}
