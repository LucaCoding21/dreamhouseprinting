"use server";

import { revalidatePath, updateTag } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { requireSupabaseServiceClient } from "@/lib/supabase/service";
import { mergeCheckoutSettings, type CheckoutSettings } from "@/lib/checkoutSettings";
import { mergeAddonSettings, type AddonSettings } from "@/lib/addonSettings";
import { mergePaymentSettings, type PaymentSettings } from "@/lib/paymentSettings";
import { MINIMUM_ORDER_TAG } from "@/lib/orders/minimumServer";
import { PRICING_RECIPE_TAG } from "@/lib/pricing/recipeServer";
import { TURNAROUND_TAG } from "@/lib/shopFacts";
import { mergeBusinessSettings, type BusinessSettings } from "@/lib/businessSettings";
import {
  mergeTurnaroundSettings,
  TURNAROUND_SETTINGS_KEY,
  type TurnaroundSettings,
} from "@/lib/pricing/turnaroundSettings";
import { TEMPLATE_GUIDE, unknownVariables } from "@/lib/email/orderEmail";
import type { Json, Database } from "@/lib/db/types";

type DecorationMethodUpdate = Database["public"]["Tables"]["decoration_methods"]["Update"];
const asJson = (v: unknown) => v as unknown as Json;

/** Fields a settings.manage user may edit on a decoration method. */
export interface DecorationMethodPatch {
  name?: string;
  description?: string | null;
  setup_fee?: number;
  per_unit_cost?: number;
  per_color_cost?: number;
  is_active?: boolean;
}

export async function updateDecorationMethodAction(
  id: string,
  fields: DecorationMethodPatch
): Promise<{ ok?: boolean; error?: string }> {
  await requirePermission("settings.manage");
  const service = requireSupabaseServiceClient();

  // Build the typed Update patch explicitly so strict typing holds.
  const patch: DecorationMethodUpdate = {};
  if (fields.name !== undefined) patch.name = fields.name;
  if (fields.description !== undefined) patch.description = fields.description;
  if (fields.setup_fee !== undefined) patch.setup_fee = fields.setup_fee;
  if (fields.per_unit_cost !== undefined) patch.per_unit_cost = fields.per_unit_cost;
  if (fields.per_color_cost !== undefined) patch.per_color_cost = fields.per_color_cost;
  if (fields.is_active !== undefined) patch.is_active = fields.is_active;

  const { error } = await service.from("decoration_methods").update(patch).eq("id", id);
  if (error) return { error: error.message };

  // Turning a method off takes its prices off every product.
  updateTag(PRICING_RECIPE_TAG);
  revalidatePath("/admin/settings");
  revalidatePath("/services");
  revalidatePath("/design");
  return { ok: true };
}

/** The whole email_templates object: { [key]: { subject, body } }. */
export type EmailTemplateMap = Record<string, { subject: string; body: string }>;

export async function updateEmailTemplatesAction(
  templates: EmailTemplateMap
): Promise<{ ok?: boolean; error?: string }> {
  await requirePermission("settings.manage");
  const service = requireSupabaseServiceClient();

  // A misspelt {{variable}} sends blank to the customer. Only the templates
  // being changed are checked, so an old one can't block an unrelated save.
  const { data: current } = await service.from("settings").select("value").eq("key", "email_templates").maybeSingle();
  const stored = (current?.value ?? {}) as EmailTemplateMap;
  for (const [key, t] of Object.entries(templates)) {
    if (stored[key]?.subject === t.subject && stored[key]?.body === t.body) continue;
    const unknown = unknownVariables(`${t.subject}\n${t.body}`, key);
    if (unknown.length) {
      const name = TEMPLATE_GUIDE[key]?.title ?? key;
      return { error: `${name}: ${unknown.map((u) => `{{${u}}}`).join(", ")} isn't a variable this email knows.` };
    }
  }

  const { error } = await service
    .from("settings")
    .upsert({ key: "email_templates", value: asJson(templates) }, { onConflict: "key" });
  if (error) return { error: error.message };

  revalidatePath("/admin/settings");
  return { ok: true };
}

