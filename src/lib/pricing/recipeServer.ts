import "server-only";

import { cache } from "react";
import { unstable_cache } from "next/cache";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import {
  DEFAULT_PRICING_RECIPE,
  PRICING_RECIPE_SETTINGS_KEY,
  decorationForMethodSlug,
  mergePricingRecipe,
  productPricing,
  type PriceSource,
  type PricingRecipe,
  type ProductPricing,
} from "@/lib/pricing/recipe";
import { QUICK_QUOTE_BLANKS, type QuickQuotePricing } from "@/lib/pricing";
import type { QuoteDecoration } from "@/lib/db/rows";

/** Cache tag busted when the recipe or a decoration method changes (updateTag). */
export const PRICING_RECIPE_TAG = "pricing-recipe";

export interface PricingContext {
  recipe: PricingRecipe;
  /** Active decoration method id to the decoration it is priced as. */
  decorationByMethodId: Record<string, QuoteDecoration>;
}

/**
 * Everything needed to price a product. Cached so a shop page doesn't ask the
 * database twice per view; a save busts the tag, and the short revalidate
 * covers a change made outside the app.
 *
 * A failed read throws rather than falling back to the defaults, which would
 * quietly quote the wrong prices.
 */
const readPricingContext = unstable_cache(
  async (): Promise<PricingContext> => {
    const service = createSupabaseServiceClient();
    if (!service) return { recipe: DEFAULT_PRICING_RECIPE, decorationByMethodId: {} };
    const [setting, methods] = await Promise.all([
      service.from("settings").select("value").eq("key", PRICING_RECIPE_SETTINGS_KEY).maybeSingle(),
      service.from("decoration_methods").select("id, slug").eq("is_active", true),
    ]);
    if (setting.error) throw new Error(`Couldn't read prices: ${setting.error.message}`);
    if (methods.error) throw new Error(`Couldn't read decoration methods: ${methods.error.message}`);
    const decorationByMethodId: Record<string, QuoteDecoration> = {};
    for (const m of methods.data ?? []) {
      const d = decorationForMethodSlug(m.slug);
      if (d) decorationByMethodId[m.id] = d;
    }
    return { recipe: mergePricingRecipe(setting.data?.value), decorationByMethodId };
  },
  [PRICING_RECIPE_TAG],
  { tags: [PRICING_RECIPE_TAG], revalidate: 300 },
);

export const getPricingContext = cache(readPricingContext);

/** The columns a product needs to be priced. */
export interface PriceableProduct extends PriceSource {
  allowed_decoration_method_ids: string[] | null;
}

/** One product's customer prices, or null when it can't be sold yet. */
export function pricingForProduct(product: PriceableProduct, ctx: PricingContext): ProductPricing | null {
  const ids = product.allowed_decoration_method_ids ?? [];
  const allowed = ids.length
    ? ids.map((id) => ctx.decorationByMethodId[id]).filter((d): d is QuoteDecoration => !!d)
    : Object.values(ctx.decorationByMethodId);
  return productPricing(product, ctx.recipe, allowed);
}

/**
 * Prices for the home page quick quote. Cached like the recipe, so the home
 * page stays static, and read through the service client because most of the
 * garments it stands in for are hidden from the shop.
 */
export const getQuickQuotePricing = unstable_cache(
  async (): Promise<QuickQuotePricing> => {
    const styles = Object.values(QUICK_QUOTE_BLANKS).map((b) => b.style);
    const service = createSupabaseServiceClient();
    const [ctx, blanks] = await Promise.all([
      readPricingContext(),
      service ? service.from("products").select("ss_style_name, wholesale_cost, pricing_rules").in("ss_style_name", styles) : null,
    ]);
    const byStyle = new Map((blanks?.data ?? []).filter((p) => p.wholesale_cost).map((p) => [p.ss_style_name, p]));
    return Object.fromEntries(
      Object.entries(QUICK_QUOTE_BLANKS).map(([key, b]) => [
        key,
        productPricing(byStyle.get(b.style) ?? { wholesale_cost: b.blankCost, pricing_rules: null }, ctx.recipe, b.decorations),
      ]),
    ) as QuickQuotePricing;
  },
  ["quick-quote-pricing"],
  { tags: [PRICING_RECIPE_TAG], revalidate: 300 },
);

/** Attach `pricing` to product rows. */
export async function withPricing<T extends PriceableProduct>(
  rows: T[],
): Promise<(T & { pricing: ProductPricing | null })[]> {
  if (rows.length === 0) return [];
  const ctx = await getPricingContext();
  return rows.map((r) => ({ ...r, pricing: pricingForProduct(r, ctx) }));
}
