/**
 * Управление настоящей партией поверх стола: действия активного покемона, карта из руки,
 * запросы движка (`Prompt`), подготовка, ящик инструментов ручного режима и подсказки
 * «сделайте руками». Что можно нажать и почему нельзя, берётся из `legalActions` движка:
 * интерфейс правил не знает. Партия локальная, поэтому имена карт берутся из состояния движка.
 */
import { useMemo, useState, type ReactNode } from 'react';
import type { BattleAction, BattleCard, InstanceId, LegalAction, ManualOp, PlayerId, Prompt, SpecialCondition, Zone } from '../contract';
import type { GameState } from '../engine';
import { ENERGY_COLOR } from '../scene/palette';
import type { Anchors } from '../scene/battle-scene';
import styles from './Hud.module.css';
import play from './Play.module.css';

export interface Notice {
  key: number;
  text: string;
  /** Чья карта: имя для заголовка. */
  title: string;
}

export interface PlayHudProps {
  state: GameState;
  /** Кто сейчас ходит из людей; null — ход бота, анимация или конец партии. */
  actor: PlayerId | null;
  /** Чья рука внизу экрана. */
  handPlayer: PlayerId;
  /** Допустимые действия того, кто ходит, с причинами недоступных. */
  legal: LegalAction[];
  /** Сцена ещё проигрывает события: нажатия подождут. */
  busy: boolean;
  /** Ход бота. */
  botThinking: boolean;
  names: Record<PlayerId, string>;
  notices: Notice[];
  error: string | null;
  onDismissNotice(key: number): void;
  onDismissError(): void;
  act(by: PlayerId, action: BattleAction): void;
}

const CONDITIONS: Array<[SpecialCondition, string]> = [
  ['asleep', 'сон'],
  ['burned', 'ожог'],
  ['confused', 'смятение'],
  ['paralyzed', 'паралич'],
  ['poisoned', 'яд'],
];

/* ───────────── Помощники ───────────── */

function cardOf(s: GameState, id: InstanceId): BattleCard | undefined {
  return s.cards[id]?.card;
}

function nameOf(s: GameState, id: InstanceId): string {
  return cardOf(s, id)?.name ?? id;
}

/** Где покемон: «активный» или «скамейка 3». */
function placeOf(s: GameState, id: InstanceId): string {
  for (const pl of ['p1', 'p2'] as const) {
    const p = s.players[pl];
    if (p.active?.top === id) return 'активный';
    const i = p.bench.findIndex((b) => b?.top === id);
    if (i >= 0) return `скамейка ${i + 1}`;
  }
  return '';
}

function ownerOf(s: GameState, id: InstanceId): PlayerId | undefined {
  return s.cards[id]?.owner;
}

/** Причина первой недоступной записи, если доступных нет. */
function reasonOf(entries: LegalAction[]): string | undefined {
  return entries.some((e) => e.ok) ? undefined : entries.find((e) => e.reason)?.reason;
}

function same(a: BattleAction, b: BattleAction): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function Thumb({ card, label }: { card: BattleCard | undefined; label?: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={play.thumb}>
      {card?.image && !failed ? (
        <img src={card.image.low} alt="" draggable={false} onError={() => setFailed(true)} />
      ) : (
        <span className={styles.plate}>{card?.name ?? '?'}</span>
      )}
      {label && <span className={play.thumbLabel}>{label}</span>}
    </span>
  );
}

/* ───────────── Корень ───────────── */

