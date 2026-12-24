import { SCAN_TCGPLAYER, type AtlasCardInput } from '@/lib/atlas/format';
import { emptyCard, isVariantName, kindName, numberOf, pad, spelled, typesOf } from '@/lib/atlas/input';
import { nameSimilarity } from '@/lib/matching';
import { productBaseName } from '@/lib/tcgplayer';

/** Карты TCGplayer из выгрузки TCGCSV: общее у сборки списков (scripts/atlas) и у пополнения в браузере (src/lib/atlas/refresh.ts). */
export type Product = {
  id: number;
  name: string;
  /** Номер и число после дроби — как напечатаны */
  number: string | null;
  total: string | null;
  hp: number | null;
  types: string[];
  stage: string | null;
  rarity: string | null;
  kind: string | null;
  attacks: string[];
  damages: string;
  retreat: number | null;
  image: boolean;
  text: string | null;
};
export type RawProduct = { productId: number; name: string; imageCount?: number; extendedData?: Array<{ name: string; value: string }> };

/** Имя атаки из «[1P] Hollow Dive (110)\r\n<br>…», «(RRRR) Fire Spin», «<strong>Hydro Pump</strong>» и «Psywave (20x) Does 20 damage…». */
function attackOf(value: string): { name: string; damage: string } {
  const head = value.split(/\r?\n|<br\s*\/?>/i)[0]!.replace(/<[^>]+>/g, '').replace(/’/g, "'").trim().replace(/^(?:\[[^\]]*\]\s*|\([^)]*\)\s*)+/, '');
  const [, name, damage] = /^(.+?)\s*\((\d+)[^)]*\)/.exec(head) ?? [];
  return { name: name ?? head.replace(/\s*\([^)]*\)$/, ''), damage: damage ?? '' };
}

/** Заготовка без картинки, попавшая не в свой сет: «Mew ex - 002/043» — из набора MA, а лежит и в M1L. */
const STRAY = 696171;

/** null — не карта: у запечатанных товаров нет ни номера, ни редкости. */
export function productFrom(raw: RawProduct): Product | null {
  if (raw.productId === STRAY) return null;
  const data = Object.fromEntries((raw.extendedData ?? []).map((item) => [item.name.replace(/\s+/g, ''), item.value]));
  if ((!data.Rarity && !data.Number && !data.CardType) || data.Rarity === 'Code Card') return null;
  const [number = '', total = ''] = (data.Number ?? '').split('/').map((part) => part.trim());
  const attacks = [1, 2, 3, 4].map((step) => data[`Attack${step}`]).filter(Boolean).map((value) => attackOf(value!));
  const kind = data.CardType ?? '';
  return {
    id: raw.productId, name: raw.name.trim(), number: number || null, total: total || null, hp: numberOf(data.HP), types: typesOf(kind.split(/[\s/;]/)),
    stage: data.Stage ?? null, rarity: data.Rarity && data.Rarity !== 'None' ? data.Rarity : null, kind: kind || null,
    // У энергий и тренеров там бывает и сам текст карты
    attacks: attacks.map((attack) => attack.name).filter((name) => name && name.length <= 40), damages: attacks.map((attack) => attack.damage).join(','),
    retreat: data.RetreatCost !== undefined ? Number(data.RetreatCost) || 0 : null, image: (raw.imageCount ?? 0) > 0, text: data.Description ?? data.CardText ?? null,
  };
}

const KINDS: Array<[RegExp, 'Trainer' | 'Energy', string]> = [
  [/supporter/i, 'Trainer', 'Supporter'], [/stadium/i, 'Trainer', 'Stadium'], [/tool/i, 'Trainer', 'Tool'], [/item/i, 'Trainer', 'Item'], [/trainer/i, 'Trainer', ''],
  [/special energy/i, 'Energy', 'Special'], [/energy/i, 'Energy', 'Normal'],
];
function productKind(product: Product): { category: AtlasCardInput['category']; kind: string | null } {
  if (product.hp) return { category: 'Pokemon', kind: kindName('Pokemon', product.stage) };
  const found = KINDS.find(([pattern]) => pattern.test(product.kind ?? ''));
  return found ? { category: found[1], kind: found[2] || null } : { category: null, kind: null };
}

