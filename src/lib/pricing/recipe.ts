/**
 * How Julian prices a piece, and the only place customer prices come from:
 *
 *   price per piece = blank x markup
 *                   + one-time setup / pieces
 *                   + printing, per print, cheaper as the order grows
 *                   + shipping, built in
 *
 * The shop's numbers live in the `settings` table under "pricing_recipe" and
 * are edited on Admin, Pricing. A product brings its blank cost (by colour and
 * size) and, only if Julian says so, its own version of some of the numbers.
 * Both sit in products.pricing_rules. A number a product doesn't override keeps
 * following the shop.
 *
 * The customer always sees one number per piece. Setup is a part of that
 * number, never a separate line, so nothing else may charge it again.
 *
 * Pure module: the admin page, the designer and the server share it.
 */
import { roundCents } from "@/lib/money";
import type { QuoteDecoration } from "@/lib/db/rows";

export const PRICING_RECIPE_SETTINGS_KEY = "pricing_recipe";

/** In the order customers see them; the first one a product offers is its default. */
export const DECORATIONS: QuoteDecoration[] = ["screen", "dtf", "embroidery"];

export const DECORATION_LABEL: Record<QuoteDecoration, string> = {
  screen: "Screen print",
  dtf: "DTF",
  embroidery: "Embroidery",
};

/** "From this many pieces, printing costs this much each." */
export interface PrintingRow {
  minQty: number;
  price: number;
}

export interface DecorationRecipe {
  /** One-time cost: per colour on screen prints, per print on everything else. Null = not set yet. */
  setup: number | null;
  printing: PrintingRow[];
}

export interface PricingRecipe {
  markupPct: number;
  shippingPerPiece: number;
  decorations: Record<QuoteDecoration, DecorationRecipe>;
}

export const DEFAULT_PRICING_RECIPE: PricingRecipe = {
  markupPct: 50,
  shippingPerPiece: 3,
  decorations: {
    // Julian's own numbers (Nov 2026).
    screen: {
      setup: 30,
      printing: [
        { minQty: 1, price: 50 },
        { minQty: 2, price: 30 },
        { minQty: 10, price: 20 },
        { minQty: 20, price: 12 },
        { minQty: 50, price: 9 },
        { minQty: 100, price: 6 },
      ],
    },
    // Waiting on Julian. A decoration with no numbers is simply not offered.
    dtf: { setup: null, printing: [] },
    // Worked back from the embroidery price list these numbers replaced, so
    // embroidery stayed within a dollar or two of what it cost before.
    embroidery: {
      setup: 95,
      printing: [
        { minQty: 1, price: 6 },
        { minQty: 50, price: 5.5 },
        { minQty: 100, price: 5 },
        { minQty: 500, price: 4 },
      ],
    },
  },
};

/* ------------------------------ reading settings ------------------------------ */

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

function cleanRows(raw: unknown): PrintingRow[] {
  if (!Array.isArray(raw)) return [];
  const byQty = new Map<number, number>();
  for (const r of raw as Partial<PrintingRow>[]) {
    if (!isNum(r?.minQty) || !isNum(r?.price)) continue;
    const minQty = Math.round(r.minQty);
    if (minQty >= 1) byQty.set(minQty, roundCents(r.price));
  }
  return [...byQty].map(([minQty, price]) => ({ minQty, price })).sort((a, b) => a.minQty - b.minQty);
}

/** A stored recipe, repaired. Nothing stored = the defaults. */
export function mergePricingRecipe(raw: unknown): PricingRecipe {
  if (!raw || typeof raw !== "object") return DEFAULT_PRICING_RECIPE;
  const v = raw as Partial<PricingRecipe>;
  const decorations = {} as PricingRecipe["decorations"];
  for (const d of DECORATIONS) {
    const r = v.decorations?.[d];
    decorations[d] = {
      setup: isNum(r?.setup) ? roundCents(r.setup) : null,
      printing: cleanRows(r?.printing),
    };
  }
  return {
    markupPct: isNum(v.markupPct) ? v.markupPct : DEFAULT_PRICING_RECIPE.markupPct,
    shippingPerPiece: isNum(v.shippingPerPiece)
      ? roundCents(v.shippingPerPiece)
      : DEFAULT_PRICING_RECIPE.shippingPerPiece,
    decorations,
  };
}

