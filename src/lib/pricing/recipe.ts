/**
 * How Julian prices a piece, and the only place customer prices come from:
 *
 *   price per piece = blank x markup
 *                   + one-time setup / pieces
 *                   + printing, per print, cheaper as the order grows
 *                   + shipping, built in
 *
 * The numbers live in the `settings` table under "pricing_recipe" and are
 * edited on Admin, Pricing. A product only brings its blank cost, so there is
 * nothing to keep in step: change the recipe and every product follows.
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
  /** Garment after markup, per piece. */
  garment: number;
  shipping: number;
  /** Decorations this product can be sold with, default first. Never empty. */
  decorations: QuoteDecoration[];
  rates: Partial<Record<QuoteDecoration, { setup: number; printing: PrintingRow[] }>>;
}

/**
 * Price a product, or null when it can't be sold: no blank cost, or none of
 * the decorations it allows has numbers yet.
 */
export function productPricing(
  blankCost: number | null | undefined,
  recipe: PricingRecipe,
  /** Decorations the product allows; omit to allow all of them. */
  allowed?: QuoteDecoration[],
): ProductPricing | null {
  if (!blankCost || !(blankCost > 0)) return null;
  const decorations = DECORATIONS.filter(
    (d) => isDecorationPriced(recipe.decorations[d]) && (!allowed || allowed.includes(d)),
  );
  if (decorations.length === 0) return null;
  const rates: ProductPricing["rates"] = {};
  for (const d of decorations) {
    const r = recipe.decorations[d];
    rates[d] = { setup: r.setup ?? 0, printing: r.printing };
  }
  return {
    garment: roundCents(blankCost * (1 + recipe.markupPct / 100)),
    shipping: recipe.shippingPerPiece,
    decorations,
    rates,
  };
}

/* --------------------------------- job prices --------------------------------- */

/** One print on the garment: its own colour count, and its own technique. */
export interface QuotePrint {
  /** Ink colours in THIS print. Only screen prints are charged by colour. */
  colours: number;
  /** Defaults to the job's decoration. */
  decoration?: QuoteDecoration;
}

export interface JobInput {
  qty: number;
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
    garment: pricing.garment,
    setup: setupTotal / qty,
    printing,
    shipping: pricing.shipping,
  };
  const perUnit = roundCents(parts.garment + parts.setup + parts.printing + parts.shipping);
  return { perUnit, total: roundCents(perUnit * qty), parts, setupTotal, screens, prints };
}
