"use server";

import { revalidatePath, updateTag } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { requireSupabaseServiceClient } from "@/lib/supabase/service";
import { PRICING_RECIPE_SETTINGS_KEY, mergePricingRecipe, type PricingRecipe } from "@/lib/pricing/recipe";
import { PRICING_RECIPE_TAG, getPricingContext, pricingForProduct } from "@/lib/pricing/recipeServer";
import type { Json } from "@/lib/db/types";

/** Save Julian's numbers. Every product's price follows from them straight away. */
export async function updatePricingRecipeAction(input: PricingRecipe): Promise<{ ok?: boolean; error?: string }> {
  await requirePermission("products.manage");
  const service = requireSupabaseServiceClient();
  const recipe = mergePricingRecipe(input);

  // Clearing a decoration's numbers must not leave something in the shop that
  // nobody can be quoted for.
  const { data: live, error: liveError } = await service
    .from("products")
    .select("name, wholesale_cost, pricing_rules, allowed_decoration_method_ids")
    .eq("is_active", true);
  if (liveError) return { error: liveError.message };
  const before = await getPricingContext();
  const after = { ...before, recipe };
  const stranded = (live ?? []).filter((p) => pricingForProduct(p, before) && !pricingForProduct(p, after));
  if (stranded.length > 0) {
    const names = stranded.slice(0, 3).map((p) => p.name).join(", ");
    const more = stranded.length > 3 ? ` and ${stranded.length - 3} more` : "";
    return { error: `This would leave live products with no price: ${names}${more}. Hide them first.` };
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
