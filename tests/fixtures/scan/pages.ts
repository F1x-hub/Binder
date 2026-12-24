import type { DetectedCard } from '@/lib/matching';
import type { RereadLog } from '@/lib/deepseek';

/**
 * «Золотой» набор: две страницы биндера владельца 3 × 3 (`.output/scan-photos/page-*.jpg`) и настоящие
 * ответы DeepSeek на них со стенда `.output/stand-real` (22 ноября 2026, по два прогона на страницу).
 * Карты сверены со сканами: コダック — M2a 199 (AR), а не SV2a 175; Bulbasaur, Charmander и Squirtle
 * с логотипом 30th — промо MEP 037–039.
 */
export type CellExpect = {
  label: string;
  mode: 'card' | 'printed' | 'back';
  /** Как модель может назвать карту (напечатанное имя) */
  names?: string[];
  hp?: number;
  /** Номер покемона в покедексе: по нему печати находятся и при искажённом имени («かがやくりゅーどん») */
  dexId?: number;
  accept?: string[];
  /** У верной печати должна быть обложка (у колоды «封印!サーナイトex» — от магазинов SNKRDUNK или Hareruya2) */
  cover?: boolean;
};

export const PAGES: Record<'walking-wake' | 'trapinch' | '30th', CellExpect[][]> = {
  // Две китайские карты для КНР из набора 30-летия (фото владельца 22 декабря 2026): номер «028/30th-P»
  // мелкий, второй проход читал его как «030/044 CSV1C» и «030/190 CS6bC», и карта не находилась совсем
  '30th': [
    [
      { label: '太阳伊布ex 028/30th-P', mode: 'card', names: ['太阳伊布ex'], hp: 260, dexId: 196, accept: ['30thSCZSLH-028'] },
      { label: '月亮伊布ex 029/30th-P', mode: 'card', names: ['月亮伊布ex'], hp: 270, dexId: 197, accept: ['30thSCZSLH-029'] },
    ],
  ],
  'walking-wake': [
    [
      { label: 'Walking Wake ex TEF 215', mode: 'card', names: ['Walking Wake ex'], hp: 220, dexId: 1009, accept: ['sv05-215'] },
      { label: 'かがやくリザードン S12a 015', mode: 'card', names: ['かがやくリザードン'], hp: 160, dexId: 6, accept: ['S12a-015'] },
      { label: 'ゾロア SV6a 072', mode: 'card', names: ['ゾロア'], hp: 70, dexId: 570, accept: ['SV6a-072'] },
    ],
    [
      { label: 'Bulbasaur MEP 037', mode: 'card', names: ['Bulbasaur'], hp: 80, dexId: 1, accept: ['mep-037'] },
      { label: 'Charmander MEP 038', mode: 'card', names: ['Charmander'], hp: 80, dexId: 4, accept: ['mep-038'] },
      { label: 'Squirtle MEP 039', mode: 'card', names: ['Squirtle'], hp: 80, dexId: 7, accept: ['mep-039'] },
    ],
    [
      { label: 'Sawsbuck TEF 166', mode: 'card', names: ['Sawsbuck'], hp: 130, dexId: 586, accept: ['sv05-166'] },
      { label: 'рубашка', mode: 'back' },
      { label: 'コダック M2a 199', mode: 'card', names: ['コダック'], hp: 70, dexId: 54, accept: ['M2a-199'] },
    ],
  ],
  trapinch: [
    [
      { label: 'Trapinch Secret Wonders 115', mode: 'card', names: ['Trapinch'], hp: 50, dexId: 328, accept: ['dp3-115'] },
      { label: 'ビブラーバ まぼろしの森 065', mode: 'card', names: ['ビブラーバ'], hp: 80, dexId: 329, accept: ['PCG5-065'] },
      // Нет в TCGdex; TCGplayer 612915 — Flygon Constructed Starter Deck 011/019 (すなのまもり / エアスラッシュ 60, сверено с обложкой)
      { label: 'フライゴン Flygon Constructed Starter Deck 011/019', mode: 'card', names: ['フライゴン'], hp: 100, dexId: 330, accept: ['tp:612915'] },
    ],
    [
      // かじる / あなをほる: колода «Imprison! Gardevoir ex» 009/024 (Bulbapedia: = EX Dragon Frontiers 68),
      // TCGplayer 611291, обложки у него нет. Не PCG9-035 (クイックバインド) и не PCG7-001
      { label: 'ナックラー δ Imprison! Gardevoir ex 009/024', mode: 'card', names: ['ナックラー'], hp: 40, dexId: 328, accept: ['tp:611291'], cover: true },
      // かみつく / ソニックノイズ: та же колода, 010/024 (Bulbapedia: = EX Dragon Frontiers 42), TCGplayer 611292. Не PCG9-036
      { label: 'ビブラーバ δ Imprison! Gardevoir ex 010/024', mode: 'card', names: ['ビブラーバ'], hp: 70, dexId: 329, accept: ['tp:611292'], cover: true },
      // Голо, すなじごく / りゅうのいぶき: промо 033/ADV-P, TCGplayer 613602 (032/ADV-P — та же без голо)
      { label: 'フライゴン промо 033/ADV-P', mode: 'card', names: ['フライゴン'], hp: 120, dexId: 330, accept: ['tp:613602'] },
    ],
    [
      // クイックバインド, Yukiko Baba — PCG9-035 (сверено с обложкой TCGplayer)
      { label: 'ナックラー δ PCG9 035', mode: 'card', names: ['ナックラー'], hp: 40, dexId: 328, accept: ['PCG9-035'] },
      { label: 'ビブラーバ SV7a 071', mode: 'card', names: ['ビブラーバ'], hp: 90, dexId: 329, accept: ['SV7a-071'] },
      { label: 'フライゴン M2 088', mode: 'card', names: ['フライゴン'], hp: 150, dexId: 330, accept: ['M2-088'] },
    ],
  ],
};