/** Имя товара без номера и пометок издания: «Vibrava (Delta Species) - 010/024» → «Vibrava δ». */
export function productEnglish(product: Pick<Product, 'name'>): string {
  // Дважды: у «Pikachu - 42/146 (2014 Movie Promo)» номер стоит перед пометкой. Номер пишут и так: «Kyurem 43/113», «Mew ex - 151/165 [Staff]», «… - MEE 001»
  const base = spelled(productBaseName(productBaseName(product.name.replace(/\s*\[[^\]]{3,}\]/g, ''))))
    .replace(/\s*(?:-\s+)?\b(?:MEE )?\d+\/?\d*(?:\s*[&+]\s*\d+\/\d+)?(?:\s*-)?$/, (tail) => (/\/|MEE/.test(tail) ? '' : tail))
    .replace(/ - Jumbo Card$/, '')
    .replace(/ Prism Star$/, ' ◇')
    .replace(/ Star$/, ' ☆')
    .replace(/\bNidoran ([FM])\b/i, (_, sign: string) => `Nidoran${sign.toUpperCase() === 'F' ? '♀' : '♂'}`);
  return /delta species/i.test(product.name) && !base.includes('δ') ? `${base} δ` : base;
}

export const isVariantProduct = (product: Pick<Product, 'name'>): boolean => isVariantName(product.name);

/** Карта ли это товара, если номер у них один. */
export function isProductOf(card: Pick<AtlasCardInput, 'hp' | 'category' | 'english'>, product: Product): boolean {
  if (card.hp && product.hp) return card.hp === product.hp;
  // Тренера и энергию по имени не узнать: «Boss's Orders» — «Boss's Orders (Giovanni)», «Unit Energy GRW», а у новых японских перевод у каждой базы свой
  if (!card.hp && !product.hp && card.category !== 'Pokemon') return true;
  return !card.english || nameSimilarity(card.english, productEnglish(product)) >= 0.5;
}

/** Обычные печати с номером: их товары и становятся товарами карт. Полная подпись («… (Secret)») — после короткой. */
export const usualPrints = (products: readonly Product[]): Product[] =>
  products.filter((product) => product.number && !isVariantProduct(product)).sort((a, b) => a.name.length - b.name.length || a.id - b.id);

/** Сет и группа TCGplayer — одно и то же, если под общими номерами у них одни и те же карты. */
export function isGroupOf(products: readonly Product[], size: number, cardsAt: (product: Product) => ReadonlyArray<Pick<AtlasCardInput, 'hp' | 'category' | 'english'>>): boolean {
  const met = products.filter((product) => cardsAt(product).length > 0);
  return met.length >= Math.min(3, size) && met.filter((product) => cardsAt(product).some((card) => isProductOf(card, product))).length >= met.length * 0.7;
}

/** Товар говорит о карте то, чего не знают другие базы. */
export function fillFromProduct(card: AtlasCardInput, product: Product): void {
  card.product = product.id;
  card.english ??= productEnglish(product);
  card.hp ??= product.hp;
  if (card.types.length === 0 && product.hp) card.types = product.types;
  const kind = productKind(product);
  card.category ??= kind.category;
  card.kind ??= kind.kind;
  card.rarity ??= product.rarity;
  card.total ??= product.total;
  if (product.attacks.length > 0) card.attacksEnglish = product.attacks;
  if (product.image) card.scans |= SCAN_TCGPLAYER;
}

/** Товар, которого нет в других базах, — отдельной картой. */
export function productInput(product: Product, english = productEnglish(product)): AtlasCardInput {
  const card = emptyCard({ id: `tp:${product.id}`, source: 'tcgplayer', number: product.number ? pad(product.number) : '', name: english, english });
  fillFromProduct(card, product);
  return card;
}
