/**
 * Limits and second looks for price edits. One typo in a markup reprices the
 * whole shop at once, so a save outside these limits is refused, and a save
 * that moves prices a lot (or sells a shirt below its blank cost) asks first.
 *
 * Pure: the admin pages check as you type, the server actions check again.
 * Nothing here changes how a price is worked out (that is recipe.ts).
 */
import type { QuoteDecoration } from "@/lib/db/rows";
import {
  DECORATIONS,
  DECORATION_LABEL,
  parsePriceRules,
  priceJob,
  regularBlankCost,
  type PriceSource,
  type ProductPricing,
} from "./recipe";

export const PRICE_LIMITS = {
  markupPct: 400,
  shippingPerPiece: 25,
  setup: 500,
  printing: 100,
  /** Dollars on or off one product, per piece. */
  extra: 100,
  minQty: 100_000,
} as const;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** "Shirt markup can't be over 400%." Null when the number is in range. */
export function outsideLimit(label: string, value: unknown, max: number, unit: "%" | "$" | "", min = 0): string | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return `${label} needs a number.`;
  const show = (n: number) => (unit === "$" ? `$${n}` : unit === "%" ? `${n}%` : String(n));
  if (value < min) return min === 0 ? `${label} can't be below 0.` : `${label} can't be below ${show(min)}.`;
  if (value > max) return `${label} can't be over ${show(max)}.`;
  return null;
}

/** Setup and printing rows of one decoration, as sent. */
function decorationProblem(d: QuoteDecoration, raw: unknown): string | null {
  if (!isObj(raw)) return null;
  const label = DECORATION_LABEL[d];
  if (raw.setup !== null && raw.setup !== undefined) {
    const p = outsideLimit(`${label} setup`, raw.setup, PRICE_LIMITS.setup, "$");
    if (p) return p;
  }
  if (raw.printing !== undefined && !Array.isArray(raw.printing)) return `${label} printing prices need numbers.`;
  for (const r of (raw.printing as unknown[] | undefined) ?? []) {
    const row = isObj(r) ? r : {};
    const p =
      outsideLimit(`${label} printing`, row.price, PRICE_LIMITS.printing, "$") ??
      outsideLimit(`${label} quantity`, row.minQty, PRICE_LIMITS.minQty, "", 1);
    if (p) return p;
  }
  return null;
}

/** The shop's numbers as sent to the server. Null when they are fine to save. */
export function recipeLimitProblem(raw: unknown): string | null {
  if (!isObj(raw)) return "Prices are missing.";
  const top =
    outsideLimit("Shirt markup", raw.markupPct, PRICE_LIMITS.markupPct, "%") ??
    outsideLimit("Shipping per piece", raw.shippingPerPiece, PRICE_LIMITS.shippingPerPiece, "$");
  if (top) return top;
  for (const d of DECORATIONS) {
    const p = decorationProblem(d, isObj(raw.decorations) ? raw.decorations[d] : null);
    if (p) return p;
  }
  return null;
}

/** One product's own numbers as sent. Null when they are fine to save. */
export function ownLimitProblem(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (!isObj(raw)) return "Own price is missing its numbers.";
  if (raw.markupPct !== undefined) {
    const p = outsideLimit("Markup", raw.markupPct, PRICE_LIMITS.markupPct, "%");
    if (p) return p;
  }
  if (raw.extra !== undefined) {
    const p = outsideLimit("Add or take off", raw.extra, PRICE_LIMITS.extra, "$", -PRICE_LIMITS.extra);
    if (p) return p;
  }
  if (raw.shippingPerPiece !== undefined) {
    const p = outsideLimit("Shipping per piece", raw.shippingPerPiece, PRICE_LIMITS.shippingPerPiece, "$");
    if (p) return p;
  }
  for (const d of DECORATIONS) {
    const p = decorationProblem(d, isObj(raw.decorations) ? raw.decorations[d] : null);
    if (p) return p;
  }
  return null;
}

/* ------------------------------- second looks ------------------------------- */

/** Quantities a change is measured at, and the one shown in the confirm. */
const CHECK_QTYS = [20, 50, 100, 250];
export const SAMPLE_QTY = 50;
/** A per-piece price moving by more than this asks first (0.5 = 50%). */
export const BIG_MOVE = 0.5;

/** One product whose price needs a second look. */
export interface PriceMove {
  name: string;
  /** Per piece at SAMPLE_QTY, 1 colour, 1 print. Null = no price on that side. */
  before: number | null;
  after: number | null;
  /** Biggest move across the checked quantities (0.6 = 60%). */
  change: number;
  /** The shirt part sells for less than the blank costs. */
  belowBlank: boolean;
}

export interface PriceImpact {
  qty: number;
  /** Biggest moves first, capped. */
  moves: PriceMove[];
  /** How many products need the second look in all. */
  total: number;
}

/** True when the marked-up shirt sells for less than the blank, in any colour or size. */
export function garmentBelowBlank(product: PriceSource, pricing: ProductPricing | null): boolean {
  if (!pricing) return false;
  const blank = regularBlankCost(product);
  if (blank > 0 && pricing.garment < blank) return true;
  const { costs } = parsePriceRules(product.pricing_rules);
  return (pricing.garments ?? []).some((g, i) => {
    const c = costs[i];
    if (!c) return false;
    return g.regular < c.regular || Object.entries(g.sizes).some(([s, v]) => c.sizes[s] !== undefined && v < c.sizes[s]);
  });
}

const unitAt = (p: ProductPricing, decoration: QuoteDecoration, qty: number) =>
  priceJob(p, { qty, prints: [{ colours: 1 }], decoration }).perUnit;

/**
 * Compare one product's prices before and after an edit. Null when nothing
 * needs a second look. `newOnly` flags a below-blank price only when it
 * wasn't already below blank before (a shop-wide save shouldn't nag about a
 * product someone priced that way on purpose).
 */
export function priceMove(
  name: string,
  product: PriceSource,
  before: ProductPricing | null,
  after: ProductPricing | null,
  newOnly = false,
): PriceMove | null {
  const both = after ? after.decorations.filter((d) => before?.rates[d]) : [];
  let change = 0;
  for (const d of both) {
    for (const qty of CHECK_QTYS) {
      const b = unitAt(before!, d, qty);
      if (b > 0) change = Math.max(change, Math.abs(unitAt(after!, d, qty) - b) / b);
    }
  }
  const belowBlank = garmentBelowBlank(product, after) && !(newOnly && garmentBelowBlank(product, before));
  if (change <= BIG_MOVE && !belowBlank) return null;
  const d = both[0] ?? after?.decorations[0];
  return {
    name,
    before: before && d && before.rates[d] ? unitAt(before, d, SAMPLE_QTY) : null,
    after: after && d && after.rates[d] ? unitAt(after, d, SAMPLE_QTY) : null,
    change,
    belowBlank,
  };
}

/** The moves worth showing, biggest first. Null when there are none. */
export function priceImpact(moves: (PriceMove | null)[], show = 5): PriceImpact | null {
  const real = moves.filter((m): m is PriceMove => m !== null);
  if (real.length === 0) return null;
  real.sort((a, b) => Number(b.belowBlank) - Number(a.belowBlank) || b.change - a.change);
  return { qty: SAMPLE_QTY, moves: real.slice(0, show), total: real.length };
}