export type ScanFixture = { page: keyof typeof PAGES; run: string; firstPass: string; secondPass: RereadLog[] };

/** Все записанные прогоны: каждый новый JSON в этой папке попадает в набор сам. */
export const FIXTURES = Object.values(import.meta.glob('./*-run*.json', { eager: true, import: 'default' })) as ScanFixture[];

/** Клетка страницы по центру рамки: строки и столбцы — группы центров с разрывом больше половины карты. */
export function pageCells(cards: DetectedCard[]): Array<[number, number] | null> {
  const boxes = cards.map((card) => card.box);
  const known = boxes.filter((box): box is NonNullable<typeof box> => box !== null);
  if (known.length === 0) return cards.map(() => null);
  const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
  const width = median(known.map((box) => box[2]));
  const height = median(known.map((box) => box[3]));
  const groups = (values: number[], gap: number) => {
    const sorted = [...new Set(values)].sort((a, b) => a - b);
    const starts: number[] = [];
    for (const value of sorted) if (starts.length === 0 || value - starts[starts.length - 1]! > gap) starts.push(value);
    return (value: number) => starts.filter((start) => value >= start - 1e-9).length - 1;
  };
  const row = groups(known.map((box) => box[1] + box[3] / 2), height / 2);
  const col = groups(known.map((box) => box[0] + box[2] / 2), width / 2);
  return boxes.map((box) => (box ? [row(box[1] + box[3] / 2), col(box[0] + box[2] / 2)] : null));
}

/** Карта в клетке страницы: по центру её рамки. */
export function cardAt(cards: DetectedCard[], row: number, col: number): DetectedCard | null {
  const cells = pageCells(cards);
  const index = cells.findIndex((cell) => cell !== null && cell[0] === row && cell[1] === col);
  return index >= 0 ? cards[index]! : null;
}
