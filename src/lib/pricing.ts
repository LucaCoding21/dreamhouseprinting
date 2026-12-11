import type { PrintLocation, PrintSpec } from "@/lib/formTypes";
import { roundDisplayUp } from "@/lib/money";
import { priceJob, type ProductPricing } from "@/lib/pricing/recipe";
import type { QuoteDecoration } from "@/lib/db/rows";

/**
 * The home page quick quote. It prices six everyday garments with the same
 * recipe as the shop (lib/pricing/recipe), each standing in for the catalog
 * product customers usually get.
 */

export type PricedProduct =
  | "t-shirts"
  | "hoodies"
  | "crewnecks"
  | "tote-bags"
  | "toque"
  | "dad-cap";

/** Which catalog blank each garment is priced on. */
export const QUICK_QUOTE_BLANKS: Record<
  PricedProduct,
  {
    /** S&S style number, so the quote follows that product's blank cost. */
    style: string;
    /** Used when that product isn't in the catalog. */
    blankCost: number;
    decorations: QuoteDecoration[];
  }
> = {
  "t-shirts": { style: "5000", blankCost: 3.44, decorations: ["screen", "dtf", "embroidery"] },
  hoodies: { style: "18500", blankCost: 16.02, decorations: ["screen", "dtf", "embroidery"] },
  crewnecks: { style: "18000", blankCost: 10.07, decorations: ["screen", "dtf", "embroidery"] },
  "tote-bags": { style: "Q4500", blankCost: 1.97, decorations: ["screen", "dtf", "embroidery"] },
  toque: { style: "SP12", blankCost: 4.31, decorations: ["embroidery"] },
  "dad-cap": { style: "6245PT", blankCost: 9.92, decorations: ["embroidery"] },
};

/** Prices for the quick quote's garments. Null = nothing to quote, ask Julian. */
export type QuickQuotePricing = Record<PricedProduct, ProductPricing | null>;

/** What one print adds to the per-piece price, in the order it was added. */
export type PrintPriceLine = {
  location: PrintLocation;
  colors: number;
  /** Garment and shipping. Only the first print carries it; 0 after that. */
  base: number;
  setup: number;
  printing: number;
  /** base + setup + printing. */
  perUnit: number;
};

export type PrintsQuote =
  | { available: true; perUnit: number; total: number; lines: PrintPriceLine[] }
  | { available: false; lines: PrintPriceLine[] };

/** Price a list of prints, showing what each one adds. */
export function calculateQuoteForPrints(
  pricing: ProductPricing | null,
  qty: number,
  prints: PrintSpec[],
  decoration: QuoteDecoration,
): PrintsQuote {
  if (!pricing || qty <= 0 || prints.length === 0) return { available: false, lines: [] };

  const job = priceJob(pricing, {
    qty,
    decoration,
    prints: prints.map((p) => ({ colours: p.colors })),
  });
  const lines: PrintPriceLine[] = prints.map((print, i) => {
    const base = i === 0 ? job.parts.garment + job.parts.shipping : 0;
    const { setup, printing } = job.prints[i];
    return { location: print.location, colors: print.colors, base, setup, printing, perUnit: base + setup + printing };
  });
  return { available: true, perUnit: job.perUnit, total: job.total, lines };
}

/* ------------------------------ "from $X" tags ------------------------------ */

export type PriceTagGroup = "shirts" | "hoodies" | "hats" | "bags";

const TAG_GARMENTS: Record<PriceTagGroup, PricedProduct[]> = {
  shirts: ["t-shirts"],
  hoodies: ["hoodies"],
  hats: ["toque", "dad-cap"],
  bags: ["tote-bags"],
};

/** A big order, where the price is about as low as it gets. */
const TAG_QTY = 250;

/**
 * The marketing pages' "from $X" tags: the cheapest garment in each group with
 * one 1 colour print. Rounded UP, so nobody is promised less than they'd pay.
 */
export function priceTags(pricing: QuickQuotePricing): Record<PriceTagGroup, string | null> {
  const tag = (garments: PricedProduct[]) => {
    const prices = garments
      .map((g) => pricing[g])
      .filter((p): p is ProductPricing => p !== null)
      .map((p) => priceJob(p, { qty: TAG_QTY, prints: [{ colours: 1 }], decoration: p.decorations[0] }).perUnit);
    return prices.length > 0 ? `$${roundDisplayUp(Math.min(...prices))}` : null;
  };
  return {
    shirts: tag(TAG_GARMENTS.shirts),
    hoodies: tag(TAG_GARMENTS.hoodies),
    hats: tag(TAG_GARMENTS.hats),
    bags: tag(TAG_GARMENTS.bags),
  };
}

// Customer-facing display rounding: round DOWN to the nearest whole dollar so
// the shown per-item price is a clean, friendly number (e.g. $11.82 -> $11).
// This is presentation only; the quote is an estimate and Julian confirms the
// final price.
export function roundDisplayPrice(amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return Math.floor(amount);
}
