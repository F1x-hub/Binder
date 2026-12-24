import { useId, useMemo, useState } from 'react';
import { Link, Redirect, useLocation, useParams } from 'wouter';
import { usePageTitle } from '@/app/usePageTitle';
import type { Atlas } from '@/lib/atlas/format';
import { useAtlas, useLookup } from '@/lib/atlas/useAtlas';
import { useAuth } from '@/lib/auth-state';
import { buyShop } from '@/lib/buy-link';
import { parseVersionKey, versionKey } from '@/lib/card-version';
import { useOwned } from '@/lib/collection-state';
import type { CardLanguage } from '@/lib/languages';
import { LANGUAGE_FILTER_LABELS } from '@/lib/library-filters';
import { displayNames } from '@/lib/names';
import { addListed } from '@/lib/own-writes';
import { ENGLISH_LIST_LANGUAGES, fromAddress, listCard, ownedInList, recordFor, usualVariant } from '@/lib/set-cards';
import type { CardDetail } from '@/lib/tcgdex';
import { useCardViews, type CardView } from '@/lib/useCardViews';
import { Button } from '@/ui/Button';
import { EmptyState } from '@/ui/EmptyState';
import { PlusIcon } from '@/ui/Icons';
import { Select } from '@/ui/Select';
import { CardDetails, versionsOf } from '../CardPage';
import card from '../CardPage.module.css';
import { BuyLink } from '../library/BuyLink';
import { cardHref } from '../library/AlbumCard';
import styles from './ListedCardPage.module.css';
import { useListLanguage } from './useListLanguage';

/** Страница любой карты из списка, которой в альбоме нет: всё о ней, цена и «Добавить в альбом». */
export function ListedCardPage() {
  const place = fromAddress(useParams());
  const atlas = useAtlas(place?.lang ?? null);
  const index = place && atlas ? atlas.find(place.id) : -1;
  const looking = useLookup(place?.lang ?? null, Boolean(place && atlas && index < 0));
  if (place && (atlas === undefined || looking)) return <p className={card.muted}>Загружаем карточку…</p>;
  if (!atlas || index < 0) {
    return (
      <EmptyState variant="page" title="Такой карты в каталоге нет" action={<Link href="/catalog" className={card.textLink}>Открыть каталог</Link>}>
        Возможно, ссылка неполная.
      </EmptyState>
    );
  }
  return <Listed key={place!.id} atlas={atlas} index={index} />;
}

function Listed({ atlas, index }: { atlas: Atlas; index: number }) {
  const auth = useAuth();
  const uid = auth.status === 'signed-in' ? auth.user.uid : null;
  const { cards, ready } = useOwned();
  const one = useMemo(() => [listCard(atlas, index)], [atlas, index]);
  const view = useCardViews(one, true)?.[0] ?? null;
  usePageTitle(displayNames(one[0]!.name, one[0]!.englishName).primary);
  // Карта уже в альбоме: у неё есть своя страница, с копиями и состоянием
  const owned = useMemo(() => (ready ? ownedInList(atlas, cards, (at) => at === index) : []), [atlas, index, cards, ready]);
  if (owned.length > 0) return <Redirect to={cardHref(recordFor(owned, atlas.lang) ?? owned[0]!)} replace />;
  if (!view || !uid) return <p className={card.muted}>Загружаем карточку…</p>;
  return (
    <CardDetails view={view} uid={uid} from={{ label: 'Каталог', href: '/catalog' }}>
      {(detail) => <AddPanel atlas={atlas} index={index} view={view} uid={ready ? uid : null} detail={detail} />}
    </CardDetails>
  );
}

const LANGUAGES = ENGLISH_LIST_LANGUAGES.map((value) => ({ value, label: LANGUAGE_FILTER_LABELS[value] }));

/** Добавить карту без скана: на каком языке и какая версия, если выбирать есть из чего. */
function AddPanel({ atlas, index, view, uid, detail }: { atlas: Atlas; index: number; view: CardView; uid: string | null; detail: CardDetail | null }) {
  const [, navigate] = useLocation();
  const { cards } = useOwned();
  const [language, pickLanguage] = useListLanguage(atlas, atlas.sets[atlas.setIndex[index]!]!, cards);
  const usual = versionKey(usualVariant(atlas.data.cards.variants[index]!) ?? undefined, null);
  const choices = versionsOf(view, detail, parseVersionKey(usual));
  const [version, setVersion] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const languageId = useId();
  const versionId = useId();

  const add = async () => {
    if (!uid) return;
    setState('busy');
    try {
      const docId = await addListed(uid, atlas, index, language, version ? parseVersionKey(version) : undefined);
      navigate(cardHref({ docId }), { replace: true });
    } catch (error) {
      console.warn('[binder] карта не добавлена', error);
      setState('failed');
    }
  };

  return (
    <div className={card.collection}>
      <Button className={styles.add} start={<PlusIcon size={16} stroke={2.2} />} disabled={!uid || state === 'busy'} onClick={() => void add()}>
        Добавить в альбом
      </Button>
      {state === 'failed' && (
        <p role="alert" className={card.error}>
          Не получилось сохранить. Проверь интернет и попробуй ещё раз.
        </p>
      )}
      {atlas.lang === 'en' && (
        <>
          <div className={card.collectionRow}>
            <label htmlFor={languageId}>Язык карты</label>
            <Select<CardLanguage> id={languageId} variant="inline" value={language} options={LANGUAGES} onChange={pickLanguage} />
          </div>
          <div className={card.divider} />
        </>
      )}
      {choices.length > 1 && (
        <div className={`${card.collectionRow} ${card.versionRow}`}>
          <label htmlFor={versionId}>Версия</label>
          <Select id={versionId} variant="inline" value={version ?? usual} options={choices} onChange={setVersion} />
        </div>
      )}
      <BuyLink card={view} label={displayNames(view.name, view.englishName).primary} className={styles.buy}>
        Купить на {buyShop(view)} ↗
      </BuyLink>
    </div>
  );
}