export function PlayControls(p: PlayHudProps & { anchors: Anchors | null; selected: InstanceId | null; onSelect(id: InstanceId | null): void; onZoom(docId: string): void }) {
  const { state, actor } = p;
  const [toolbox, setToolbox] = useState(false);
  const enabled = !!actor && !p.busy;
  const prompt = actor && state.prompt?.player === actor ? state.prompt : null;
  const act = (a: BattleAction) => actor && p.act(actor, a);

  return (
    <>
      {p.botThinking && <div className={play.status}>{p.names.p2} думает…</div>}
      {actor && state.phase === 'setup' && !prompt && !p.selected && (
        <SetupBar state={state} actor={actor} legal={p.legal} enabled={enabled} names={p.names} act={act} />
      )}
      {actor && state.phase === 'play' && !prompt && p.anchors && (
        <ActionPanel
          state={state}
          actor={actor}
          legal={p.legal}
          enabled={enabled}
          anchors={p.anchors}
          act={act}
          onToolbox={() => setToolbox(true)}
        />
      )}
      {prompt && <PromptPanel state={state} prompt={prompt} legal={p.legal} enabled={!p.busy} names={p.names} act={act} />}
      {actor && p.selected && !prompt && state.players[p.handPlayer].hand.includes(p.selected) && (
        <HandActions
          state={state}
          id={p.selected}
          legal={p.legal}
          enabled={enabled && p.handPlayer === actor}
          act={(a) => {
            p.onSelect(null);
            act(a);
          }}
          onZoom={() => {
            const d = cardOf(state, p.selected!)?.docId;
            if (d) p.onZoom(d);
          }}
          onClose={() => p.onSelect(null)}
        />
      )}
      {toolbox && actor && state.phase === 'play' && (
        <Toolbox state={state} actor={actor} enabled={enabled} act={act} onClose={() => setToolbox(false)} />
      )}
      {(p.notices.length > 0 || p.error) && (
        <div className={play.notices} aria-live="polite">
          {p.error && (
            <div className={play.notice} data-kind="error" role="alert">
              <div className={play.noticeText}>{p.error}</div>
              <button type="button" className={styles.secondary} onClick={p.onDismissError}>
                Понятно
              </button>
            </div>
          )}
          {p.notices.map((n) => (
            <div key={n.key} className={play.notice}>
              <div className={play.noticeTitle}>Сделайте руками: {n.title}</div>
              <div className={play.noticeText}>{n.text}</div>
              <div className={styles.menuRow}>
                {actor && state.phase === 'play' && (
                  <button type="button" className={styles.secondary} onClick={() => setToolbox(true)}>
                    Инструменты
                  </button>
                )}
                <button type="button" className={styles.secondary} onClick={() => p.onDismissNotice(n.key)}>
                  Готово
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/* ───────────── Подготовка ───────────── */

function SetupBar({
  state,
  actor,
  legal,
  enabled,
  names,
  act,
}: {
  state: GameState;
  actor: PlayerId;
  legal: LegalAction[];
  enabled: boolean;
  names: Record<PlayerId, string>;
  act(a: BattleAction): void;
}) {
  const p = state.players[actor];
  const ready = legal.filter((e) => e.action.a === 'ready');
  const text = p.active
    ? 'Выложите базовых на скамейку (карта в руке → «На скамейку») или нажмите «Готов».'
    : 'Выберите активного покемона: нажмите базового покемона в руке.';
  return (
    <div className={play.bar} role="group" aria-label="Подготовка">
      <div>
        <div className={play.barTitle}>Подготовка · {names[actor]}</div>
        <div className={play.barText}>{text}</div>
      </div>
      <button
        type="button"
        className={styles.primary}
        disabled={!enabled || !ready.some((e) => e.ok)}
        title={reasonOf(ready)}
        onClick={() => act({ a: 'ready' })}
      >
        Готов
      </button>
    </div>
  );
}

/* ───────────── Действия активного ───────────── */

function ActionPanel({
  state,
  actor,
  legal,
  enabled,
  anchors,
  act,
  onToolbox,
}: {
  state: GameState;
  actor: PlayerId;
  legal: LegalAction[];
  enabled: boolean;
  anchors: Anchors;
  act(a: BattleAction): void;
  onToolbox(): void;
}) {
  const [targetsFor, setTargetsFor] = useState<null | { kind: 'attack'; index: number } | { kind: 'retreat' }>(null);
  const active = state.players[actor].active;
  const card = active ? cardOf(state, active.top) : undefined;
  const a = anchors[`active:${actor}`];
  const mine = actor === 'p1';
  // Справа от активного того, кто ходит; на узком окне панель прижимается к правому краю
  const style = a
    ? { left: `min(${a.x + a.w / 2 + 14}px, calc(100% - 376px))`, top: Math.max(70, mine ? a.top - 40 : a.top), width: 360 }
    : { right: 18, top: 120, width: 360 };

  const of = (kind: BattleAction['a']) => legal.filter((e) => e.action.a === kind);
  const endTurn = of('endTurn');
  const retreats = of('retreat');
  const abilities = of('useAbility');

  if (state.afterAttack) {
    return (
      <div className={`${styles.attackMenu} ${play.panel}`} style={style} role="group" aria-label="После атаки">
        <p className={styles.menuText}>Атака была. Её эффект делается руками — «Инструменты», потом «Завершить ход».</p>
        <div className={styles.attackActions}>
          <button type="button" className={styles.secondary} disabled={!enabled} onClick={onToolbox}>
            Инструменты
          </button>
          <button type="button" className={styles.primary} disabled={!enabled || !endTurn.some((e) => e.ok)} onClick={() => act({ a: 'endTurn' })}>
            Завершить ход
          </button>
        </div>
      </div>
    );
  }

  const choose = (entries: LegalAction[], back: () => void) => (
    <div className={play.targets}>
      {entries
        .filter((e) => e.ok)
        .map((e) => {
          const id = e.action.a === 'attack' ? e.action.targets?.[0] : e.action.a === 'retreat' ? e.action.to : undefined;
          return (
            <button
              key={JSON.stringify(e.action)}
              type="button"
              className={play.targetButton}
              disabled={!enabled}
              onClick={() => {
                setTargetsFor(null);
                act(e.action);
              }}
            >
              <Thumb card={id ? cardOf(state, id) : undefined} />
              <span>{id ? `${nameOf(state, id)} · ${placeOf(state, id)}` : 'Без цели'}</span>
            </button>
          );
        })}
      <button type="button" className={styles.secondary} onClick={back}>
        Назад
      </button>
    </div>
  );

  if (targetsFor?.kind === 'attack') {
    const entries = of('attack').filter((e) => e.action.a === 'attack' && e.action.index === targetsFor.index);
    return (
      <div className={`${styles.attackMenu} ${play.panel}`} style={style} role="group" aria-label="Цель атаки">
        <div className={styles.menuLabel}>Кого ударить на скамейке соперника?</div>
        {choose(entries, () => setTargetsFor(null))}
      </div>
    );
  }
  if (targetsFor?.kind === 'retreat') {
    return (
      <div className={`${styles.attackMenu} ${play.panel}`} style={style} role="group" aria-label="Отступление">
        <div className={styles.menuLabel}>Кто выходит вместо активного?</div>
        {choose(retreats, () => setTargetsFor(null))}
      </div>
    );
  }

  return (
    <div className={`${styles.attackMenu} ${play.panel}`} style={style} role="group" aria-label="Действия активного покемона">
      {(card?.attacks ?? []).map((atk, index) => {
        const entries = of('attack').filter((e) => e.action.a === 'attack' && e.action.index === index);
        const ok = entries.some((e) => e.ok);
        const withTargets = entries.filter((e) => e.ok && e.action.a === 'attack' && e.action.targets?.length);
        const reason = reasonOf(entries);
        const label = atk.damage > 0 ? `${atk.damage}${atk.damageMod ?? ''}` : '';
        return (
          <button
            key={index}
            type="button"
            className={styles.attack}
            disabled={!enabled || !ok}
            onClick={() => {
              if (withTargets.length > 0) setTargetsFor({ kind: 'attack', index });
              else {
                const e = entries.find((x) => x.ok);
                if (e) act(e.action);
              }
            }}
            aria-label={`${atk.name}${label ? `, урон ${label}` : ''}${reason ? `: ${reason}` : ''}`}
            title={atk.text || undefined}
          >
            <span className={styles.cost} aria-hidden="true">
              {atk.cost.map((c, i) => (
                <span key={i} className={styles.energy} style={{ background: ENERGY_COLOR[c] }} />
              ))}
            </span>
            <span className={styles.attackName}>
              <span>{atk.name}</span>
              {reason && <span className={styles.attackReason}>{reason}</span>}
            </span>
            <span className={styles.attackDamage}>{label}</span>
          </button>
        );
      })}
      {abilityButtons(state, abilities, enabled, act)}
      <div className={play.actionsRow}>
        <button
          type="button"
          className={styles.secondary}
          disabled={!enabled || !retreats.some((e) => e.ok)}
          title={reasonOf(retreats)}
          onClick={() => setTargetsFor({ kind: 'retreat' })}
        >
          Отступить
        </button>
        <button type="button" className={styles.secondary} disabled={!enabled} onClick={onToolbox}>
          Инструменты
        </button>
        <button type="button" className={styles.primary} disabled={!enabled || !endTurn.some((e) => e.ok)} onClick={() => act({ a: 'endTurn' })}>
          Завершить ход
        </button>
      </div>
      {!retreats.some((e) => e.ok) && reasonOf(retreats) && <p className={play.hint}>Отступить нельзя: {reasonOf(retreats)}</p>}
    </div>
  );
}

function abilityButtons(state: GameState, entries: LegalAction[], enabled: boolean, act: (a: BattleAction) => void): ReactNode {
  const groups = new Map<string, LegalAction[]>();
  for (const e of entries) {
    if (e.action.a !== 'useAbility') continue;
    const k = `${e.action.source}:${e.action.index}`;
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  if (!groups.size) return null;
  return (
    <div className={play.abilities}>
      <div className={styles.menuLabel}>Способности</div>
      {[...groups.entries()].map(([k, list]) => {
        const first = list[0]!.action as Extract<BattleAction, { a: 'useAbility' }>;
        const ability = cardOf(state, first.source)?.abilities?.[first.index];
        const ok = list.some((e) => e.ok);
        const reason = reasonOf(list);
        return (
          <button
            key={k}
            type="button"
            className={play.abilityButton}
            disabled={!enabled || !ok}
            title={ability?.text}
            onClick={() => {
              const e = list.find((x) => x.ok);
              if (e) act(e.action);
            }}
          >
            <span className={play.abilityName}>{ability?.name ?? 'Способность'}</span>
            <span className={styles.attackReason}>
              {nameOf(state, first.source)} · {placeOf(state, first.source)}
              {reason ? ` — ${reason}` : ''}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ───────────── Карта из руки ───────────── */

const HAND_KINDS: Array<{ kind: BattleAction['a']; label: string }> = [
  { kind: 'placeActive', label: 'Активным' },
  { kind: 'placeBench', label: 'На скамейку' },
  { kind: 'playBasic', label: 'На скамейку' },
  { kind: 'evolve', label: 'Эволюция' },
  { kind: 'attachEnergy', label: 'Прикрепить' },
  { kind: 'playTrainer', label: 'Сыграть' },
];

function HandActions({
  state,
  id,
  legal,
  enabled,
  act,
  onZoom,
  onClose,
}: {
  state: GameState;
  id: InstanceId;
  legal: LegalAction[];
  enabled: boolean;
  act(a: BattleAction): void;
  onZoom(): void;
  onClose(): void;
}) {
  const card = cardOf(state, id);
  const mine = legal.filter((e) => 'card' in e.action && e.action.card === id);
  const groups = HAND_KINDS.map((k) => ({ ...k, entries: mine.filter((e) => e.action.a === k.kind) })).filter((g) => g.entries.length > 0);
  const okGroups = groups.filter((g) => g.entries.some((e) => e.ok));
  // Причина — от того действия, которое для этой карты главное
  const main =
    card?.category === 'Energy'
      ? 'attachEnergy'
      : card?.category === 'Trainer'
        ? 'playTrainer'
        : state.phase === 'setup'
          ? 'placeActive'
          : card?.stage && card.stage !== 'Basic'
            ? 'evolve'
            : 'playBasic';
  const why = okGroups.length === 0 ? (groups.find((g) => g.kind === main)?.entries.find((e) => e.reason)?.reason ?? groups[0]?.entries[0]?.reason) : undefined;
  const target = (a: BattleAction): InstanceId | undefined =>
    a.a === 'evolve' || a.a === 'attachEnergy' ? a.target : a.a === 'playTrainer' ? a.targets?.[0] : undefined;

  return (
    <div className={`${play.handActions} ${play.panel}`} role="dialog" aria-label={card?.name ?? 'Карта'}>
      <div className={play.handHead}>
        <Thumb card={card} />
        <div>
          <div className={play.barTitle}>{card?.name}</div>
          <div className={play.barText}>{card?.text ?? card?.attacks?.map((a) => a.name).join(' · ') ?? ''}</div>
        </div>
      </div>
      {okGroups.map((g) => {
        const ok = g.entries.filter((e) => e.ok);
        const targets = ok.filter((e) => target(e.action));
        return (
          <div key={g.kind} className={play.handGroup}>
            {targets.length === 0 ? (
              <button type="button" className={styles.primary} disabled={!enabled} onClick={() => act(ok[0]!.action)}>
                {g.label}
              </button>
            ) : (
              <>
                <div className={styles.menuLabel}>{g.label}: на кого</div>
                <div className={play.targets}>
                  {targets.map((e) => {
                    const t = target(e.action)!;
                    return (
                      <button key={JSON.stringify(e.action)} type="button" className={play.targetButton} disabled={!enabled} onClick={() => act(e.action)}>
                        <Thumb card={cardOf(state, t)} />
                        <span>
                          {nameOf(state, t)} · {placeOf(state, t)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        );
      })}
      {why && <p className={play.hint}>Сейчас нельзя: {why}</p>}
      <div className={styles.menuRow}>
        <button type="button" className={styles.secondary} onClick={onZoom}>
          Крупно
        </button>
        <button type="button" className={styles.secondary} onClick={onClose}>
          Закрыть
        </button>
      </div>
    </div>
  );
}

/* ───────────── Запрос движка ───────────── */

function optionLabel(prompt: Prompt, o: string): string | null {
  if (prompt.kind === 'chooseFirst') return o === 'first' ? 'Хожу первым' : 'Пусть первым ходит соперник';
  if (prompt.kind === 'mulliganDraw') return o === '0' ? 'Не брать' : `Взять ${o}`;
  return null;
}

function PromptPanel({
  state,
  prompt,
  legal,
  enabled,
  names,
  act,
}: {
  state: GameState;
  prompt: Prompt;
  legal: LegalAction[];
  enabled: boolean;
  names: Record<PlayerId, string>;
  act(a: BattleAction): void;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const multi = prompt.max > 1;
  const allowed = useMemo(() => legal.filter((e) => e.ok && e.action.a === 'choose'), [legal]);
  const canSkip = prompt.min === 0;
  const textual = prompt.kind === 'chooseFirst' || prompt.kind === 'mulliganDraw';
  const send = (picks: string[]) => act({ a: 'choose', promptId: prompt.id, picks });
  const isAllowed = (picks: string[]) => multi || allowed.some((e) => same(e.action, { a: 'choose', promptId: prompt.id, picks }));

  return (
    <div className={`${play.prompt} ${play.panel}`} role="dialog" aria-label="Выбор">
      <div className={play.barTitle}>{names[prompt.player]}: выбор</div>
      <p className={play.barText}>{prompt.text}</p>
      <div className={textual ? play.promptText : play.promptCards}>
        {prompt.options.map((o) => {
          const label = optionLabel(prompt, o);
          const card = label ? undefined : cardOf(state, o);
          const where = !label && ownerOf(state, o) ? placeOf(state, o) : '';
          const on = picked.includes(o);
          return (
            <button
              key={o}
              type="button"
              className={label ? styles.secondary : play.optionCard}
              aria-pressed={multi ? on : undefined}
              disabled={!enabled || (!multi && !isAllowed([o]))}
              onClick={() => {
                if (!multi) send([o]);
                else setPicked((p) => (on ? p.filter((x) => x !== o) : p.length < prompt.max ? [...p, o] : p));
              }}
            >
              {label ?? (
                <>
                  <Thumb card={card} />
                  <span className={play.optionName}>{card?.name ?? o}</span>
                  {where && <span className={styles.attackReason}>{where}</span>}
                </>
              )}
            </button>
          );
        })}
      </div>
      <div className={styles.menuRow}>
        {canSkip && !multi && (
          <button type="button" className={styles.secondary} disabled={!enabled} onClick={() => send([])}>
            Ничего не брать
          </button>
        )}
        {multi && (
          <button
            type="button"
            className={styles.primary}
            disabled={!enabled || picked.length < prompt.min || picked.length > prompt.max}
            onClick={() => send(picked)}
          >
            Выбрать ({picked.length})
          </button>
        )}
      </div>
    </div>
  );
}

/* ───────────── Ящик инструментов ───────────── */

type Source = { id: InstanceId; label: string };

function Toolbox({
  state,
  actor,
  enabled,
  act,
  onClose,
}: {
  state: GameState;
  actor: PlayerId;
  enabled: boolean;
  act(a: BattleAction): void;
  onClose(): void;
}) {
  const [card, setCard] = useState<InstanceId | null>(null);
  const [from, setFrom] = useState<'hand' | 'discard' | 'deck' | 'play'>('hand');
  const manual = (op: ManualOp) => act({ a: 'manual', op });
  const p = state.players[actor];
  const inPlay = (['p1', 'p2'] as const).flatMap((pl) => {
    const q = state.players[pl];
    return [q.active, ...q.bench].filter((x): x is NonNullable<typeof x> => !!x).map((sl) => ({ pl, sl }));
  });

  const sources: Record<typeof from, Source[]> = {
    hand: p.hand.map((id) => ({ id, label: nameOf(state, id) })),
    discard: [...p.discard].reverse().map((id) => ({ id, label: nameOf(state, id) })),
    deck: p.deck.map((id) => ({ id, label: nameOf(state, id) })).sort((a, b) => a.label.localeCompare(b.label)),
    play: [
      ...inPlay.flatMap(({ sl }) => [sl.top, ...sl.energy, ...sl.tools].map((id) => ({ id, label: `${nameOf(state, id)} — ${nameOf(state, sl.top)}` }))),
      ...(state.stadium ? [{ id: state.stadium.id, label: `${nameOf(state, state.stadium.id)} — стадион` }] : []),
    ],
  };
  const owner = card ? ownerOf(state, card) : undefined;
  const ownerSide = owner ? state.players[owner] : null;
  const freeBench = ownerSide ? ownerSide.bench.findIndex((b) => b === null) : -1;
  const targets: Array<{ label: string; zone: Zone }> = card && owner
    ? [
        { label: 'В руку', zone: { kind: 'hand', player: owner } },
        { label: 'В сброс', zone: { kind: 'discard', player: owner } },
        { label: 'Наверх колоды', zone: { kind: 'deck', player: owner } },
        { label: 'В потерянную зону', zone: { kind: 'lostZone', player: owner } },
        ...(ownerSide && !ownerSide.active ? [{ label: 'Активным', zone: { kind: 'active', player: owner } as Zone }] : []),
        ...(freeBench >= 0 ? [{ label: `На скамейку ${freeBench + 1}`, zone: { kind: 'bench', player: owner, slot: freeBench } as Zone }] : []),
        ...(cardOf(state, card)?.trainerType === 'Stadium' ? [{ label: 'Стадионом', zone: { kind: 'stadium' } as Zone }] : []),
        ...inPlay
          .filter(({ sl }) => sl.top !== card)
          .flatMap(({ sl }) => [
            { label: `Энергией к ${nameOf(state, sl.top)}`, zone: { kind: 'attached', to: sl.top, as: 'energy' } as Zone },
            ...(cardOf(state, card)?.category === 'Trainer' ? [{ label: `Инструментом к ${nameOf(state, sl.top)}`, zone: { kind: 'attached', to: sl.top, as: 'tool' } as Zone }] : []),
          ]),
      ]
    : [];

  return (
    <div className={`${play.toolbox} ${play.panel}`} role="dialog" aria-label="Ящик инструментов">
      <div className={play.toolboxHead}>
        <div className={play.barTitle}>Ящик инструментов</div>
        <button type="button" className={styles.secondary} onClick={onClose}>
          Закрыть
        </button>
      </div>
      <p className={play.barText}>Для эффектов, которые движок не разобрал. Каждое действие попадает в журнал.</p>
      <div className={play.toolRow}>
        <button type="button" className={styles.secondary} disabled={!enabled} onClick={() => manual({ op: 'draw', count: 1 })}>
          Взять карту
        </button>
        <button type="button" className={styles.secondary} disabled={!enabled} onClick={() => manual({ op: 'flip' })}>
          Монетка
        </button>
        <button type="button" className={styles.secondary} disabled={!enabled} onClick={() => manual({ op: 'shuffle' })}>
          Перетасовать колоду
        </button>
      </div>

      <div className={styles.menuLabel}>Урон и состояния</div>
      <div className={play.toolList}>
        {inPlay.map(({ pl, sl }) => (
          <div key={sl.top} className={play.toolPokemon}>
            <span className={play.toolName}>
              {nameOf(state, sl.top)} <span className={styles.attackReason}>{pl === actor ? 'свой' : 'соперника'} · {placeOf(state, sl.top)} · урон {sl.damage}</span>
            </span>
            <span className={play.toolRow}>
              {[10, 30, -10].map((n) => (
                <button key={n} type="button" className={styles.secondary} disabled={!enabled} onClick={() => manual({ op: 'addDamage', target: sl.top, amount: n })}>
                  {n > 0 ? `+${n}` : `−${-n}`}
                </button>
              ))}
              {state.players[pl].active?.top === sl.top &&
                CONDITIONS.map(([c, label]) => {
                  const has = sl.conditions.includes(c);
                  return (
                    <button
                      key={c}
                      type="button"
                      className={styles.secondary}
                      aria-pressed={has}
                      disabled={!enabled}
                      onClick={() => manual({ op: 'condition', target: sl.top, ...(has ? { remove: c } : { add: c }) })}
                    >
                      {has ? `снять ${label}` : label}
                    </button>
                  );
                })}
            </span>
          </div>
        ))}
      </div>

      <div className={styles.menuLabel}>Переместить карту</div>
      <div className={styles.segmented} role="radiogroup" aria-label="Откуда">
        {(
          [
            ['hand', 'Рука'],
            ['discard', 'Сброс'],
            ['deck', 'Колода'],
            ['play', 'На столе'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={from === k}
            onClick={() => {
              setFrom(k);
              setCard(null);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className={play.toolCards}>
        {sources[from].length === 0 && <span className={styles.attackReason}>Пусто</span>}
        {sources[from].map((s) => (
          <button key={s.id} type="button" className={play.optionCard} aria-pressed={card === s.id} onClick={() => setCard(s.id)}>
            <Thumb card={cardOf(state, s.id)} />
            <span className={play.optionName}>{s.label}</span>
          </button>
        ))}
      </div>
      {card && (
        <div className={play.toolRow}>
          {targets.map((t) => (
            <button
              key={t.label}
              type="button"
              className={styles.secondary}
              disabled={!enabled}
              onClick={() => {
                manual({ op: 'move', card, to: t.zone });
                setCard(null);
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
