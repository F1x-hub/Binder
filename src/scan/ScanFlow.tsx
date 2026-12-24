import { useEffect, useId, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { asiaRegionOf } from '@/lib/asia-tw';
import { atlasNow } from '@/lib/atlas/load';
import { inEnglish } from '@/lib/atlas/query';
import { askable, siteLangs } from '@/lib/atlas/site';
import { candidateArt } from '@/lib/card-art';
import { numberText } from '@/lib/card-number';
import { parseVersionKey, versionChoices, versionKey, type CardVersion } from '@/lib/card-version';
import { CARD_FORMS, SIMILAR_FORMS, countLabel, formatCardPrice, rarityLabel } from '@/lib/format';
import { CATALOG_LANGUAGES, LANGUAGE_LABELS, catalogFor, htmlLang, type CardLanguage, type TcgdexLanguage } from '@/lib/languages';
import { LIST_LANGUAGES } from '@/lib/library-filters';
import { candidateLimitless } from '@/lib/limitless';
import { usePhotoStore } from '@/lib/my-photos';
import { MODEL_TRUST, type Candidate } from '@/lib/matching';
import { displayNames } from '@/lib/names';
import { imageFiles } from '@/lib/photo';
import { candidateSet, printedSet, setNames } from '@/lib/set-names';
import { useUpdateBlocker } from '@/lib/useUpdateBlocker';
import { openAppFromPopup } from '@/lib/tabs';
import { AddedSets } from '@/scan/AddedSets';
import { ClubKeyMissing } from '@/scan/ClubKeyMissing';
import { misreadNote, searchByWords } from '@/scan/identify';
import { languageOf, photoOnly, scanPrint, scanVersions, useScan, type Photo, type ScanItem } from '@/scan/useScan';
import { Button } from '@/ui/Button';
import { CardImage } from '@/ui/CardImage';
import { cx } from '@/ui/cx';
import { EmptyState } from '@/ui/EmptyState';
import { CheckIcon, CloseIcon, ScanIcon, SearchIcon } from '@/ui/Icons';
import { PopupHeader } from '@/ui/PopupHeader';
import { Select } from '@/ui/Select';
import { LiveSetName } from '@/ui/SetName';
import { SiteSearch } from '@/ui/SiteSearch';
import { Zoom } from '@/scan/Zoom';
import styles from './ScanFlow.module.css';

type Props = {
  uid: string;
  /** Фото, перетащенные на главную поп-апа */
  initialFiles?: File[];
  onBack: () => void;
  onOpenAlbum: () => void;
};

/**
 * Сканер поп-апа: фото → DeepSeek → сверка с базой → выбор, если есть сомнения → альбом.
 * Во вкладке тот же сканер (`useScan`) разложен в две колонки — `ScanDesk`.
 */
export function ScanFlow({ uid, initialFiles, onBack, onOpenAlbum }: Props) {
  const scan = useScan(uid);
  // Пока фото читается или карты не добавлены в альбом, Binder не перезагружается на новую версию
  useUpdateBlocker('scan', scan.busy || scan.adding || scan.items.length > 0);
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current || !initialFiles?.length) return;
    started.current = true;
    scan.addPhotos(initialFiles);
  }, [initialFiles, scan]);

  const total = scan.photos.length;
  const progress = total > 0 ? `${scan.finished} из ${total}` : null;
  const featured = scan.ready[scan.ready.length - 1] ?? null;
  const current = scan.pending ?? scan.missing;
  const pick = () => input.current?.click();

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    scan.addPhotos(imageFiles(event.dataTransfer.files));
  };

  let body = null;
  if (scan.key === '' || scan.keyFailed) {
    body = <ClubKeyMissing uid={uid} failed={scan.keyFailed} onRetry={scan.retryKey} onOpenAdmin={() => void openAppFromPopup('/admin')} />;
  } else if (scan.added !== null) {
    body = (
      <>
        <EmptyState
          title={`В альбом добавлено: ${countLabel(scan.added.length, CARD_FORMS)}`}
          action={
            <div className={styles.actions}>
              <Button className={styles.inline} start={<ScanIcon stroke={1.9} />} onClick={scan.reset}>
                Сканировать ещё
              </Button>
              <Button variant="link" onClick={onOpenAlbum}>
                Открыть альбом
              </Button>
            </div>
          }
        />
        <AddedSets docIds={scan.added} onOpen={(path) => void openAppFromPopup(path)} />
      </>
    );
  } else if (scan.key && total === 0) {
    body = (
      <div className={cx(styles.drop, dragging && styles.dropActive)}>
        <ScanIcon size={32} stroke={1.6} />
        <p className={styles.dropTitle}>Перетащи фото карточек сюда</p>
        <p className={styles.muted}>Можно несколько фото и несколько карточек на одном фото.</p>
        <Button className={styles.inline} onClick={pick}>
          Выбрать фото
        </Button>
        <p className={styles.muted}>
          Фото нужно для распознавания. Если у карточки нет скана в базе, её вырезка из фото станет обложкой и
          останется только в этом браузере.
        </p>
      </div>
    );
  } else if (scan.key) {
    body = (
      <>
        {featured && <Featured item={featured} onReopen={scan.reopen} onPrint={scan.setPrint} />}
        {featured && <PhotoChoice item={featured} onChange={scan.setKeepPhoto} />}
        {scan.ready.length > 1 && <ReadyStrip items={scan.ready} onRemove={scan.skip} />}
        {featured && current && <div className={styles.divider} />}
        {scan.pending ? (
          <Choice
            key={scan.pending.id}
            item={scan.pending}
            afterFeatured={Boolean(featured)}
            onChoose={scan.choose}
            onAsPrinted={scan.addAsPrinted}
          />
        ) : scan.missing ? (
          <Missing
            key={scan.missing.id}
            item={scan.missing}
            onAdd={scan.addAsPrinted}
            onRetry={scan.retry}
            onChoose={scan.choose}
          />
        ) : null}
        <Progress photos={scan.photos} busy={scan.busy} />
        {!scan.busy && (
          <Button variant="link" className={styles.more} onClick={pick}>
            Добавить ещё фото
          </Button>
        )}
        {scan.error && (
          <p role="alert" className={styles.error}>
            {scan.error}
          </p>
        )}
      </>
    );
  }

  return (
    <div
      className={styles.root}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <PopupHeader
        title="Сканирование"
        onBack={onBack}
        end={progress && <span className={styles.headerProgress}>{progress}</span>}
      />
      {total > 0 && (
        <div className={styles.bar} aria-hidden="true">
          <div className={styles.barFill} style={{ width: `${(scan.finished / total) * 100}%` }} />
        </div>
      )}

      <main className={styles.main}>{body}</main>

      {scan.key && scan.added === null && total > 0 && (
        <footer className={styles.footer}>
          <button
            type="button"
            className={styles.skip}
            disabled={!current}
            onClick={() => current && scan.skip(current.id)}
          >
            Пропустить
          </button>
          <Button
            className={styles.add}
            disabled={scan.ready.length === 0 || scan.adding}
            onClick={() => void scan.addAll()}
          >
            {scan.adding ? 'Добавляем…' : `Добавить ${scan.ready.length} в альбом`}
          </Button>
        </footer>
      )}

      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(event) => {
          scan.addPhotos(imageFiles(event.target.files));
          event.target.value = '';
        }}
      />
    </div>
  );
}