export async function updateCheckoutSettingsAction(
  settings: CheckoutSettings
): Promise<{ ok?: boolean; error?: string }> {
  await requirePermission("settings.manage");
  const service = requireSupabaseServiceClient();

  // Normalize through the merge so partial/odd payloads can't corrupt the row.
  const clean = mergeCheckoutSettings(settings);
  const { error } = await service
    .from("settings")
    .upsert({ key: "checkout", value: asJson(clean) }, { onConflict: "key" });
  if (error) return { error: error.message };

  revalidatePath("/admin/settings");
  return { ok: true };
}

export async function updatePaymentSettingsAction(
  settings: PaymentSettings
): Promise<{ ok?: boolean; error?: string }> {
  await requirePermission("settings.manage");
  const service = requireSupabaseServiceClient();

  const clean = mergePaymentSettings(settings);
  if (clean.etransferEnabled && clean.etransferEmail.trim() && !/^\S+@\S+\.\S+$/.test(clean.etransferEmail.trim())) {
    return { error: "That e-transfer email doesn't look like a valid address." };
  }
  const { error } = await service
    .from("settings")
    .upsert({ key: "payments", value: asJson(clean) }, { onConflict: "key" });
  if (error) return { error: error.message };

  revalidatePath("/admin/settings");
  // The customer order pages read this at render time; no other paths cached.
  return { ok: true };
}

export async function updateBusinessSettingsAction(
  patch: Partial<BusinessSettings>
): Promise<{ ok?: boolean; error?: string }> {
  await requirePermission("settings.manage");
  const service = requireSupabaseServiceClient();

  // Each card saves only its own field, so merge over what's stored rather
  // than letting a pickup-address save reset the minimum (or vice versa).
  const { data: current } = await service.from("settings").select("value").eq("key", "business").maybeSingle();
  const stored = (current?.value ?? {}) as Partial<BusinessSettings>;
  const clean = mergeBusinessSettings({ ...stored, ...patch });
  const { error } = await service
    .from("settings")
    .upsert({ key: "business", value: asJson(clean) }, { onConflict: "key" });
  if (error) return { error: error.message };

  revalidatePath("/admin/settings");
  // The cart's pickup panel reads this at render time.
  revalidatePath("/cart");
  if (patch.minimumOrderQty !== undefined) {
    // The minimum is read by the root layout (every customer page) and the
    // order/quote endpoints: bust its cache and re-render every page.
    updateTag(MINIMUM_ORDER_TAG);
    revalidatePath("/", "layout");
  }
  return { ok: true };
}

export async function updateTurnaroundSettingsAction(
  settings: TurnaroundSettings
): Promise<{ ok?: boolean; error?: string }> {
  // Edited on the Pricing page, so it takes the same permission.
  await requirePermission("products.manage");
  const service = requireSupabaseServiceClient();

  // Normalize through the merge so a bad row can't break the rush box.
  const clean = mergeTurnaroundSettings(settings);
  const { error } = await service
    .from("settings")
    .upsert({ key: TURNAROUND_SETTINGS_KEY, value: asJson(clean) }, { onConflict: "key" });
  if (error) return { error: error.message };

  revalidatePath("/admin/settings");
  // The window shows on orders and in the designer, rush options in the cart,
  // and the marketing pages quote it (lib/shopFacts.ts).
  updateTag(TURNAROUND_TAG);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function updateAddonSettingsAction(
  settings: AddonSettings
): Promise<{ ok?: boolean; error?: string }> {
  // Edited on the Pricing page, so it takes the same permission.
  await requirePermission("products.manage");
  const service = requireSupabaseServiceClient();

  const clean = mergeAddonSettings(settings);
  const { error } = await service
    .from("settings")
    .upsert({ key: "addons", value: asJson(clean) }, { onConflict: "key" });
  if (error) return { error: error.message };

  revalidatePath("/admin/settings");
  return { ok: true };
}
