import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { Link } from 'wouter';
import { usePageTitle } from '@/app/usePageTitle';
import { recordsByCard } from '@/lib/atlas/album';
import type { Atlas } from '@/lib/atlas/format';
import { openAtlas } from '@/lib/atlas/load';
import { atlasSetRef, inEnglish, searchLists, type CardHit, type Found } from '@/lib/atlas/query';
import { askable, siteLangs } from '@/lib/atlas/site';
import { useAtlas, useAtlases } from '@/lib/atlas/useAtlas';
import { useAuth } from '@/lib/auth-state';
import type { CardView } from '@/lib/card-view';
import { useOwned } from '@/lib/collection-state';
import { CARD_FORMS, SET_FORMS, countLabel } from '@/lib/format';
import { CATALOG_LANGUAGES, type CardLanguage, type TcgdexLanguage } from '@/lib/languages';
import { LANGUAGE_FILTER_LABELS, LIST_LANGUAGES } from '@/lib/library-filters';
import { listCard, ownedInList, ownedPlaces, recordFor, setsByYear, usualList } from '@/lib/set-cards';
import { setNames } from '@/lib/set-names';
import { useCardViews } from '@/lib/useCardViews';
import { Button } from '@/ui/Button';
import { Chunks } from '@/ui/Chunks';
import { cx } from '@/ui/cx';
import { EmptyState } from '@/ui/EmptyState';
import { SearchIcon } from '@/ui/Icons';
import { Select } from '@/ui/Select';
import { SiteSearch } from '@/ui/SiteSearch';
import { Skeleton, SkeletonArea } from '@/ui/Skeleton';
import styles from './CatalogPage.module.css';
import { setCatalog, useCatalogState } from './catalog-state';
import { AddedLanguage } from './AddedLanguage';
import { FOUND_CAPTION, ListTile } from './ListTile';
import { SetRow } from './SetRow';
import { useListLanguage } from './useListLanguage';

/**
 * Каталог: все карты всех языков, а не только свои. Сеты по годам и поиск по имени, номеру и сету; нужную карту
 * отмечают кнопкой «+», без скана. Списки лежат внутри расширения (src/lib/atlas), поэтому это работает и без сети.
 */
export function CatalogPage() {
  usePageTitle('Каталог');
  const state = useCatalogState();
  // Поле отвечает на каждую букву сразу, а поиск по всем спискам идёт следом
  const query = useDeferredValue(state.query.trim());
  const { cards, ready, error, retry } = useOwned();
  const lang = state.lang ?? usualList(cards);
  const atlas = useAtlas(lang);
  const places = useMemo(() => (atlas && ready ? ownedPlaces(atlas, cards) : null), [atlas, cards, ready]);
  const lists = useAtlases();
  const found = useMemo(() => (query && lists ? searchLists(lists, query) : null), [lists, query]);
  /** Официальный сайт по-русски не понимает */
  const asked = useMemo(() => (lists ? inEnglish(lists, query) : query), [lists, query]);
  /** Языки, чьи новые карты по этому запросу знает только он */
  const unread = useMemo(() => (asked && lists ? askable(CATALOG_LANGUAGES, asked) : []), [lists, asked]);

  return (
    <>
      <div className={styles.hero}>
        <h1 className={styles.title}>Каталог</h1>
        <p className={styles.meta}>Все карты на семи языках, а не только твои. Отметь «+» те, что у тебя есть: сканировать их не нужно.</p>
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
            aria-label="Поиск по всем картам"
            placeholder="Имя, номер или сет: Espeon ex 028/30th-P"
            value={state.query}
            maxLength={80}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setCatalog({ query: event.target.value })}
          />
        </label>
        {query === '' && atlas && (
          <div className={styles.show} role="group" aria-label="Какие сеты показать">
            {[false, true].map((mine) => (
              <button
                key={String(mine)}
                type="button"
                className={cx(styles.showButton, state.mine === mine && styles.showOn)}
                aria-pressed={state.mine === mine}
                onClick={() => setCatalog({ mine })}
              >
                {mine ? 'Мои' : 'Все'} <span className={styles.showCount}>{mine ? (places?.size ?? '') : atlas.sets.length}</span>
              </button>
            ))}
          </div>
        )}
        <div className={styles.selects}>
          {query === '' ? (
            <Select<TcgdexLanguage> aria-label="Язык карт" value={lang} options={LIST_LANGUAGES} variant="inline" onChange={(value) => setCatalog({ lang: value })} />
          ) : (
            found && found.cards.length > 0 && <FoundLanguage found={found} unread={unread} only={state.only} />
          )}
        </div>
      </div>

      {query !== '' ? (
        found ? (
          <Results found={found} unread={unread} query={asked} only={state.only} />
        ) : (
          <TilesSkeleton />
        )
      ) : atlas === null ? (
        <EmptyState tone="error" title="Список карт не открылся" action={<Button onClick={() => void openAtlas(lang)}>Обновить</Button>}>
          Он лежит внутри расширения. Если «Обновить» не помогает, перезагрузи вкладку.
        </EmptyState>
      ) : atlas && (ready || error) ? (
        <Years key={lang} atlas={atlas} places={places} mine={state.mine} />
      ) : (
        <RowsSkeleton />
      )}
      <p className={styles.srOnly} role="status">
        {found && foundText(found, query)}
      </p>
    </>
  );
}

