import { memo, useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'wouter';
import type { Atlas } from '@/lib/atlas/format';
import { buyShop } from '@/lib/buy-link';
import { viewNumber } from '@/lib/card-number';
import { setKey } from '@/lib/collection';
import { CARD_FORMS, countLabel } from '@/lib/format';
import type { CardLanguage } from '@/lib/languages';
import {
  activeFilterCount,
  cardPockets,
  checklistPockets,
  setCountLabel,
  spreadAt,
  spreadCount,
  spreadLabel,
  type LibraryFilters,
  type LibrarySort,
  type Pocket,
} from '@/lib/library-filters';
import { listedSet, setCards } from '@/lib/set-cards';
import { setNames } from '@/lib/set-names';
import type { CardView } from '@/lib/useCardViews';
import { CardCover } from '@/ui/CardCover';
import { cx } from '@/ui/cx';
import { BackIcon, ForwardIcon } from '@/ui/Icons';
import { CopyControl } from '../catalog/CopyControl';
import { useCopies } from '../catalog/useCopies';
import { languageToAdd } from '../catalog/useListLanguage';
import { AlbumCard, nameLang, namesOf } from './AlbumCard';
import { BuyLink } from './BuyLink';
import styles from './BinderSpread.module.css';
import { SetLink, setPage } from './SetLink';

type Props = {
  /** Карты после фильтров и сортировки */
  cards: readonly CardView[];
  albumSize: number;
  filters: LibraryFilters;
  sort: LibrarySort;
  /** Подпись выбранного сета */
  setTitle: string | null;
  spread: number;
  onSpread: (spread: number) => void;
  uid: string | null;
};

/** Чем «+» в пустом кармане сета добавляет карту в альбом. */
type Adding = {
  atlas: Atlas;
  language: CardLanguage;
  uid: string | null;
  /** «+» нажат: карман с этой картой сейчас сменится картой альбома */
  onAdd: (listed: string) => void;
  /** Что вышло, для скринридера */
  onChange: (message: string) => void;
};

/**
 * Разворот биндера: две страницы по девять карманов и корешок с кольцами посередине.
 * Если выбран один сет, сортировка по номеру и других фильтров нет, разворот повторяет
 * настоящий биндер сета: все карты по порядку (src/lib/set-cards.ts), недостающие — скан без цвета
 * (нет скана — пустой карман с номером). «+» на ней кладёт карту в альбом, сама она ведёт в магазин (BuyLink).
 * Иначе карманы заполняются найденными картами подряд. Листается кнопками и стрелками ← →.
 */
export function BinderSpread({ cards, albumSize, filters, sort, setTitle, spread, onSpread, uid }: Props) {
  const titleId = useId();
  const setMode = filters.set !== null && sort === 'number' && activeFilterCount(filters, { ignoreSet: true }) === 0;
  const set = setMode ? listedSet(filters.set) : null;
  const checklist = set && setCards(set.atlas, set.set);
  const pockets = useMemo(() => (checklist ? checklistPockets(cards, checklist) : cardPockets(cards)), [cards, checklist]);
  // Закладки сетов: только когда карты идут по сетам (сортировка по номеру) и сетов больше одного
  const setStarts = useMemo(() => (!checklist && sort === 'number' ? setStartsOf(pockets) : null), [pockets, checklist, sort]);
  const [message, setMessage] = useState('');
  const onChange = useCallback((text: string) => setMessage(text), []);
  const panel = useRef<HTMLElement>(null);
  const added = useRef<string | null>(null);
  const onAdd = useCallback((listed: string) => {
    added.current = listed;
  }, []);
  // «+» ушёл вместе с пустым карманом: фокус остаётся на карте, и стрелки по-прежнему листают биндер
  useLayoutEffect(() => {
    const card = added.current && panel.current?.querySelector<HTMLElement>(`[data-owned="${CSS.escape(added.current)}"] a`);
    if (!card) return;
    added.current = null;
    if (document.activeElement === document.body) card.focus({ preventScroll: true });
  }, [pockets]);
  const adding: Adding | null = set && { atlas: set.atlas, language: languageToAdd(set.atlas, set.set, cards), uid, onAdd, onChange };

  const total = spreadCount(pockets.length);
  const index = Math.min(Math.max(0, spread), total - 1);
  const current = spreadAt(pockets, index);

  // Направление перелистывания для анимации; при первом показе страницы не едут
  const flip = useRef<{ index: number; direction: 'none' | 'forward' | 'back' }>({ index, direction: 'none' });
  if (flip.current.index !== index) flip.current = { index, direction: index > flip.current.index ? 'forward' : 'back' };
  const { direction } = flip.current;

  const filtered = activeFilterCount(filters) > 0;
  const title = setTitle ?? (filtered ? 'Подборка по фильтрам' : 'Весь альбом');
  const setTotal = setMode ? (cards[0]?.printedTotal ?? null) : null;
  const countText = setTotal
    ? setCountLabel(cards, setTotal)
    : `${countLabel(cards.length, CARD_FORMS)}${filtered ? ` из ${albumSize}` : ''}`;

  const go = (next: number) => onSpread(Math.min(Math.max(0, next), total - 1));
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if ((event.target as HTMLElement).closest('input, select, textarea')) return;
    if (event.key === 'ArrowLeft' && index > 0) {
      event.preventDefault();
      go(index - 1);
    } else if (event.key === 'ArrowRight' && index < total - 1) {
      event.preventDefault();
      go(index + 1);
    }
  };

  return (
    <section ref={panel} className={styles.panel} aria-labelledby={titleId} onKeyDown={onKeyDown}>
      <div className={styles.head}>
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
        <span className={styles.muted}>{countText}</span>
        {filters.set !== null && <SetLink of={filters.set} name={title} />}
        <div className={styles.pager}>
          <button
            type="button"
            className={styles.flip}
            aria-label="Предыдущий разворот"
            disabled={index === 0}
            onClick={() => go(index - 1)}
          >
            <BackIcon size={18} stroke={2} />
          </button>
          <span className={styles.pageLabel} aria-live="polite">
            {spreadLabel(current)}
          </span>
          <button
            type="button"
            className={styles.flip}
            aria-label="Следующий разворот"
            disabled={index >= total - 1}
            onClick={() => go(index + 1)}
          >
            <ForwardIcon size={18} stroke={2} />
          </button>
        </div>
      </div>

      <div className={styles.spreadWrap}>
        <div key={index} className={styles.spread} data-direction={direction}>
          <BinderPage pockets={current.pages[0]!} page={current.first} uid={uid} setStarts={setStarts} adding={adding} />
          <div className={styles.spine} aria-hidden="true">
            <span className={styles.ring} />
            <span className={styles.ring} />
            <span className={styles.ring} />
          </div>
          <BinderPage
            pockets={current.pages[1]!}
            page={current.first + 1}
            empty={current.first === current.last}
            uid={uid}
            setStarts={setStarts}
            adding={adding}
          />
        </div>
      </div>
      <p className={styles.srOnly} role="status">
        {message}
      </p>
    </section>
  );
}

