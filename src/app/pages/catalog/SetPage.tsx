import { useCallback, useMemo, useState } from 'react';
import { Link, useParams } from 'wouter';
import { usePageTitle } from '@/app/usePageTitle';
import type { Atlas, AtlasSet } from '@/lib/atlas/format';
import { openAtlas } from '@/lib/atlas/load';
import { atlasSetRef } from '@/lib/atlas/query';
import { readSiteSet, siteMinutes, useSiteSet, type SiteReading } from '@/lib/atlas/site';
import { useAtlas, useLookup } from '@/lib/atlas/useAtlas';
import { useAuth } from '@/lib/auth-state';
import { useOwned } from '@/lib/collection-state';
import { CARD_FORMS, countLabel } from '@/lib/format';
import type { CardLanguage } from '@/lib/languages';
import { LANGUAGE_FILTER_LABELS, SORT_LABELS, matchesQuery, setCountText, sortCards } from '@/lib/library-filters';
import { normalizeNumber } from '@/lib/matching';
import { fromAddress, sameNumbering, setCount } from '@/lib/set-cards';
import { setNames } from '@/lib/set-names';
import { Button } from '@/ui/Button';
import { Chunks } from '@/ui/Chunks';
import { Crumbs } from '@/ui/Crumbs';
import { cx } from '@/ui/cx';
import { EmptyState } from '@/ui/EmptyState';
import { SearchIcon } from '@/ui/Icons';
import { Select } from '@/ui/Select';
import { Skeleton, SkeletonArea } from '@/ui/Skeleton';
import { AddedLanguage } from './AddedLanguage';
import { ListTile, TILE_CAPTION, type ListRow } from './ListTile';
import styles from './SetPage.module.css';
import { setCodeOf } from './SetRow';
import { useListLanguage } from './useListLanguage';
import { useListRows } from './useListRows';

type Show = 'all' | 'owned' | 'missing';
type Sort = 'number' | 'price-desc';
type Picked = { query: string; show: Show; sort: Sort };

const SHOW: Array<{ value: Show; label: string }> = [
  { value: 'all', label: 'Все' },
  { value: 'owned', label: 'Есть' },
  { value: 'missing', label: 'Нет' },
];
const SORTS = (['number', 'price-desc'] as const).map((value) => ({ value, label: SORT_LABELS[value] }));

/** Что выбрано на странице сета, пока открыта вкладка: возврат со страницы карты этого не сбрасывает. */
const remembered = new Map<string, Picked>();

/**
 * Все карты сета: какие есть в альбоме, каких нет. «+» на карте добавляет её в альбом без скана.
 * Карты — из списка внутри расширения (src/lib/atlas), поэтому страница открывается сразу и без сети; цены приходят следом.
 */
export function SetPage() {
  const place = fromAddress(useParams());
  const atlas = useAtlas(place?.lang ?? null);
  const set = place && atlas ? atlas.set(place.id) : null;
  const looking = useLookup(place?.lang ?? null, Boolean(place && atlas && !set));
  if (place && (atlas === undefined || looking)) return <SetSkeleton />;
  if (place && atlas === null) {
    return (
      <EmptyState variant="page" tone="error" title="Список карт не открылся" action={<Button onClick={() => void openAtlas(place.lang)}>Обновить</Button>}>
        Он лежит внутри расширения. Если «Обновить» не помогает, перезагрузи вкладку.
      </EmptyState>
    );
  }
  if (!atlas || !set) {
    return (
      <EmptyState variant="page" title="Такого сета в каталоге нет" action={<Link href="/catalog" className={styles.textLink}>Открыть каталог</Link>}>
        Возможно, ссылка неполная.
      </EmptyState>
    );
  }
  // Один и тот же ID бывает у сетов разных языков: SV2a — японский и корейский
  return <SetView key={`${atlas.lang}:${set.id}`} atlas={atlas} set={set} />;
}