const SOURCE_NOTES: Partial<Record<Candidate['source'], string>> = {
  limitless: 'из Limitless TCG',
  asia: 'с сайта Pokémon Asia',
  tcgplayer: 'из каталога TCGplayer',
  list: 'из официальной базы',
};

/** Строка о варианте после имени сета: номер, HP, откуда карта. own — язык своего списка: чужой язык назван словами. */
function cardMeta(candidate: Candidate, own: CardLanguage | null = candidate.lang): string {
  return [
    candidate.lang === own ? null : LANGUAGE_LABELS[candidate.lang].card.toLowerCase(),
    numberText(candidate.localId, candidate.total ?? candidate.printedTotal),
    // HP помогает отличить печати и увидеть, что имя прочитано неверно
    candidate.hp ? `HP\u00a0${candidate.hp}` : null,
    SOURCE_NOTES[candidate.source],
  ]
    .filter(Boolean)
    .join(' · ');
}

/** «Mirage Forest (まぼろしの森) · 065/86 · HP 120» */
function CardMeta({ candidate, rarity, own }: { candidate: Candidate; rarity?: string | null; own?: CardLanguage | null }) {
  return (
    <>
      <LiveSetName of={candidateSet(candidate)} /> · {[cardMeta(candidate, own), rarity].filter(Boolean).join(' · ')}
    </>
  );
}

