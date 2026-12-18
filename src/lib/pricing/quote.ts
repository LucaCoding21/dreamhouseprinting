/**
 * Customer-facing price helpers on top of lib/pricing/recipe: shop cards, the
 * product-page estimate, the designer and the admin line reprice.
 */
import { FULL_COLOUR_PRICING_COUNT } from "@/lib/design/colourCount";
import { priceJob, type JobInput, type JobPrice, type Pieces, type ProductPricing, type QuotePrint } from "@/lib/pricing/recipe";
import type { QuoteDecoration } from "@/lib/db/rows";
import { DEFAULT_MIN_ONLINE_ORDER_QTY } from "@/lib/orders/minimum";

/** Most prints the product-page estimate lets a customer add. */
export const MAX_PRINTS = 4;

/**
 * The quantity shop-facing prices are quoted at when nobody has picked one:
 * shop cards, the product page's price line, the home page "from" tags. One
 * number so a shopper sees the same price on every surface. Never below the
 * order minimum (referenceQty).
 */
export const SHOP_REFERENCE_QTY = 25;

export function referenceQty(minQty: number): number {
  return Math.max(SHOP_REFERENCE_QTY, Math.floor(minQty));
}

/** Never measure a saving against fewer pieces than this, even with no minimum. */
const SMALL_BATCH = 12;

/**
 * The quantity "Save X%" is measured against: the smallest order a customer
 * can actually place, so the struck-out price is one they could really pay.
 * It only drives the badge and the strikethrough, never the price.
 */
export function anchorQty(minQty: number): number {
  return Math.max(SMALL_BATCH, Math.floor(minQty));
}

export interface QuoteResult extends JobPrice {
  /** Per-piece price at anchorQty, the struck-out "was" price. */
  anchorPerUnit: number;
  anchorQty: number;
  discountPct: number;
}

/** A job's price plus its volume discount against the smallest orderable run. */
export function quoteJob(
  pricing: ProductPricing,
  input: JobInput,
  minQty: number = DEFAULT_MIN_ONLINE_ORDER_QTY,
): QuoteResult {
  const price = priceJob(pricing, input);
  const anchor = anchorQty(minQty);
  const anchorPerUnit = priceJob(pricing, { ...input, qty: anchor }).perUnit;
  const discountPct =
    input.qty > anchor && anchorPerUnit > 0 && price.perUnit < anchorPerUnit
      ? Math.round((1 - price.perUnit / anchorPerUnit) * 100)
      : 0;
  // A 1-2% "saving" reads as noise next to a struck price, so it isn't shown.
  return { ...price, anchorPerUnit, anchorQty: anchor, discountPct: discountPct >= 3 ? discountPct : 0 };
}

/**
 * Shop-card price at a quantity: one 1 colour print, on the decoration the
 * product page opens with, so the card and the page agree.
 */
export function shopUnitPrice(pricing: ProductPricing | null, qty: number, colour?: string | null): number | null {
  if (!pricing) return null;
  return priceJob(pricing, { qty, pieces: [{ colour, qty: 0 }], prints: [{ colours: 1 }], decoration: pricing.decorations[0] }).perUnit;
}

/** Sort shop listings by card price; products without a price go last either way. */
export function byShopPrice(direction: "asc" | "desc", qty: number) {
  return (a: { pricing: ProductPricing | null }, b: { pricing: ProductPricing | null }) => {
    const pa = shopUnitPrice(a.pricing, qty);
    const pb = shopUnitPrice(b.pricing, qty);
    if (pa === null || pb === null) return (pa === null ? 1 : 0) - (pb === null ? 1 : 0);
    return direction === "asc" ? pa - pb : pb - pa;
  };
}

/**
 * The next printing price break above this quantity, for the designer's
 * "order N or more" nudge.
 */
export function nextPriceBreak(
  pricing: ProductPricing,
  input: JobInput,
): { add: number; savePct: number } | null {
  if (input.qty <= 0) return null;
  const rows = pricing.rates[input.decoration]?.printing ?? [];
  const next = rows.find((r) => r.minQty > input.qty);
  if (!next) return null;
  const now = priceJob(pricing, input).perUnit;
  const then = priceJob(pricing, { ...input, qty: next.minQty }).perUnit;
  const savePct = now > 0 ? Math.round((1 - then / now) * 100) : 0;
  return savePct > 0 ? { add: next.minQty - input.qty, savePct } : null;
}

/* ------------------------------ admin line reprice ------------------------------ */

/**
 * A colour count as it appears on the decoration sheet: "3", the designer's
 * raster estimate "~3", or "Full colour", which is priced as the same number
 * of screens everywhere so editing a line can't quietly make it cheaper.
 */
export function colourCountFromText(raw: string | number | null | undefined, fallback = 1): number {
  const text = String(raw ?? "").trim();
  if (/^full/i.test(text)) return FULL_COLOUR_PRICING_COUNT;
  const n = parseInt(text.replace(/^~/, ""), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** The technique a decoration sheet row describes, from its method name. */
function decorationFromType(type: string | null | undefined): QuoteDecoration {
  if (/embroider/i.test(type ?? "")) return "embroidery";
  if (/\bdtf\b/i.test(type ?? "")) return "dtf";
  return "screen";
}

/** Decoration sheet rows as prints to price. */
export function printsFromSpots(spots: { type?: string | null; colours?: string | null }[]): QuotePrint[] {
  return spots.map((s) => ({ colours: colourCountFromText(s.colours), decoration: decorationFromType(s.type) }));
}

/**
 * What an order line should cost per piece, from its decoration sheet. Null
 * when the product has no price, in which case the stored price stays.
 */
export function suggestLineUnitPrice(
  pricing: ProductPricing | null,
  spots: { type?: string | null; colours?: string | null }[],
  /** The whole job, for the quantity breaks. */
  qty: number,
  /** This line's own colour and sizes. */
  pieces: Pieces[],
): { unit: number; qty: number } | null {
  if (!pricing || qty <= 0) return null;
  const { perUnit } = priceJob(pricing, { qty, pieces, prints: printsFromSpots(spots), decoration: pricing.decorations[0] });
  return { unit: perUnit, qty };
}
