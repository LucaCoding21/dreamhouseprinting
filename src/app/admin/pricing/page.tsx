import { requirePermission } from "@/lib/auth";
import { requireSupabaseServiceClient } from "@/lib/supabase/service";
import { mergeAddonSettings } from "@/lib/addonSettings";
import { mergeTurnaroundSettings, TURNAROUND_SETTINGS_KEY } from "@/lib/pricing/turnaroundSettings";
import { PRICING_RECIPE_SETTINGS_KEY, mergePricingRecipe } from "@/lib/pricing/recipe";
import type { SettingRow } from "@/lib/db/rows";
import { PricingClient } from "./PricingClient";

export const metadata = { title: "Pricing | Admin" };

export default async function AdminPricingPage() {
  const service = requireSupabaseServiceClient();
  const [, { data: settings, error }, { data: products }] = await Promise.all([
    requirePermission("products.manage"),
    service
      .from("settings")
      .select("*")
      .in("key", ["addons", TURNAROUND_SETTINGS_KEY, PRICING_RECIPE_SETTINGS_KEY]),
    service
      .from("products")
      .select("id, name, wholesale_cost")
      .gt("wholesale_cost", 0)
      // Live ones first, they're what Julian wants to check.
      .order("is_active", { ascending: false })
      .order("name"),
  ]);
  // Showing defaults here would let one Save overwrite the real numbers.
  if (error) throw new Error(`Couldn't read prices: ${error.message}`);

  const value = (key: string) => ((settings ?? []) as SettingRow[]).find((s) => s.key === key)?.value;
  return (
    <PricingClient
      recipe={mergePricingRecipe(value(PRICING_RECIPE_SETTINGS_KEY))}
      products={(products ?? []).map((p) => ({ id: p.id, name: p.name, blankCost: p.wholesale_cost ?? 0 }))}
      turnaround={mergeTurnaroundSettings(value(TURNAROUND_SETTINGS_KEY))}
      addons={mergeAddonSettings(value("addons"))}
    />
  );
}