/** Что показать о готовой карте: данные из базы или то, что напечатано, если её добавляют как есть. */
function describeItem(item: ScanItem): {
  name: string;
  original: string | null;
  image: string | undefined;
  pictures?: string[];
  limitless: ReturnType<typeof candidateLimitless>;
  art: ReturnType<typeof candidateArt> | null;
  number: string;
  meta: ReactNode;
} {
  const { detected, pick } = item;
  // Английское имя — главным, напечатанное (японское, китайское) — подписью под ним
  const { primary: name, secondary: original } = displayNames(
    pick ? pick.name : detected.name,
    pick?.englishName ?? detected.englishName,
  );
  if (pick) {
    return {
      name,
      original,
      image: pick.image,
      pictures: pick.pictures,
      limitless: candidateLimitless(pick),
      art: candidateArt(pick),
      number: numberText(pick.localId, pick.total ?? pick.printedTotal),
      meta: <CardMeta candidate={pick} />,
    };
  }
  const number = numberText(detected.number, detected.total);
  return {
    name,
    original,
    image: undefined,
    limitless: null,
    art: null,
    number,
    meta: detected.setCode ? (
      <>
        <LiveSetName of={printedSet(detected.language, detected.setCode)} /> · {number}
      </>
    ) : (
      number
    ),
  };
}

/** Почему у карты такая цена или почему её нет. */
function priceNote(item: ScanItem): string {
  if (item.price?.from) return item.price.from.note;
  if (!item.price || (item.price.u === null && item.price.e === null)) return item.pricing ? 'ищем цену…' : 'цены не нашлось ни в одном источнике';
  if (!item.pick) return 'без грейда';
  if (item.pick.lang === 'en' && item.detected.language !== 'en') return 'без грейда, цена английской';
  return 'без грейда';
}

/** Редкость карты: из списка, а у карты из сети — из карточки каталога. */
const rarityOf = (item: ScanItem, card: Candidate) => rarityLabel(card.rarity ?? item.details[card.cardId]?.rarity ?? undefined);

/** Как карта узнана и насколько это точно. */
function statusOf(item: ScanItem): string {
  const { pick, detected, manual, byLook } = item;
  if (manual) return pick ? 'Выбрано вручную' : 'Добавим как есть';
  const percent = (share: number) => `${Math.round(share * 100)}%`;
  // Оценка карты из списка — вероятность: уверенность модели и сходство с фото в ней уже учтены
  if (pick?.chance) return `${byLook ? 'Узнана по картинке' : 'Распознано'}, ${percent(pick.score)}`;
  const look = pick ? item.likeness[pick.cardId] : undefined;
  if (byLook && look !== undefined) return `Похоже на фото, ${percent(look)}`;
  // Иначе — меньшее из того, как уверена модель в прочитанном и как хорошо карта сошлась с базой
  return `Распознано, ${percent(Math.min(detected.confidence, pick?.score ?? 1))}`;
}