function foundText({ cards, sets, similar }: Found, query: string): string {
  if (cards.length === 0 && sets.length === 0) return `По запросу «${query}» ничего не нашлось`;
  if (similar) return `По запросу «${query}» точного совпадения нет, есть похожие карты`;
  return `Нашлось: ${countLabel(cards.length, CARD_FORMS)}${sets.length > 0 ? ` и ${countLabel(sets.length, SET_FORMS)}` : ''}`;
}

/** Высота строки сета (SetRow.module.css) */
const ROW = 72;

/** Сеты списка по годам. mine — только те, из которых есть карты. */
function Years({ atlas, places, mine }: { atlas: Atlas; places: ReadonlyMap<number, number[]> | null; mine: boolean }) {
  const all = useMemo(() => setsByYear(atlas), [atlas]);
  const years = mine ? all.map(({ year, sets }) => ({ year, sets: sets.filter((set) => places?.has(set.index)) })).filter(({ sets }) => sets.length > 0) : all;
  if (years.length === 0) {
    return (
      <EmptyState title="Карт этого издания в альбоме пока нет" action={<Button onClick={() => setCatalog({ mine: false })}>Показать все сеты</Button>}>
        Открой сет и отметь карты кнопкой «+» или найди их по имени и номеру.
      </EmptyState>
    );
  }
  return (
    <div className={styles.panel}>
      {years.map(({ year, sets }, at) => (
        <section key={year} className={styles.year} aria-label={year ?? 'Без даты выхода'}>
          <div className={styles.head}>
            <h2 className={styles.subtitle}>{year ?? 'Без даты выхода'}</h2>
            <span className={styles.muted}>{countLabel(sets.length, SET_FORMS)}</span>
          </div>
          <ul className={styles.sets}>
            <Chunks items={sets} eager={at < 2} blank={{ as: 'li', caption: ROW, row: true }}>
              {(set) => (
                <li key={set.id}>
                  <SetRow atlas={atlas} set={set} places={places && (places.get(set.index) ?? NONE)} />
                </li>
              )}
            </Chunks>
          </ul>
        </section>
      ))}
    </div>
  );
}

const NONE: readonly number[] = [];

