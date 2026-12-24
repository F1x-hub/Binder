import { collection, documentId, getDocsFromServer, query, where, type DocumentData, type Firestore } from 'firebase/firestore';

/**
 * Документы общего кэша цен клуба, prices/{id}: по одному на сет. Свой альбом, альбомы друзей и колоды
 * спрашивают одни и те же сеты, поэтому документ читается раз в десять минут на вкладку. А спрошенные почти
 * одновременно уходят одним запросом: чтения по одному Firestore ставит в очередь, и каждое ждёт предыдущих.
 */
const FRESH = 10 * 60 * 1000;
/** Больше значений в одном условии Firestore не принимает. */
const IN_ONE_QUERY = 30;
/** Столько запрос ждёт попутчиков: сеты одного альбома спрашиваются друг за другом. */
const GATHER = 15;

type Read = (ids: string[]) => Promise<ReadonlyMap<string, DocumentData>>;

/** Чтение документов пачками: read получает до 30 ID и отвечает теми, что есть. */
export function docReader(read: Read, now: () => number = Date.now) {
  const known = new Map<string, { at: number; doc: Promise<DocumentData | undefined> }>();
  let waiting: Array<{ id: string; resolve: (doc: DocumentData | undefined) => void; reject: (reason: unknown) => void }> = [];

  function send() {
    const all = waiting;
    waiting = [];
    for (let from = 0; from < all.length; from += IN_ONE_QUERY) {
      const part = all.slice(from, from + IN_ONE_QUERY);
      read(part.map(({ id }) => id)).then(
        (docs) => part.forEach(({ id, resolve }) => resolve(docs.get(id))),
        (error: unknown) => part.forEach(({ reject }) => reject(error)),
      );
    }
  }

  /** Документ по ID; undefined — такого нет. */
  return (id: string): Promise<DocumentData | undefined> => {
    const before = known.get(id);
    if (before && now() - before.at < FRESH) return before.doc;
    const doc = new Promise<DocumentData | undefined>((resolve, reject) => {
      if (waiting.push({ id, resolve, reject }) === 1) setTimeout(send, GATHER);
    });
    known.set(id, { at: now(), doc });
    // Не ответили — в следующий раз спросим снова
    doc.catch(() => known.delete(id));
    return doc;
  };
}

const readers = new WeakMap<Firestore, (id: string) => Promise<DocumentData | undefined>>();

/** Документ цен сета prices/{id}: чужие и свои альбомы на одной вкладке читают его один раз. */
export function priceDoc(db: Firestore, id: string): Promise<DocumentData | undefined> {
  let reader = readers.get(db);
  if (!reader) {
    reader = docReader(async (ids) => {
      const found = await getDocsFromServer(query(collection(db, 'prices'), where(documentId(), 'in', ids)));
      return new Map(found.docs.map((item) => [item.id, item.data()]));
    });
    readers.set(db, reader);
  }
  return reader(id);
}