export function Featured({
  item,
  onReopen,
  onPrint,
}: {
  item: ScanItem;
  /** «Другая печать»: у карты, выбранной по фото или вручную из вариантов */
  onReopen?: (itemId: string) => void;
  /** Печать и версия: 1-е издание, Unlimited, узор, штамп */
  onPrint?: (itemId: string, print: CardVersion) => void;
}) {
  const view = describeItem(item);
  const language = languageOf(item);
  const extra = [LANGUAGE_LABELS[language].card, item.pick && rarityOf(item, item.pick), !onPrint && item.detected.holo ? 'голо' : null]
    .filter(Boolean)
    .join(' · ');
  const canReopen = Boolean(onReopen) && item.options.length > 1;
  const priced = item.price !== null && (item.price.u !== null || item.price.e !== null);
  // С «Моё фото» видно, что ляжет в альбом: своё фото вместо скана
  const mine = item.keepPhoto && Boolean(item.photo);
  return (
    <section className={styles.featured}>
      <CardImage
        image={mine ? undefined : view.image}
        pictures={mine ? undefined : view.pictures}
        limitless={mine ? null : view.limitless}
        art={mine ? null : view.art}
        thumb={mine ? item.photo : item.thumb}
        name={view.name}
        number={view.number}
        className={styles.featuredImage}
      />
      <div className={styles.featuredText}>
        <div className={styles.recognized}>
          <CheckIcon size={14} stroke={2.4} />
          {statusOf(item)}
        </div>
        {item.byLook && (
          <div className={styles.small}>ИИ не уверен в номере, а картинка совпала с этой печатью лучше остальных.</div>
        )}
        <div className={styles.cardName}>{view.name}</div>
        {view.original && (
          <div className={styles.muted} lang={htmlLang(language)}>
            {view.original}
          </div>
        )}
        <div className={styles.muted}>{view.meta}</div>
        <div className={styles.muted}>{extra}</div>
        <div className={styles.priceRow}>
          {priced && <span className={styles.price}>{formatCardPrice(item.price)}</span>}
          <span className={styles.muted}>{priceNote(item)}</span>
        </div>
        {onPrint && <PrintChoice item={item} onPrint={onPrint} />}
        {canReopen && (
          <Button variant="link" className={styles.reopen} onClick={() => onReopen?.(item.id)}>
            Другая печать
          </Button>
        )}
      </div>
    </section>
  );
}

/** Что сказать о метке первого издания на фото. */
function editionNote(item: ScanItem): string | null {
  if (item.edition === 'reading') return 'Ищем на фото метку «1 EDITION»…';
  if (item.print?.by === 'user') return null;
  if (item.edition === 'first') return 'На фото есть метка «1 EDITION»: это первое издание.';
  if (item.edition === 'none') return 'Метки «1 EDITION» на фото нет: это Unlimited.';
  if (item.edition === 'unclear') return 'Метку «1 EDITION» на фото не разглядеть: проверь угол карты и выбери издание.';
  return null;
}

/** Печать и версия готовой карты: у 1-го издания, Unlimited, узоров и штампов свои цены. */
function PrintChoice({ item, onPrint }: { item: ScanItem; onPrint: (itemId: string, print: CardVersion) => void }) {
  const id = useId();
  const options = scanVersions(item);
  const current = scanPrint(item);
  const note = editionNote(item);
  if (options.length < 2 && !note) return null;
  return (
    <div className={styles.print}>
      <label className={styles.small} htmlFor={id}>
        Версия
      </label>
      <Select
        id={id}
        variant="inline"
        className={styles.version}
        value={versionKey(current.variant, current.version)}
        options={versionChoices(options, current)}
        onChange={(key) => onPrint(item.id, parseVersionKey(key))}
      />
      {note && (
        <span className={styles.small} role="status">
          {note}
        </span>
      )}
    </div>
  );
}

/**
 * «Официальный скан / Моё фото» у готовой карты, по макету PopupScan: своё фото сохранится
 * в Google Drive участника и будет в альбоме вместо скана. Только если в настройках выбран Drive.
 * У карты без скана выбирать нечего: её фото сохраняется в Drive само.
 */
export function PhotoChoice({ item, onChange }: { item: ScanItem; onChange: (itemId: string, keep: boolean) => void }) {
  const store = usePhotoStore();
  if (store !== 'drive' || !item.photo || item.status !== 'ready') return null;
  if (photoOnly(item)) {
    return <p className={styles.small}>Скана этой карты нет в базе: в альбоме будет твоё фото, оно сохранится в твой Google Drive.</p>;
  }
  return (
    <div className={styles.photoChoice}>
      <span className={styles.small}>Какое фото показывать в альбоме</span>
      <div role="group" aria-label="Фото в альбоме" className={styles.segmented}>
        <button type="button" aria-pressed={!item.keepPhoto} onClick={() => onChange(item.id, false)}>
          Официальный скан
        </button>
        <button type="button" aria-pressed={item.keepPhoto} onClick={() => onChange(item.id, true)}>
          Моё фото
        </button>
      </div>
      {item.keepPhoto && <span className={styles.small}>Фото сохранится в твой Google Drive. Друзья увидят официальный скан.</span>}
    </div>
  );
}