/**
 * Карты, с которых начинается новый сет: у них в кармане закладка с именем сета.
 * null — в альбоме один сет, граница не нужна.
 */
function setStartsOf(pockets: readonly Pocket<CardView>[]): ReadonlySet<string> | null {
  const starts = new Set<string>();
  let previous: string | null = null;
  for (const pocket of pockets) {
    if (pocket.kind !== 'card') continue;
    const key = setKey(pocket.card);
    if (key !== previous) starts.add(pocket.key);
    previous = key;
  }
  return starts.size > 1 ? starts : null;
}

function BinderPage({
  pockets,
  page,
  empty = false,
  uid,
  setStarts,
  adding,
}: {
  pockets: Pocket<CardView>[];
  page: number;
  empty?: boolean;
  uid: string | null;
  setStarts: ReadonlySet<string> | null;
  adding: Adding | null;
}) {
  return (
    <ul className={styles.page} aria-label={empty ? 'Пустая страница' : `Страница ${page}`}>
      {pockets.map((pocket, slot) => {
        if (pocket.kind === 'card') {
          // Закладка: черта над каждой картой сета, имя сета — у первой карты сета (жирно)
          // и у первой карты страницы, если сет продолжается (бледнее)
          const starts = setStarts?.has(pocket.key) ?? false;
          return (
            <li key={pocket.key} className={styles.slot} data-owned={pocket.card.listed}>
              {setStarts && (
                <span className={cx(styles.setTab, styles.inSet, starts && styles.setStart)}>
                  {(starts || slot === 0) && <SetTab card={pocket.card} />}
                </span>
              )}
              <AlbumCard card={pocket.card} uid={uid} />
            </li>
          );
        }
        if (pocket.kind === 'missing') {
          return (
            <li key={pocket.key} className={styles.slot}>
              <MissingCard card={pocket.card} {...adding!} />
            </li>
          );
        }
        return (
          <li key={pocket.key} className={styles.slot} aria-hidden="true">
            {setStarts && <span className={styles.setTab} />}
            <div className={styles.pocket} />
            {/* Место под подпись, как у карты: ряды обеих страниц одной высоты */}
            <div className={styles.missingCaption} />
          </li>
        );
      })}
    </ul>
  );
}

/** Имя сета на закладке; нажатие открывает все его карты. */
function SetTab({ card }: { card: CardView }) {
  const set = setNames(card);
  const href = setPage(setKey(card));
  const title = set.secondary ? `${set.primary} (${set.secondary})` : set.primary;
  if (!href) {
    return (
      <span className={styles.setName} lang={set.lang} title={title}>
        {set.primary}
      </span>
    );
  }
  return (
    <Link href={href} className={styles.setLink} lang={set.lang} title={`${title}: все карты сета`}>
      <span className={styles.setName}>{set.primary}</span>
    </Link>
  );
}

/**
 * Карта сета, которой нет в альбоме: её скан без цвета (нет скана — пустой карман с номером). «+» кладёт её в альбом
 * без скана, а нажатие на саму карту ведёт в магазин.
 */
const MissingCard = memo(function MissingCard({ card, atlas, language, uid, onAdd, onChange }: { card: CardView } & Adding) {
  const name = namesOf(card).primary;
  const number = viewNumber(card);
  const listed = card.listed!;
  const { add, ...copies } = useCopies({
    uid: uid ?? '',
    atlas,
    index: atlas.find(listed),
    language,
    copies: 0,
    onChange: (result) => onChange(`${name}: ${result}`),
  });
  return (
    <div className={styles.missing}>
      <BuyLink card={card} label={`${name}, ${number}, нет в альбоме`} className={styles.missingLink}>
        <div className={styles.missingCover} aria-hidden="true">
          <CardCover view={card} fallback={<div className={styles.pocket}>{number}</div>} />
        </div>
        <div className={styles.missingCaption}>
          <span className={styles.missingName} title={name} lang={nameLang(card)}>
            {name}
          </span>
          <span className={styles.missingNumber}>
            <span>{number}</span>
            <span className={styles.buy}>{buyShop(card)} ↗</span>
          </span>
        </div>
      </BuyLink>
      {uid && (
        <CopyControl
          {...copies}
          add={
            add &&
            (() => {
              onAdd(listed);
              add();
            })
          }
          name={name}
          className={styles.add}
        />
      )}
    </div>
  );
});