/** Найденное на одном языке: сколько карт на каждом, видно в самом списке. Язык с непрочитанными сетами есть и без находок. */
function FoundLanguage({ found, unread, only }: { found: Found; unread: readonly TcgdexLanguage[]; only: TcgdexLanguage | null }) {
  const counts = Map.groupBy(found.cards, ({ atlas }) => atlas.lang);
  const options = [
    { value: 'all' as const, label: `Все языки: ${found.cards.length}` },
    ...CATALOG_LANGUAGES.filter((lang) => counts.has(lang) || unread.includes(lang)).map((value) => ({
      value,
      label: `${LANGUAGE_FILTER_LABELS[value]}: ${counts.get(value)?.length ?? 0}`,
    })),
  ];
  return (
    <Select<TcgdexLanguage | 'all'>
      aria-label="На каком языке показать найденное"
      value={options.some(({ value }) => value === only) ? only! : 'all'}
      options={options}
      variant="inline"
      onChange={(value) => setCatalog({ only: value === 'all' ? null : value })}
    />
  );
}

/** Сколько найденных сетов видно, пока не попросят все: ради сетов карты вниз не уходят */
const SHORT_SETS = 3;

type ResultsProps = { found: Found; unread: readonly TcgdexLanguage[]; query: string; only: TcgdexLanguage | null };

function Results({ found, unread, query, only }: ResultsProps) {
  const { cards: album, ready } = useOwned();
  /** Все сеты просили показать для этого запроса, а не вообще */
  const [allFor, setAllFor] = useState<string | null>(null);
  const allSets = allFor === query;
  const inOne = only && (unread.includes(only) || found.cards.some(({ atlas }) => atlas.lang === only)) ? only : null;
  const cards = useMemo(() => (inOne ? found.cards.filter(({ atlas }) => atlas.lang === inOne) : found.cards), [found, inOne]);
  const sets = inOne ? found.sets.filter(({ atlas }) => atlas.lang === inOne) : found.sets;
  const places = useMemo(() => new Map([...new Set(found.sets.map(({ atlas }) => atlas))].map((atlas) => [atlas, ownedPlaces(atlas, album)])), [found, album]);

  const nothing = found.cards.length === 0 && found.sets.length === 0;
  const asked = inOne ? [inOne] : nothing || found.similar ? siteLangs(query) : [];
  const site = unread.filter((lang) => asked.includes(lang));
  return (
    <>
      {nothing && (
        <EmptyState title="Такой карты в списках нет" action={<Link href="/scan" className={styles.textLink}>Открыть сканер</Link>}>
          Проверь имя и номер: карта ищется по напечатанному имени, по английскому и по номеру, например «028/30th-P». Если карта совсем
          новая, сфотографируй её: сканер добавит её такой, какая она напечатана.
        </EmptyState>
      )}
      {sets.length > 0 && (
        <section className={styles.panel} aria-labelledby="found-sets">
          <div className={styles.head}>
            <h2 id="found-sets" className={styles.subtitle}>
              Сеты
            </h2>
            <span className={styles.muted}>{countLabel(sets.length, SET_FORMS)}</span>
            {sets.length > SHORT_SETS && (
              <Button variant="link" className={styles.all} onClick={() => setAllFor(allSets ? null : query)}>
                {allSets ? 'Свернуть' : 'Показать все'}
              </Button>
            )}
          </div>
          <ul className={styles.sets}>
            {(allSets ? sets : sets.slice(0, SHORT_SETS)).map(({ atlas, set }) => (
              <li key={`${atlas.lang}:${set.id}`}>
                <SetRow atlas={atlas} set={set} places={ready ? (places.get(atlas)!.get(set.index) ?? NONE) : null} mixed />
              </li>
            ))}
          </ul>
        </section>
      )}
      {site.length > 0 && (
        <div className={cx(styles.panel, styles.site)}>
          <SiteSearch key={query} langs={site} query={query} />
        </div>
      )}
      {cards.length > 0 && <Cards hits={cards} title={found.similar ? 'Точного совпадения нет, похожие карты' : 'Карты'} />}
      {inOne && cards.length === 0 && (
        <EmptyState title="На этом языке такой карты в списке нет" action={<Button onClick={() => setCatalog({ only: null })}>Показать на всех языках</Button>}>
          На других языках нашлось: {countLabel(found.cards.length, CARD_FORMS)}.
        </EmptyState>
      )}
    </>
  );
}

