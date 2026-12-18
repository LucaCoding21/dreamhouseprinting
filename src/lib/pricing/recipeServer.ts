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
import {
  PRICE_TAG_CATEGORY,
  PRICE_TAG_GROUPS,
  QUICK_QUOTE_BLANKS,
  type PriceTagGroup,
  type QuickQuotePricing,
  type ShopCategoryFacts,
} from "@/lib/pricing";
import { referenceQty, shopUnitPrice } from "@/lib/pricing/quote";
import { roundDisplayUp } from "@/lib/money";
import { MINIMUM_ORDER_TAG, getMinimumOrderQty } from "@/lib/orders/minimumServer";
import type { QuoteDecoration } from "@/lib/db/rows";

/** Cache tag busted when the recipe or a decoration method changes (updateTag). */
export const PRICING_RECIPE_TAG = "pricing-recipe";

/** Busted when a product goes live, is hidden or deleted (the home "from" tags). */
export const SHOP_CATALOG_TAG = "shop-catalog";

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

const NO_FACTS: Record<PriceTagGroup, ShopCategoryFacts> = {
  shirts: { tag: null, brands: [] },
  hoodies: { tag: null, brands: [] },
  hats: { tag: null, brands: [] },
  bags: { tag: null, brands: [] },
};

/**
 * The home and services category tiles: a "from $X" tag priced on what the
 * shop actually sells (cheapest live product in the category, one 1 colour
 * print, at the shop's reference quantity) and the brands on sale there.
 * Cached like the recipe; activating a product busts the same tag.
 */
export const getShopCategoryFacts = unstable_cache(
  async (): Promise<Record<PriceTagGroup, ShopCategoryFacts>> => {
    const service = createSupabaseServiceClient();
    if (!service) return NO_FACTS;
    const [ctx, minQty, products, categories] = await Promise.all([
      readPricingContext(),
      getMinimumOrderQty(),
      service
        .from("products")
        .select("brand, category_id, subcategory_id, wholesale_cost, pricing_rules, allowed_decoration_method_ids")
        .eq("is_active", true),
      service.from("categories").select("id, slug, parent_id"),
    ]);
    if (products.error || categories.error) return NO_FACTS;

    const cats = new Map((categories.data ?? []).map((c) => [c.id, c]));
    /** The top-level category slug a product sits under. */
    const majorSlug = (id: string | null): string | null => {
      const c = id ? cats.get(id) : undefined;
      if (!c) return null;
      return c.parent_id ? (cats.get(c.parent_id)?.slug ?? null) : c.slug;
    };

    const qty = referenceQty(minQty);
    const out = { ...NO_FACTS };
    for (const group of PRICE_TAG_GROUPS) {
      const slug = PRICE_TAG_CATEGORY[group];
      const inGroup = (products.data ?? []).filter(
        (p) => majorSlug(p.category_id) === slug || majorSlug(p.subcategory_id) === slug,
      );
      const prices = inGroup
        .map((p) => shopUnitPrice(pricingForProduct(p, ctx), qty))
        .filter((n): n is number => n !== null && n > 0);
      const brandCount = new Map<string, number>();
      for (const p of inGroup) {
        const b = p.brand?.trim();
        if (b) brandCount.set(b, (brandCount.get(b) ?? 0) + 1);
      }
      out[group] = {
        tag: prices.length > 0 ? { price: `$${roundDisplayUp(Math.min(...prices))}`, qty } : null,
        brands: [...brandCount.entries()].sort((a, b) => b[1] - a[1]).map(([b]) => b),
      };
    }
    return out;
  },
  ["shop-category-facts"],
  { tags: [PRICING_RECIPE_TAG, MINIMUM_ORDER_TAG, SHOP_CATALOG_TAG], revalidate: 300 },
);