function SetView({ atlas, set }: { atlas: Atlas; set: AtlasSet }) {
  const key = `${atlas.lang}:${set.id}`;
  const names = setNames(atlasSetRef(atlas.lang, set));
  usePageTitle(names.primary);
  const auth = useAuth();
  const album = useOwned();
  const { ready, error, retry } = album;
  const uid = ready && auth.status === 'signed-in' ? auth.user.uid : null;
  const [language, pickLanguage] = useListLanguage(atlas, set, album.cards);
  const others = useMemo(() => sameNumbering(atlas, set), [atlas, set]);
  const sets = useMemo(() => [set, ...others], [set, others]);
  const { lists, known } = useListRows(atlas, sets, album, language);
  const rows = lists[0]!;
  const more = useMemo(() => byNumber(lists.slice(1).flat()), [lists]);
  const [picked, setPicked] = useState<Picked>(() => remembered.get(key) ?? { query: '', show: 'all', sort: 'number' });
  const change = (patch: Partial<Picked>) => {
    const next = { ...picked, ...patch };
    remembered.set(key, next);
    setPicked(next);
  };
  const [message, setMessage] = useState('');
  const announce = useCallback((text: string) => setMessage(text), []);
  const site = useSiteSet(atlas, set);
  const coming = site && site.state !== 'failed' && picked.show !== 'owned' && picked.query.trim() === '' ? (site.total ?? rows.length + 18) - rows.length : 0;

  const all = [...rows, ...more];
  /**
   * Какие карты под «Есть» и «Нет», решается, когда фильтр включили: карта, которую только что отметили, остаётся на
   * месте, а не выскакивает из-под руки.
   */
  const members = useMemo(
    () => (picked.show === 'all' ? null : new Set(all.filter((row) => row.copies > 0 === (picked.show === 'owned')).map((row) => row.index))),
    // Список пополнился — места карт в нём сдвинулись
    [picked.show, known, atlas],
  );
  const shown = (list: readonly ListRow[]) => {
    const fits = list.filter((row) => (!members || members.has(row.index)) && matchesQuery(row.card, picked.query));
    return picked.sort === 'number' ? fits : dearestFirst(fits);
  };
  const [first, second] = [shown(rows), shown(more)];
  const have = all.filter((row) => row.copies > 0).length;
  const grid = { atlas, uid, language, onChange: announce };

  return (
    <>
      <div className={styles.top}>
        <Crumbs items={[{ label: 'Каталог', href: '/catalog' }, { label: names.primary }]} />
        <div className={styles.heroRow}>
          <div className={styles.hero}>
            <h1 className={styles.title} lang={names.lang}>
              {names.primary}
            </h1>
            <p className={styles.meta}>
              {names.secondary && names.secondary !== setCodeOf(atlas, set) && <span lang={names.secondaryLang}>{names.secondary} · </span>}
              {[setCodeOf(atlas, set), set.date?.slice(0, 4), LANGUAGE_FILTER_LABELS[atlas.lang].toLowerCase(), !set.partial && countLabel(rows.length, CARD_FORMS)]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          {ready && !set.partial && <Collected atlas={atlas} set={set} rows={rows} />}
        </div>
      </div>

      {error && (
        <EmptyState tone="error" title="Альбом не загрузился" action={<Button onClick={retry}>Обновить</Button>}>
          {error} Без него не видно, какие карты у тебя уже есть.
        </EmptyState>
      )}

      <div className={styles.bar}>
        <label className={styles.search}>
          <SearchIcon size={16} stroke={2} />
          <input
            type="search"
            aria-label="Поиск по картам сета"
            placeholder="Имя или номер"
            value={picked.query}
            maxLength={80}
            onChange={(event) => change({ query: event.target.value })}
          />
        </label>
        <div className={styles.show} role="group" aria-label="Какие карты показать">
          {SHOW.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              className={cx(styles.showButton, picked.show === value && styles.showOn)}
              aria-pressed={picked.show === value}
              onClick={() => change({ show: value })}
            >
              {label} <span className={styles.showCount}>{value === 'all' ? all.length : value === 'owned' ? have : all.length - have}</span>
            </button>
          ))}
        </div>
        <div className={styles.selects}>
          {atlas.lang === 'en' && <AddedLanguage value={language} onChange={pickLanguage} />}
          <Select aria-label="Сортировка" value={picked.sort} options={SORTS} variant="inline" onChange={(sort) => change({ sort })} />
        </div>
      </div>

      <section className={styles.panel} aria-label={names.primary}>
        {site && <SiteNote {...site} done={rows.length} onRetry={() => void readSiteSet(atlas, set)} />}
        {first.length > 0 ? (
          <Tiles rows={first} {...grid} />
        ) : (
          rows.length > 0 && <Nothing {...picked} onAll={() => change({ query: '', show: 'all' })} />
        )}
        {coming > 0 && <TilesSkeleton count={Math.min(18, coming)} />}
      </section>

      {second.length > 0 && (
        <section className={styles.panel} aria-labelledby="same-numbering">
          <div className={styles.head}>
            <h2 id="same-numbering" className={styles.subtitle}>
              Остальные карты с номерами {set.total}
            </h2>
            <span className={styles.muted}>
              {more.filter((row) => row.copies > 0).length} из {more.length}, из других наборов
            </span>
          </div>
          <Tiles rows={second} {...grid} />
        </section>
      )}
      <p className={styles.srOnly} role="status">
        {message}
      </p>
    </>
  );
}

