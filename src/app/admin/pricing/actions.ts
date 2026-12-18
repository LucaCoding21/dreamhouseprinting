"use server";

import { revalidatePath, updateTag } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { requireSupabaseServiceClient } from "@/lib/supabase/service";
import { PRICING_RECIPE_SETTINGS_KEY, mergePricingRecipe, type PricingRecipe } from "@/lib/pricing/recipe";
import { PRICING_RECIPE_TAG, getPricingContext, pricingForProduct } from "@/lib/pricing/recipeServer";
import { priceImpact, priceMove, recipeLimitProblem, type PriceImpact } from "@/lib/pricing/priceGuards";
import type { Json } from "@/lib/db/types";

/**
 * Save Julian's numbers. Every product's price follows from them straight away.
 * A save that moves prices a lot comes back with `confirm` (before and after)
 * and is only written once it is sent again with `confirmed`.
 */
export async function updatePricingRecipeAction(
  input: PricingRecipe,
  opts: { confirmed?: boolean } = {},
): Promise<{ ok?: boolean; error?: string; confirm?: PriceImpact }> {
  await requirePermission("products.manage");
  const limit = recipeLimitProblem(input);
  if (limit) return { error: limit };
  const service = requireSupabaseServiceClient();
  const recipe = mergePricingRecipe(input);

  const { data: products, error: readError } = await service
    .from("products")
    .select("name, is_active, wholesale_cost, pricing_rules, allowed_decoration_method_ids");
  if (readError) return { error: readError.message };
  const before = await getPricingContext();
  const after = { ...before, recipe };

  // Clearing a decoration's numbers must not leave something in the shop that
  // nobody can be quoted for.
  const stranded = (products ?? []).filter(
    (p) => p.is_active && pricingForProduct(p, before) && !pricingForProduct(p, after),
  );
  if (stranded.length > 0) {
    const names = stranded.slice(0, 3).map((p) => p.name).join(", ");
    const more = stranded.length > 3 ? ` and ${stranded.length - 3} more` : "";
    return { error: `This would leave live products with no price: ${names}${more}. Hide them first.` };
  }

  if (!opts.confirmed) {
    const impact = priceImpact(
      (products ?? []).map((p) =>
        priceMove(p.name, p, pricingForProduct(p, before), pricingForProduct(p, after), true),
      ),
    );
    if (impact) return { confirm: impact };
  }

  const { error } = await service
    .from("settings")
    .upsert({ key: PRICING_RECIPE_SETTINGS_KEY, value: recipe as unknown as Json }, { onConflict: "key" });
  if (error) return { error: error.message };

  updateTag(PRICING_RECIPE_TAG);
  // Prices show on the home page, shop, designer, cart and admin orders.
  revalidatePath("/", "layout");
  return { ok: true };
}
