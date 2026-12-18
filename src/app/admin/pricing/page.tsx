import { requirePermission } from "@/lib/auth";
import { requireSupabaseServiceClient } from "@/lib/supabase/service";
import { mergeAddonSettings } from "@/lib/addonSettings";
import { mergeTurnaroundSettings, TURNAROUND_SETTINGS_KEY } from "@/lib/pricing/turnaroundSettings";
import { PRICING_RECIPE_SETTINGS_KEY, mergePricingRecipe } from "@/lib/pricing/recipe";
import { getPricingContext } from "@/lib/pricing/recipeServer";
import type { QuoteDecoration, SettingRow } from "@/lib/db/rows";
import { productPrimaryImage } from "@/lib/productImage";
import { PricingClient } from "./PricingClient";

export const metadata = { title: "Pricing | Admin" };

export default async function AdminPricingPage() {
  const service = requireSupabaseServiceClient();
  const [, { data: settings, error }, { data: products }, { decorationByMethodId }] = await Promise.all([
    requirePermission("products.manage"),
    service
      .from("settings")
      .select("*")
      .in("key", ["addons", TURNAROUND_SETTINGS_KEY, PRICING_RECIPE_SETTINGS_KEY]),
    service
      .from("products")
      .select("id, name, brand, ss_style_name, is_active, colours, photos, wholesale_cost, pricing_rules, allowed_decoration_method_ids")
      .gt("wholesale_cost", 0)
      // Live ones first, they're what Julian wants to check.
      .order("is_active", { ascending: false })
      .order("name"),
    getPricingContext(),
  ]);
  // Showing defaults here would let one Save overwrite the real numbers.
  if (error) throw new Error(`Couldn't read prices: ${error.message}`);

  const value = (key: string) => ((settings ?? []) as SettingRow[]).find((s) => s.key === key)?.value;
  // The checker only quotes a product with what it is sold with (a dad hat is embroidery only).
  // Colours and photos only feed the picker's thumbnail; the rest stays on the server.
  const checkerProducts = (products ?? []).map(({ allowed_decoration_method_ids: ids, colours, photos, brand, ss_style_name, is_active, ...p }) => ({
    ...p,
    image: productPrimaryImage({ colours, photos }),
    brand,
    style: ss_style_name,
    isActive: is_active,
    allowed: ids?.length
      ? [...new Set(ids.map((id) => decorationByMethodId[id]).filter((d): d is QuoteDecoration => !!d))]
      : undefined,
  }));
  return (
    <PricingClient
      recipe={mergePricingRecipe(value(PRICING_RECIPE_SETTINGS_KEY))}
      products={checkerProducts}
      turnaround={mergeTurnaroundSettings(value(TURNAROUND_SETTINGS_KEY))}
      addons={mergeAddonSettings(value("addons"))}
    />
  );
}
