/**
 * Редкость карты одним словом на все базы. Азиатские базы пишут знак с карты кодом («SR», «rare_r_c», «(빛)»), TCGplayer — своим
 * именем («Kagayaku», «Shiny Secret Rare»), TCGdex — английским («Illustration rare»). У английских карт слова свои, их это не касается.
 */
const MARKS: Record<string, string> = {
  c: 'Common', u: 'Uncommon', r: 'Rare', rr: 'Double Rare', rrr: 'Triple Rare', sr: 'Super Rare', hr: 'Hyper Rare', ur: 'Ultra Rare', ar: 'Art Rare', sar: 'Special Art Rare',
  s: 'Shiny Rare', ssr: 'Shiny Super Rare', chr: 'Character Rare', csr: 'Character Super Rare', mur: 'Mega Ultra Rare', ma: 'Mega Attack Rare', bwr: 'Black White Rare', fur: 'Futuristic Rare',
  rgb: 'RGB Rare', ace: 'ACE SPEC Rare', a: 'Amazing Rare', k: 'Radiant Rare', pr: 'Prism Rare', tr: 'Trainer Rare', h: 'Rare Holo', promo: 'Promo',
  '●': 'Common', '◆': 'Uncommon', '★': 'Rare', '★h': 'Rare Holo',
  // Японская база: «S» и «SS» старых сетов — LV.X, Prime и LEGEND, а у блестящих карт — «S_2»
  rare_s: 'Super Rare', rare_ss: 'Super Rare', rare_s_2: 'Shiny Rare', prismstar: 'Prism Rare', hikaru: 'Rare Shining', '(빛)': 'Rare Shining',
  // TCGplayer
  'holo rare': 'Rare Holo', 'super rare holo': 'Super Rare', 'rare holo lv.x': 'Super Rare', 'rare holo legend': 'Super Rare', shining: 'Rare Shining', kagayaku: 'Radiant Rare',
  'ace rare': 'ACE SPEC Rare', 'shiny secret rare': 'Shiny Super Rare', 'ultra-rare common': 'Common', 'ultra-rare uncommon': 'Uncommon',
  // TCGdex
  'illustration rare': 'Art Rare', 'special illustration rare': 'Special Art Rare', 'shiny ultra rare': 'Shiny Super Rare', 'mega hyper rare': 'Mega Ultra Rare', 'character holo rare': 'Character Rare',
};
const NAMES = new Map(Object.values(MARKS).map((name) => [name.toLowerCase(), name]));

/** «SR», «rare_sr_c» и «Super rare» → «Super Rare»; у голо и обычной печати знак один. null — знак незнаком. */
export function rarityOf(value: string | null | undefined): string | null {
  const code = (value ?? '').trim().toLowerCase();
  return MARKS[code] ?? NAMES.get(code) ?? MARKS[code.replace(/^rare_/, '').replace(/_c$|_?2$/, '')] ?? null;
}
