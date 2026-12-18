import type { PrintLocation, PrintSpec } from "@/lib/formTypes";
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
    /** Shown with the estimate, so it's clear which blank it prices. */
    label: string;
  }
> = {
  "t-shirts": { style: "5000", blankCost: 3.44, decorations: ["screen", "dtf", "embroidery"], label: "Gildan 5000" },
  hoodies: { style: "18500", blankCost: 16.02, decorations: ["screen", "dtf", "embroidery"], label: "Gildan 18500" },
  crewnecks: { style: "18000", blankCost: 10.07, decorations: ["screen", "dtf", "embroidery"], label: "Gildan 18000" },
  "tote-bags": { style: "Q4500", blankCost: 1.97, decorations: ["screen", "dtf", "embroidery"], label: "Q-Tees Q4500" },
  toque: { style: "SP12", blankCost: 4.31, decorations: ["embroidery"], label: "Sportsman SP12" },
  "dad-cap": { style: "6245PT", blankCost: 9.92, decorations: ["embroidery"], label: "YP Classics 6245PT" },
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

/** The four category tiles on the home and services pages. */
export type PriceTagGroup = "shirts" | "hoodies" | "hats" | "bags";

export const PRICE_TAG_GROUPS: PriceTagGroup[] = ["shirts", "hoodies", "hats", "bags"];

/** Shop category slug each tile links to. */
export const PRICE_TAG_CATEGORY: Record<PriceTagGroup, string> = {
  shirts: "shirts",
  hoodies: "hoodies",
  hats: "hats-toques",
  bags: "totes",
};

/**
 * A tile's "from $X" tag: the cheapest LIVE product in that shop category,
 * one 1 colour print, at `qty` pieces (rounded up to the dollar). Null when the
 * category has nothing priced, so no tag shows rather than a made-up one.
 */
export interface PriceTag {
  price: string;
  qty: number;
}

export interface ShopCategoryFacts {
  tag: PriceTag | null;
  /** Brands of the live products in the category, most common first. */
  brands: string[];
}

// Customer-facing display rounding: round DOWN to the nearest whole dollar so
// the shown per-item price is a clean, friendly number (e.g. $11.82 -> $11).
// This is presentation only; the quote is an estimate and Julian confirms the
// final price.
export function roundDisplayPrice(amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return Math.floor(amount);
}