/** Состава этого сета нет в списках расширения: карты читаются с официального сайта, один раз. */
function SiteNote({ total, state, done, onRetry }: SiteReading & { done: number; onRetry: () => void }) {
  if (state === 'failed') {
    return (
      <div className={styles.nothing} role="alert">
        <p className={styles.nothingText}>
          Официальный сайт Pokémon не ответил{total ? `: прочитано ${done} из ${total}` : ''}. Проверь интернет и попробуй ещё раз.
        </p>
        <button type="button" className={styles.nothingAll} onClick={onRetry}>
          Попробовать снова
        </button>
      </div>
    );
  }
  let text = 'Карты этого сета загружаются с официального сайта.';
  if (total === 0) text = 'На официальном сайте карт этого сета пока нет.';
  else if (total && state === 'paused') text = `Загружено ${done} из ${total}. Сайт попросил паузу: продолжим через минуту.`;
  else if (total) {
    const minutes = siteMinutes(total - done);
    text = `Карты этого сета загружаются с официального сайта: ${done} из ${total}, ещё около ${minutes} ${minutes === 1 ? 'минуты' : 'минут'}. В следующий раз они откроются сразу.`;
  }
  return (
    <p className={styles.site} role="status">
      {text}
    </p>
  );
}

/** «12 из 142 карт» и полоса; у сета без числа карт — сколько из тех, что есть в списке. */
function Collected({ atlas, set, rows }: { atlas: Atlas; set: AtlasSet; rows: readonly ListRow[] }) {
  const count = setCount(
    atlas,
    set,
    rows.filter((row) => row.copies > 0).map((row) => row.index),
  );
  return (
    <div className={styles.collected}>
      <span>{setCountText(count)}</span>
      <span className={styles.track} aria-hidden="true">
        <span className={styles.fill} style={{ width: `${Math.min(100, (count.owned / count.total) * 100)}%` }} />
      </span>
    </div>
  );
}

type Grid = { atlas: Atlas; uid: string | null; language: CardLanguage; onChange: (message: string) => void };

function Tiles({ rows, ...grid }: { rows: readonly ListRow[] } & Grid) {
  return (
    <ul className={styles.grid}>
      <Chunks items={rows} blank={{ as: 'li', caption: TILE_CAPTION }}>
        {(row) => (
          <li key={row.index} className={styles.item}>
            <ListTile {...row} {...grid} />
          </li>
        )}
      </Chunks>
    </ul>
  );
}

function Nothing({ query, show, onAll }: Picked & { onAll: () => void }) {
  const text =
    query.trim() !== ''
      ? 'В этом сете такой карты нет.'
      : show === 'owned'
        ? 'Карт этого сета в альбоме пока нет. Отметь их кнопкой «+».'
        : 'Сет собран: все карты есть в альбоме.';
  return (
    <div className={styles.nothing}>
      <p className={styles.nothingText}>{text}</p>
      <button type="button" className={styles.nothingAll} onClick={onAll}>
        Показать все карты
      </button>
    </div>
  );
}

/** Карты разных наборов одной нумерации — подряд по номеру. */
function byNumber(rows: readonly ListRow[]): ListRow[] {
  const number = ({ card }: ListRow) => Number(normalizeNumber(card.localId)) || Number.MAX_SAFE_INTEGER;
  return [...rows].sort((a, b) => number(a) - number(b) || a.index - b.index);
}

function dearestFirst(rows: readonly ListRow[]): ListRow[] {
  const byCard = new Map(rows.map((row) => [{ ...row.card, price: row.price }, row]));
  return sortCards([...byCard.keys()], 'price-desc').map((card) => byCard.get(card)!);
}

function SetSkeleton() {
  return (
    <SkeletonArea label="Открываю сет…" className={styles.skeleton}>
      <div className={styles.hero}>
        <Skeleton shape="text" width="6em" />
        <div className={styles.title}>
          <Skeleton shape="text" width="9em" />
        </div>
        <Skeleton shape="text" width="16em" />
      </div>
      <div className={styles.panel}>
        <TilesSkeleton count={18} />
      </div>
    </SkeletonArea>
  );
}

function TilesSkeleton({ count }: { count: number }) {
  return (
    <div className={styles.grid} aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className={styles.skeletonSlot}>
          <Skeleton shape="card" />
          <div className={styles.skeletonCaption}>
            <Skeleton shape="text" width="62%" />
            <Skeleton shape="text" width="3em" />
          </div>
        </div>
      ))}
    </div>
  );
}