/** A decoration can be sold once it has a setup cost and at least one printing price. */
export function isDecorationPriced(r: DecorationRecipe | undefined): boolean {
  return !!r && r.setup !== null && r.printing.length > 0;
}

/**
 * Map a decoration_methods slug onto the recipe. Methods the recipe has no
 * place for (vinyl) return null and are never offered to customers.
 */
export function decorationForMethodSlug(slug: string | null | undefined): QuoteDecoration | null {
  if (slug === "screenprint") return "screen";
  if (slug === "dtf") return "dtf";
  if (slug === "embroidery") return "embroidery";
  return null;
}

/* ------------------------------- product prices ------------------------------- */

/**
 * One product's prices: its blank run through the recipe. This is what reaches
 * the browser, so it carries the marked-up garment and never the blank cost.
 */
export interface ProductPricing {
  /** Garment after markup, per piece: a regular size in most colours. */
  garment: number;
  /** Garment after markup where the colour or size changes it. Absent = one price. */
  garments?: GarmentPrices[];
  shipping: number;
  /** Decorations this product can be sold with, default first. Never empty. */
  decorations: QuoteDecoration[];
  rates: Partial<Record<QuoteDecoration, { setup: number; printing: PrintingRow[] }>>;
}

/** Colours that share a price, what a regular size costs in them, and the sizes that differ. */
export interface GarmentPrices {
  colours: string[];
  regular: number;
  sizes: Record<string, number>;
}

/** What the supplier charges for a blank, same shape as the customer side. */
export type BlankCosts = GarmentPrices[];

/** One product's own numbers. Anything missing follows the shop. */
export interface OwnPricing {
  markupPct?: number;
  /** Dollars per piece on top, or off when negative. */
  extra?: number;
  shippingPerPiece?: number;
  decorations?: Partial<Record<QuoteDecoration, { setup?: number; printing?: PrintingRow[] }>>;
}