/** Найденные карты из разных сетов и списков. */
function Cards({ hits, title }: { hits: readonly CardHit[]; title: string }) {
  const auth = useAuth();
  const { cards: album, ready } = useOwned();
  const uid = ready && auth.status === 'signed-in' ? auth.user.uid : null;
  const views = useCardViews(album, ready, { prices: false });
  const lists = useMemo(() => [...new Set(hits.map(({ atlas }) => atlas))], [hits]);
  const records = useMemo(() => new Map(lists.map((atlas) => [atlas, recordsByCard(atlas, ownedInList(atlas, views ?? []))])), [lists, views]);
  const english = lists.find(({ lang }) => lang === 'en') ?? null;
  const [language, pickLanguage] = useListLanguage(english ?? lists[0]!, null, album);
  const [message, setMessage] = useState('');
  const announce = useCallback((text: string) => setMessage(text), []);
  return (
    <section className={styles.panel} aria-labelledby="found-cards">
      <div className={styles.head}>
        <h2 id="found-cards" className={styles.subtitle}>
          {title}
        </h2>
        <span className={styles.muted}>{countLabel(hits.length, CARD_FORMS)}</span>
        {english && (
          <span className={styles.all}>
            <AddedLanguage value={language} onChange={pickLanguage} />
          </span>
        )}
      </div>
      <ul className={styles.grid}>
        <Chunks items={hits} blank={{ as: 'li', caption: FOUND_CAPTION }}>
          {({ atlas, index }) => (
            <li key={`${atlas.lang}:${index}`} className={styles.item}>
              <Hit
                atlas={atlas}
                index={index}
                records={records.get(atlas)?.get(index) ?? NO_RECORDS}
                language={atlas.lang === 'en' ? language : atlas.lang}
                uid={uid}
                onChange={announce}
              />
            </li>
          )}
        </Chunks>
      </ul>
      <p className={styles.srOnly} role="status">
        {message}
      </p>
    </section>
  );
}

const NO_RECORDS: readonly CardView[] = [];

type HitProps = { atlas: Atlas; index: number; records: readonly CardView[]; language: CardLanguage; uid: string | null; onChange: (message: string) => void };

/** Карта собирается из списка, только когда до неё долистали: по «ex» находится двадцать тысяч. */
function Hit({ atlas, index, records, language, ...rest }: HitProps) {
  const card = useMemo(() => listCard(atlas, index), [atlas, index]);
  const record = recordFor(records, language) ?? records[0] ?? null;
  return (
    <ListTile
      atlas={atlas}
      index={index}
      card={card}
      record={record}
      copies={records.reduce((sum, { count }) => sum + count, 0)}
      price={record?.price ?? null}
      language={language}
      setName={setNames(atlasSetRef(atlas.lang, atlas.sets[atlas.setIndex[index]!]!)).primary}
      {...rest}
    />
  );
}

function RowsSkeleton() {
  return (
    <SkeletonArea label="Открываю каталог…" className={styles.panel}>
      <div className={styles.head}>
        <span className={styles.subtitle}>
          <Skeleton shape="text" width="3em" />
        </span>
      </div>
      <div className={styles.sets}>
        {Array.from({ length: 12 }, (_, index) => (
          <div key={index} className={styles.skeletonRow}>
            <Skeleton shape="block" width={40} height={56} />
            <span className={styles.skeletonText}>
              <Skeleton shape="text" width="60%" />
              <Skeleton shape="text" width="40%" />
            </span>
          </div>
        ))}
      </div>
    </SkeletonArea>
  );
}

function TilesSkeleton() {
  return (
    <SkeletonArea label="Открываю списки карт…" className={styles.panel}>
      <div className={styles.grid}>
        {Array.from({ length: 16 }, (_, index) => (
          <div key={index} className={styles.skeletonSlot}>
            <Skeleton shape="card" />
            <Skeleton shape="text" width="62%" />
          </div>
        ))}
      </div>
    </SkeletonArea>
  );
}
