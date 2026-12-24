import type { Candidate } from '@/lib/matching';
import type { Photo, ScanItem } from '@/scan/useScan';

/** Сырые ответы модели по одному фото: первый проход и пачки второго (номера карт первого прохода). */
export type PhotoLog = {
  firstPass: string | null;
  secondPass: Array<{ cards: number[]; raw: string | null; error?: string }>;
  /** Ответы о метке первого издания */
  editions?: Array<{ card: string; raw: string }>;
};

/** Ответ модели как JSON, если он разбирается; иначе строкой — чтобы в отчёте было видно, что пришло. */
function rawJson(raw: string | null): unknown {
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

/** Вариант без картинок и цен: что нужно, чтобы повторить решение в тесте. */
function brief(candidate: Candidate, likeness: Record<string, number>) {
  return {
    cardId: candidate.cardId,
    name: candidate.name,
    englishName: candidate.englishName ?? null,
    setId: candidate.setId,
    setName: candidate.setName,
    localId: candidate.localId,
    total: candidate.total ?? null,
    lang: candidate.lang,
    source: candidate.source,
    score: candidate.score,
    chance: candidate.chance ?? false,
    hp: candidate.hp ?? null,
    types: candidate.types ?? null,
    weak: candidate.weak ?? false,
    statMismatch: candidate.statMismatch ?? false,
    typeMismatch: candidate.typeMismatch ?? false,
    attackMismatch: candidate.attackMismatch ?? false,
    attacks: candidate.attacks ?? null,
    byStats: candidate.byStats ?? false,
    approximate: candidate.approximate,
    likeness: likeness[candidate.cardId] ?? null,
  };
}

/**
 * Отчёт скана для разбора ошибок: по каждому фото оба прохода модели как есть, по каждой карте —
 * что прочитано, варианты со сходством с фото и решение. Без картинок (ни фото, ни вырезок,
 * ни обложек) и без ключа: только текст, который владелец может прислать, чтобы ошибка ушла в тесты.
 */
export function scanReport(photos: readonly Photo[], items: readonly ScanItem[], logs: Readonly<Record<string, PhotoLog>>, now = new Date()): string {
  return JSON.stringify(
    {
      kind: 'binder-scan-report',
      version: 1,
      at: now.toISOString(),
      photos: photos.map((photo, index) => {
        const log = logs[photo.id];
        return {
          photo: index + 1,
          status: photo.status,
          message: photo.message ?? null,
          firstPass: rawJson(log?.firstPass ?? null),
          secondPass: (log?.secondPass ?? []).map((batch) => ({
            cards: batch.cards.map((card) => card + 1),
            raw: rawJson(batch.raw),
            ...(batch.error ? { error: batch.error } : {}),
          })),
          editions: (log?.editions ?? []).map(({ card, raw }) => ({ card, raw: rawJson(raw) })),
          cards: items
            .filter((item) => item.photoId === photo.id)
            .map((item) => ({
              detected: item.detected,
              status: item.status,
              manual: item.manual,
              byLook: item.byLook,
              bestLook: item.bestLook,
              searchFailed: item.searchFailed,
              edition: item.edition ?? null,
              print: item.print ?? null,
              pick: item.pick ? brief(item.pick, item.likeness) : null,
              options: item.options.map((option) => brief(option, item.likeness)),
            })),
        };
      }),
    },
    null,
    2,
  );
}