/** The parts of products.pricing_rules that set prices. */
export interface ProductPriceRules {
  costs: BlankCosts;
  own: OwnPricing | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Own numbers, repaired. Null when nothing is left that differs from the shop. */
export function cleanOwnPricing(raw: unknown): OwnPricing | null {
  if (!isObj(raw)) return null;
  const own: OwnPricing = {};
  if (isNum(raw.markupPct)) own.markupPct = raw.markupPct;
  if (isNum(raw.shippingPerPiece)) own.shippingPerPiece = roundCents(raw.shippingPerPiece);
  // The one number that may be negative: money off this product.
  if (typeof raw.extra === "number" && Number.isFinite(raw.extra) && roundCents(raw.extra) !== 0)
    own.extra = roundCents(raw.extra);
  const decorations: NonNullable<OwnPricing["decorations"]> = {};
  for (const d of DECORATIONS) {
    const r = isObj(raw.decorations) ? raw.decorations[d] : null;
    if (!isObj(r)) continue;
    const printing = cleanRows(r.printing);
    const next = {
      ...(isNum(r.setup) ? { setup: roundCents(r.setup) } : {}),
      ...(printing.length ? { printing } : {}),
    };
    if (Object.keys(next).length) decorations[d] = next;
  }
  if (Object.keys(decorations).length) own.decorations = decorations;
  return Object.keys(own).length ? own : null;
}

/** Read products.pricing_rules. Old keys in there are ignored. */
export function parsePriceRules(raw: unknown): ProductPriceRules {
  const v = isObj(raw) ? raw : {};
  const costs = (Array.isArray(v.costs) ? v.costs : []).flatMap((r): BlankCosts => {
    if (!isObj(r) || !Array.isArray(r.colours) || !isNum(r.regular) || r.regular <= 0) return [];
    const sizes = Object.fromEntries(
      Object.entries(isObj(r.sizes) ? r.sizes : {}).filter((e): e is [string, number] => isNum(e[1]) && e[1] > 0),
    );
    return [{ colours: r.colours.map(String), regular: r.regular, sizes }];
  });
  return { costs, own: cleanOwnPricing(v.own) };
}

/** The shop's numbers with this product's own on top. */
export function applyOwnPricing(recipe: PricingRecipe, own: OwnPricing | null): PricingRecipe {
  if (!own) return recipe;
  const decorations = {} as PricingRecipe["decorations"];
  for (const d of DECORATIONS) {
    decorations[d] = {
      setup: own.decorations?.[d]?.setup ?? recipe.decorations[d].setup,
      printing: own.decorations?.[d]?.printing ?? recipe.decorations[d].printing,
    };
  }
  return {
    markupPct: own.markupPct ?? recipe.markupPct,
    shippingPerPiece: own.shippingPerPiece ?? recipe.shippingPerPiece,
    decorations,
  };
}

/** Only what differs from the shop, so every other number keeps following it. */
export function ownPricingFrom(recipe: PricingRecipe, edited: PricingRecipe, extra: number): OwnPricing | null {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const decorations: NonNullable<OwnPricing["decorations"]> = {};
  for (const d of DECORATIONS) {
    const [shop, mine] = [recipe.decorations[d], edited.decorations[d]];
    decorations[d] = {
      ...(mine.setup !== null && mine.setup !== shop.setup ? { setup: mine.setup } : {}),
      ...(mine.printing.length && !same(mine.printing, shop.printing) ? { printing: mine.printing } : {}),
    };
  }
  return cleanOwnPricing({
    ...(edited.markupPct !== recipe.markupPct ? { markupPct: edited.markupPct } : {}),
    ...(edited.shippingPerPiece !== recipe.shippingPerPiece ? { shippingPerPiece: edited.shippingPerPiece } : {}),
    extra,
    decorations,
  });
}

/** The columns a product is priced from. */
export interface PriceSource {
  wholesale_cost: number | null;
  pricing_rules: unknown;
}

/** What a regular blank costs in most colours. */
export function regularBlankCost(product: PriceSource): number {
  return parsePriceRules(product.pricing_rules).costs[0]?.regular ?? product.wholesale_cost ?? 0;
}

/**
 * Price a product, or null when it can't be sold: no blank cost, or none of
 * the decorations it allows has numbers yet.
 */
export function productPricing(
  product: PriceSource,
  shopRecipe: PricingRecipe,
  /** Decorations the product allows; omit to allow all of them. */
  allowed?: QuoteDecoration[],
): ProductPricing | null {
  const { costs, own } = parsePriceRules(product.pricing_rules);
  const blankCost = costs[0]?.regular ?? product.wholesale_cost;
  if (!blankCost || !(blankCost > 0)) return null;
  const recipe = applyOwnPricing(shopRecipe, own);
  const decorations = DECORATIONS.filter(
    (d) => isDecorationPriced(recipe.decorations[d]) && (!allowed || allowed.includes(d)),
  );
  if (decorations.length === 0) return null;
  const rates: ProductPricing["rates"] = {};
  for (const d of decorations) {
    const r = recipe.decorations[d];
    rates[d] = { setup: r.setup ?? 0, printing: r.printing };
  }
  const sell = (cost: number) =>
    Math.max(0, roundCents(cost * (1 + recipe.markupPct / 100) + (own?.extra ?? 0)));
  const varies = costs.length > 1 || costs.some((c) => Object.keys(c.sizes).length > 0);
  return {
    garment: sell(blankCost),
    ...(varies
      ? {
          garments: costs.map((c) => ({
            colours: c.colours,
            regular: sell(c.regular),
            sizes: Object.fromEntries(Object.entries(c.sizes).map(([s, cost]) => [s, sell(cost)])),
          })),
        }
      : {}),
    shipping: recipe.shippingPerPiece,
    decorations,
    rates,
  };
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The garment's price in one colour and size. Unknown ones count as regular. */
export function garmentPrice(pricing: ProductPricing, colour?: string | null, size?: string | null): number {
  const group = colour ? pricing.garments?.find((g) => g.colours.some((c) => sameName(c, colour))) : undefined;
  const from = group ?? pricing.garments?.[0];
  if (!from) return pricing.garment;
  const bySize = size ? Object.entries(from.sizes).find(([s]) => sameName(s, size)) : undefined;
  return bySize ? bySize[1] : from.regular;
}

/** What a size adds to the regular price of that colour, e.g. 3.05 for a 2XL. */
export function sizeExtra(pricing: ProductPricing | null, colour: string | null | undefined, size: string): number {
  if (!pricing) return 0;
  return roundCents(garmentPrice(pricing, colour, size) - garmentPrice(pricing, colour));
}

/* --------------------------------- job prices --------------------------------- */

/** One print on the garment: its own colour count, and its own technique. */
export interface QuotePrint {
  /** Ink colours in THIS print. Only screen prints are charged by colour. */
  colours: number;
  /** Defaults to the job's decoration. */
  decoration?: QuoteDecoration;
}

/** Pieces of one size in one colour. */
export interface Pieces {
  colour?: string | null;
  size?: string | null;
  qty: number;
}

export interface JobInput {
  /** The whole job, which is what the quantity breaks look at. */
  qty: number;
  /**
   * What is being priced, by colour and size. The price is the average over
   * these, so quantity times price holds. Omit for a regular size.
   */
  pieces?: Pieces[];
  prints: QuotePrint[];
  /** Technique for prints that don't name their own. */
  decoration: QuoteDecoration;
}

export interface JobPrice {
  /** Everything, per piece, in whole cents. */
  perUnit: number;
  total: number;
  /** The four ingredients, per piece, unrounded. */
  parts: { garment: number; setup: number; printing: number; shipping: number };
  /** One-time setup for the whole job, before it is split across the pieces. */
  setupTotal: number;
  /** Screens to burn (screen prints only). */
  screens: number;
  /** What each print adds per piece, in the order given. */
  prints: { decoration: QuoteDecoration; setup: number; printing: number }[];
}

/** The row with the highest quantity at or below the order size wins. */
export function printingPriceAt(rows: PrintingRow[], qty: number): number {
  let price = rows[0]?.price ?? 0;
  for (const r of rows) {
    if (qty >= r.minQty) price = r.price;
    else break;
  }
  return price;
}

/** The technique a print is charged as, narrowed to what the product is priced for. */
function techniqueFor(pricing: ProductPricing, wanted: QuoteDecoration | undefined, fallback: QuoteDecoration) {
  if (wanted && pricing.rates[wanted]) return wanted;
  return pricing.rates[fallback] ? fallback : pricing.decorations[0];
}

/** Garment price per piece over a mix of colours and sizes. */
function averageGarment(pricing: ProductPricing, pieces: Pieces[] | undefined): number {
  if (!pieces?.length) return pricing.garment;
  const counted = pieces.filter((p) => p.qty > 0);
  // Nothing entered yet: a regular size in the colour they are looking at.
  if (!counted.length) return garmentPrice(pricing, pieces[0].colour);
  const qty = counted.reduce((n, p) => n + p.qty, 0);
  return counted.reduce((sum, p) => sum + garmentPrice(pricing, p.colour, p.size) * p.qty, 0) / qty;
}

/** One colour's size run as pieces to price. */
export function piecesFromSizes(colour: string | null | undefined, sizes: Record<string, number>): Pieces[] {
  const rows = Object.entries(sizes).map(([size, qty]) => ({ colour, size, qty: Number(qty) || 0 }));
  return rows.length ? rows : [{ colour, qty: 0 }];
}

/**
 * Price a job. Each print pays its own setup and its own printing, so a
 * 1 colour front with a 3 colour back is four screens and two printing charges.
 */
export function priceJob(pricing: ProductPricing, input: JobInput): JobPrice {
  const qty = Math.max(1, Math.round(input.qty) || 1);
  // No art placed yet: quote the simplest print rather than a bare garment.
  const wanted = input.prints.length > 0 ? input.prints : [{ colours: 1 }];

  let screens = 0;
  let setupTotal = 0;
  let printing = 0;
  const prints = wanted.map((p: QuotePrint) => {
    const decoration = techniqueFor(pricing, p.decoration, input.decoration);
    const rate = pricing.rates[decoration]!;
    const colours = Math.max(1, Math.round(p.colours) || 1);
    if (decoration === "screen") screens += colours;
    const printSetup = rate.setup * (decoration === "screen" ? colours : 1);
    const printRun = printingPriceAt(rate.printing, qty);
    setupTotal += printSetup;
    printing += printRun;
    return { decoration, setup: printSetup / qty, printing: printRun };
  });

  const parts = {
    garment: averageGarment(pricing, input.pieces),
    setup: setupTotal / qty,
    printing,
    shipping: pricing.shipping,
  };
  const perUnit = roundCents(parts.garment + parts.setup + parts.printing + parts.shipping);
  return { perUnit, total: roundCents(perUnit * qty), parts, setupTotal, screens, prints };
}
