/**
 * Typo tolerance for the catalog search. Pure, no I/O: the caller supplies the
 * vocabulary (words the live catalog really uses) and gets corrected words back.
 */

/** Crude plural stem, enough for a catalogue of garment words (hoodies -> hoodie). */
export function searchStem(s: string): string {
  return s.toLowerCase().replace(/s$/, "");
}

export function searchTokens(s: string): string[] {
  return s.split(/[^a-z0-9]+/i).filter(Boolean).map(searchStem);
}

/**
 * Misspellings too short, or too far off, for the distance check to catch, plus
 * words people run together. Keys are STEMMED (no trailing s).
 */
const COMMON_TYPOS: Record<string, string> = {
  // shirts
  tshirt: "shirt", teeshirt: "shirt", tshrit: "shirt", tshit: "shirt", tshirst: "shirt",
  tshrt: "shirt", shrt: "shirt", shrit: "shirt", shit: "shirt", sihrt: "shirt",
  // hoodies
  hoody: "hoodie", hoddy: "hoodie", hudie: "hoodie", hoodi: "hoodie", hodie: "hoodie",
  hody: "hoodie", hoddie: "hoodie", hoode: "hoodie", hooide: "hoodie", huddie: "hoodie",
  huddy: "hoodie", ziphoodie: "zip hoodie", pullver: "pullover",
  // sweatshirts
  sweter: "sweater", swetter: "sweater", sweatter: "sweater", sweather: "sweater",
  swetshirt: "sweatshirt", sweetshirt: "sweatshirt", sweatshit: "sweatshirt",
  crewnec: "crewneck", crewnek: "crewneck", crunec: "crewneck", crewneckk: "crewneck",
  quaterzip: "quarter zip", quarterzip: "quarter zip", zipup: "zip", fullzip: "full zip",
  // headwear
  toqe: "toque", tuque: "toque", touque: "toque", tuke: "toque", took: "toque", toke: "toque", toq: "toque",
  beany: "beanie", beenie: "beanie", benie: "beanie", beani: "beanie", bennie: "beanie",
  hta: "hat", aht: "hat", haat: "hat", hatt: "hat", ballcap: "cap", capp: "cap",
  snapbak: "snapback", snappback: "snapback", dadhat: "dad hat", truckerhat: "trucker hat",
  // bags
  toat: "tote", totebag: "tote bag", totbag: "tote bag", bagg: "bag", bga: "bag",
  // cuts
  longsleeve: "long sleeve", longsleve: "long sleeve", shortsleeve: "short sleeve",
  shortsleve: "short sleeve", sleve: "sleeve", slevee: "sleeve", tanktop: "tank top",
  vneck: "v neck",
  // brands
  guildan: "gildan", gilden: "gildan", bellacanvas: "bella canvas", nextlevel: "next level",
  comfortcolor: "comfort color", comfortcolour: "comfort color", colour: "color",
  underarmor: "under armour", underarmour: "under armour", armor: "armour",
};

/** Edit distance where a swap of two neighbouring letters counts as one slip. */
function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

/** One stemmed token in, the word (or words) it most likely meant out. */
function correctToken(token: string, vocab: string[]): string[] {
  // A real word, or one still being typed ("hood"), is left alone.
  if (vocab.some((v) => v === token || (token.length >= 2 && v.startsWith(token)))) return [token];
  if (Object.hasOwn(COMMON_TYPOS, token)) return COMMON_TYPOS[token].split(" ");
  // Short words have too many neighbours to guess at; numbers are exact.
  if (token.length < 4 || /\d/.test(token)) return [token];

  const max = token.length >= 6 ? 2 : 1;
  let best: string | null = null;
  let bestScore = Infinity;
  for (const v of vocab) {
    if (v.length < 3) continue;
    const sameStart = v[0] === token[0];
    const whole = editDistance(token, v);
    // Two slips AND a different first letter is a different word.
    if (whole <= max && (whole < 2 || sameStart)) {
      const score = whole + (sameStart ? 0 : 0.25);
      if (score < bestScore) [best, bestScore] = [v, score];
    }
    // A typo in a word that is not finished yet ("sweeats" for "sweatshirt").
    if (token.length >= 5 && sameStart && v.length > token.length && editDistance(token, v.slice(0, token.length)) <= 1) {
      if (1.5 < bestScore) [best, bestScore] = [v, 1.5];
    }
  }
  return [best ?? token];
}

export function correctSearchTokens(tokens: string[], vocab: Iterable<string>): string[] {
  const words = [...new Set(vocab)];
  return tokens.flatMap((t) => correctToken(t, words));
}