export function ReadyStrip({ items, onRemove }: { items: ScanItem[]; onRemove: (id: string) => void }) {
  return (
    <section className={styles.strip} aria-label="Готово к добавлению">
      <span className={styles.muted}>Готово к добавлению</span>
      <div className={styles.stripRow}>
        {items.map((item) => {
          const view = describeItem(item);
          return (
            <div key={item.id} className={styles.stripCard}>
              <CardImage image={view.image} pictures={view.pictures} limitless={view.limitless} art={view.art} thumb={item.thumb} name={view.name} />
              <button
                type="button"
                className={styles.remove}
                aria-label={`Убрать ${view.name}`}
                onClick={() => onRemove(item.id)}
              >
                <CloseIcon size={12} stroke={2.4} />
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function readAs(item: ScanItem): string {
  const { name, setCode, number, total, hp } = item.detected;
  const read = `${name}${setCode ? ` · ${setCode}` : ''}${number ? ` ${numberText(number, total)}` : ''}${hp ? ` · HP\u00a0${hp}` : ''}`;
  // Проходы назвали карту по-разному: оба имени, варианты найдены по обоим
  const alt = item.detected.alt ? ` (или «${item.detected.alt.name}»)` : '';
  return `«${read}»${alt}${number ? '' : ', номер не прочитан'}`;
}

/** Сколько вариантов видно сразу: остальные — по «Показать ещё». */
const VISIBLE_OPTIONS = 4;
/** Если самый похожий на фото вариант найден, сразу видно на один меньше. */
const VISIBLE_WITH_BEST = 3;

export function Choice({
  item,
  afterFeatured,
  onChoose,
  onAsPrinted,
}: {
  item: ScanItem;
  afterFeatured: boolean;
  onChoose: (itemId: string, candidate: Candidate) => void;
  onAsPrinted: (itemId: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [searching, setSearching] = useState(false);
  const approximate = item.options.some((option) => option.approximate);
  const why = approximate
    ? 'Язык карты не определён, вот похожие из английской базы'
    : item.detected.confidence < MODEL_TRUST
      ? 'ИИ не уверен в прочитанном, вот печати этой карты'
      : item.options.some((option) => option.weak)
        ? 'Номер не подтвердился, вот печати этой карты'
        : item.options.length > 1
          ? `ИИ видит ${countLabel(item.options.length, SIMILAR_FORMS)}`
          : 'Проверь, та ли это карта';
  const order = item.bestLook
    ? 'Первой — печать, больше всего похожая на фото.'
    : item.looking
      ? 'Сравниваем печати с фото…'
      : Object.keys(item.likeness).length > 1
        ? 'Похожие на фото — выше.'
        : null;
  const note = misreadNote(item.detected, item.options);
  const limit = item.bestLook ? VISIBLE_WITH_BEST : VISIBLE_OPTIONS;
  const shown = expanded ? item.options : item.options.slice(0, limit);
  const hidden = item.options.length - shown.length;
  return (
    <section className={styles.choice}>
      <div className={styles.choiceHead}>
        <PhotoCrop item={item} />
        <div>
          <div className={styles.choiceTitle}>{afterFeatured ? 'Следующая: нужна твоя помощь' : 'Нужна твоя помощь'}</div>
          <div className={styles.small}>
            {why}. Прочитано {readAs(item)}.{order && ` ${order}`}
          </div>
          {note && <div className={styles.small}>{note}</div>}
        </div>
      </div>
      <div className={styles.options}>
        {shown.map((option) => (
          <OptionRow
            key={option.cardId}
            option={option}
            own={catalogFor(item.detected.language).tcgdex}
            rarity={rarityOf(item, option)}
            best={option.cardId === item.bestLook}
            onChoose={() => onChoose(item.id, option)}
          />
        ))}
        {hidden > 0 && (
          <button type="button" className={styles.moreOptions} onClick={() => setExpanded(true)}>
            Показать ещё {hidden}
          </button>
        )}
        {searching ? (
          <CardSearch item={item} onChoose={onChoose} onAsPrinted={onAsPrinted} onClose={() => setSearching(false)} />
        ) : (
          <button type="button" className={cx(styles.option, styles.optionPlain)} onClick={() => setSearching(true)}>
            <SearchIcon size={18} stroke={2} />
            <span className={styles.optionText}>
              <span className={styles.optionName}>Ни одна не подходит</span>
              <span className={styles.small}>Найти карту в базе по имени, номеру или сету</span>
            </span>
          </button>
        )}
      </div>
    </section>
  );
}

function optionLabel(option: Candidate): string {
  return `${displayNames(option.name, option.englishName).primary}, ${setNames(candidateSet(option)).primary} · ${cardMeta(option)}`;
}

/** Обложка варианта крупно: скан высокого качества. */
function bigCover(option: Candidate) {
  return () => (
    <CardImage
      image={option.image}
      pictures={option.pictures}
      limitless={candidateLimitless(option)}
      art={candidateArt(option)}
      name={displayNames(option.name, option.englishName).primary}
      number={option.localId}
      quality="high"
    />
  );
}

/**
 * Вариант на выбор: обложка (наведение, фокус на строке с клавиатуры или касание обложки
 * показывают её крупно) и строка — кнопка выбора. Щелчок мышью по обложке тоже выбирает.
 */
function OptionRow({
  option,
  own,
  rarity,
  best = false,
  onChoose,
}: {
  option: Candidate;
  /** Список языка карты с фото: у варианта из другого списка язык назван */
  own: CardLanguage | null;
  rarity?: string | null;
  best?: boolean;
  onChoose: () => void;
}) {
  const [keyboard, setKeyboard] = useState(false);
  const { primary, secondary } = displayNames(option.name, option.englishName);
  return (
    <div className={cx(styles.option, styles.optionRow, best && styles.optionBest)}>
      <Zoom
        label={optionLabel(option)}
        big={bigCover(option)}
        active={keyboard}
        focusable={false}
        onMouseClick={onChoose}
        className={styles.optionCover}
      >
        <CardImage
          image={option.image}
          pictures={option.pictures}
          limitless={candidateLimitless(option)}
          art={candidateArt(option)}
          name={primary}
          number={option.localId}
          className={styles.optionImage}
        />
      </Zoom>
      <button
        type="button"
        className={styles.optionPick}
        onClick={onChoose}
        onFocus={(event) => setKeyboard(event.currentTarget.matches(':focus-visible'))}
        onBlur={() => setKeyboard(false)}
      >
        <span className={styles.optionText}>
          {best && <span className={styles.bestTag}>Похоже больше всего</span>}
          <span className={styles.optionName}>{primary}</span>
          {secondary && (
            <span className={styles.small} lang={htmlLang(option.lang)}>
              {secondary}
            </span>
          )}
          <span className={styles.small}>
            <CardMeta candidate={option} rarity={rarity} own={own} />
          </span>
        </span>
        <span className={styles.radio} aria-hidden="true" />
      </button>
    </div>
  );
}

/** Карта, как она на фото: вырезка по рамке модели, её тоже можно рассмотреть крупно. */
function PhotoCrop({ item }: { item: ScanItem }) {
  const src = item.photo ?? item.thumb;
  if (!src) return null;
  return (
    <Zoom label="твоя карта на фото" big={() => <img src={src} alt="Твоя карта на фото" />} className={styles.crop}>
      <img src={item.thumb ?? src} alt="" />
      <span className={styles.cropLabel}>Фото</span>
    </Zoom>
  );
}

/** Задержка перед поиском: пока печатают, список не перебирается. */
const SEARCH_DELAY = 120;
/** Сколько найденных карт видно сразу и сколько добавляет «Показать ещё». */
const VISIBLE_FOUND = 6;
const MORE_FOUND = 30;

/** Подсказка, что можно искать: имя напечатанное или английское, номер, сет. */
function searchHint(language: CardLanguage): string {
  if (language === 'ko') return 'Имя, номер или сет: 피카츄 25, SV2a 94';
  if (language === 'zh-cn') return 'Имя, номер или сет: 皮卡丘 25, CSV1C 161';
  if (language === 'ja') return 'Имя, номер или сет: メガゲンガー 3, SV2a 94, MBG 3';
  return 'Имя, номер или сет: Pikachu ex 149, 30th 150';
}

/**
 * Свой поиск: имя, номер, сет в любом порядке (searchByWords). Сначала карты языка с фото, а если там ничего
 * нет — все языки. Язык, прочитанный с фото неверно, меняется тут же. Последний пункт — добавить карту как
 * напечатана, если в базе её нет.
 */
export function CardSearch({
  item,
  onChoose,
  onAsPrinted,
  onClose,
}: {
  item: ScanItem;
  onChoose: (itemId: string, candidate: Candidate) => void;
  onAsPrinted: (itemId: string) => void;
  onClose?: () => void;
}) {
  const [chosen, setChosen] = useState<TcgdexLanguage | null>(null);
  const language = chosen ?? item.detected.language;
  // Начинается с прочитанного имени: чаще ошибка в номере, и тогда карта уже в списке. Имя выделено: можно сразу печатать своё
  const [query, setQuery] = useState(() => displayNames(item.detected.name, item.detected.englishName).primary);
  const [result, setResult] = useState<{
    query: string;
    language: CardLanguage;
    found: Candidate[];
    similar: boolean;
    failed: boolean;
  } | null>(null);
  const [visible, setVisible] = useState(VISIBLE_FOUND);
  /** Растёт, когда официальный сайт добавил карты в список: поиск идёт заново */
  const [grown, setGrown] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const trimmed = query.trim();

  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);

  useEffect(() => {
    if (trimmed.length < 2) return;
    let stale = false;
    const timer = setTimeout(() => {
      searchByWords(trimmed, language).then(
        (answer) => !stale && setResult({ query: trimmed, language, ...answer, failed: false }),
        () => !stale && setResult({ query: trimmed, language, found: [], similar: false, failed: true }),
      );
    }, SEARCH_DELAY);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [trimmed, language, grown]);

  const current = result && result.query === trimmed && result.language === language && trimmed.length >= 2 ? result : null;
  const found = current?.found ?? [];
  const own = catalogFor(language).tcgdex;
  // Своего языка нет, есть чужие: так и сказать, а сайт издания предложить раньше них
  const foreign = own !== null && found.length > 0 && found.every((option) => option.lang !== own);
  // Карты новых сетов своего издания знает только сайт; у остальных языков туда идут, если ничего не нашлось
  const asked = useMemo(() => inEnglish(CATALOG_LANGUAGES.flatMap((lang) => atlasNow(lang) ?? []), trimmed), [trimmed, current]);
  const site = current ? askable(own && asiaRegionOf(own) ? [own] : found.length === 0 ? siteLangs(asked) : [], asked) : [];
  const shown = found.slice(0, visible);
  let status = 'Напиши хотя бы два знака';
  if (trimmed.length >= 2 && !current) status = 'Ищем…';
  else if (current?.failed) status = 'База не ответила. Проверь интернет и попробуй ещё раз.';
  else if (current && found.length === 0) status = 'Ничего не нашлось. Попробуй другое имя, номер или сет.';
  else if (foreign && language !== 'other') status = `На этом языке в списке такой карты нет. На других языках: ${countLabel(found.length, CARD_FORMS)}`;
  else if (current?.similar) status = `Точного совпадения нет, похожие: ${countLabel(found.length, CARD_FORMS)}`;
  else if (current) status = `Нашлось: ${countLabel(found.length, CARD_FORMS)}`;
  const siteSearch = site.length > 0 && <SiteSearch key={asked} langs={site} query={asked} onFound={() => setGrown((count) => count + 1)} />;
  const fieldId = `scan-search-${item.id}`;

  return (
    <div className={styles.search} role="search">
      <div className={styles.searchHead}>
        <label className={styles.choiceTitle} htmlFor={fieldId}>
          Найти в базе
        </label>
        {own && (
          <Select
            aria-label="Язык карты"
            className={styles.searchLanguage}
            variant="inline"
            value={own}
            options={LIST_LANGUAGES}
            onChange={(lang) => {
              setChosen(lang);
              setVisible(VISIBLE_FOUND);
            }}
          />
        )}
        {onClose && (
          <button type="button" className={styles.searchClose} aria-label="Закрыть поиск" onClick={onClose}>
            <CloseIcon size={14} stroke={2.4} />
          </button>
        )}
      </div>
      <input
        ref={field}
        id={fieldId}
        type="search"
        className={styles.searchField}
        value={query}
        placeholder={searchHint(language)}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => {
          setQuery(event.target.value);
          setVisible(VISIBLE_FOUND);
        }}
      />
      <p className={styles.small} role="status">
        {status}
      </p>
      {foreign && siteSearch}
      {shown.map((option) => (
        <OptionRow key={option.cardId} option={option} own={own} onChoose={() => onChoose(item.id, option)} />
      ))}
      {found.length > shown.length && (
        <button type="button" className={styles.moreOptions} onClick={() => setVisible((count) => count + MORE_FOUND)}>
          Показать ещё {Math.min(MORE_FOUND, found.length - shown.length)}
        </button>
      )}
      {!foreign && siteSearch}
      <button type="button" className={cx(styles.option, styles.optionPlain)} onClick={() => onAsPrinted(item.id)}>
        <span className={styles.optionText}>
          <span className={styles.optionName}>Добавить как напечатана</span>
          <span className={styles.small}>Если её нет в базе: обложкой станет фото, а цены может не быть</span>
        </span>
        <span className={styles.radio} aria-hidden="true" />
      </button>
    </div>
  );
}

export function Missing({
  item,
  onAdd,
  onRetry,
  onChoose,
}: {
  item: ScanItem;
  onAdd: (itemId: string) => void;
  onRetry: (itemId: string) => void;
  /** Карта, найденная своим поиском: «Найти в базе» есть, только если он передан */
  onChoose?: (itemId: string, candidate: Candidate) => void;
}) {
  const { detected } = item;
  const [searching, setSearching] = useState(false);
  let title = 'Эта карта не нашлась';
  let why = 'Возможно, имя или номер прочитаны неверно: найди карту сам по имени, номеру или сету. Самых новых сетов в базе может ещё не быть.';
  if (item.looking) {
    title = 'Ищем в других базах…';
    why = 'В списке карт её нет: возможно, сет совсем новый.';
  } else if (item.searchFailed) {
    title = 'База карт не ответила';
    why = 'Проверь интернет и поищи ещё раз.';
  }
  return (
    <section className={styles.missingWrap}>
      <div className={styles.missing}>
        <CardImage
          thumb={item.thumb}
          name={detected.name}
          number={detected.number ? numberText(detected.number, detected.total) : undefined}
          className={styles.missingImage}
        />
        <div className={styles.missingText}>
          <div className={styles.choiceTitle} role="status">
            {title}
          </div>
          <div className={styles.small}>
            Прочитано {readAs(item)}. {LANGUAGE_LABELS[detected.language].card}.
          </div>
          <div className={styles.small}>{why}</div>
          <div className={styles.small}>
            Её можно добавить и как есть: обложкой станет вырезка из фото, она хранится только в этом браузере, а цены может не
            быть.
          </div>
          {!searching && (
            <div className={styles.actions}>
              {onChoose && (
                <Button className={styles.inline} start={<SearchIcon size={16} stroke={2} />} onClick={() => setSearching(true)}>
                  Найти в базе
                </Button>
              )}
              {item.searchFailed && (
                <Button variant="link" onClick={() => onRetry(item.id)}>
                  Искать снова
                </Button>
              )}
              <Button variant={onChoose ? 'link' : 'primary'} className={onChoose ? undefined : styles.inline} onClick={() => onAdd(item.id)}>
                Добавить как есть
              </Button>
            </div>
          )}
        </div>
      </div>
      {onChoose && searching && (
        <CardSearch item={item} onChoose={onChoose} onAsPrinted={onAdd} onClose={() => setSearching(false)} />
      )}
    </section>
  );
}

function Progress({ photos, busy }: { photos: Photo[]; busy: boolean }) {
  const failed = photos.filter((photo) => photo.status === 'failed');
  const index = photos.findIndex((photo) => photo.status === 'reading' || photo.status === 'matching');
  return (
    <div className={styles.progress}>
      {busy && index >= 0 && (
        <p className={styles.muted}>
          {photos[index]!.status === 'reading' ? 'Читаем' : 'Ищем в базе'} фото {index + 1} из {photos.length}…
        </p>
      )}
      {failed.map((photo) => (
        <p key={photo.id} className={styles.small}>
          {photo.file.name}: {photo.message}
        </p>
      ))}
    </div>
  );
}
