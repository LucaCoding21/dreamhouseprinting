"use server";

import { revalidatePath, updateTag } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { requireSupabaseServiceClient } from "@/lib/supabase/service";
import { ssListAllStyles, ssImageUrl } from "@/lib/ss/client";
import { buildProductDraft } from "@/lib/ss/transform";
import type { Json, Database } from "@/lib/db/types";
import {
  PRICING_RECIPE_TAG,
  SHOP_CATALOG_TAG,
  getPricingContext,
  pricingForProduct,
  type PriceableProduct,
  type PricingContext,
} from "@/lib/pricing/recipeServer";
import { cleanOwnPricing, parsePriceRules, type OwnPricing } from "@/lib/pricing/recipe";
import { ownLimitProblem, priceImpact, priceMove, type PriceImpact } from "@/lib/pricing/priceGuards";

type ProductUpdate = Database["public"]["Tables"]["products"]["Update"];

/** S&S draft structs are typed interfaces; cast to Json at the jsonb column boundary. */
const asJson = (v: unknown) => v as unknown as Json;

/**
 * Turn a raw S&S/HTTP error into copy a non-technical admin can act on.
 * Keeps the raw message in the server log for debugging.
 */
function friendlySsError(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  console.error("[S&S]", raw);
  if (/not configured|SS_ACCOUNT|SS_API_KEY/i.test(raw)) {
    return "S&S Activewear isn't connected yet, add SS_ACCOUNT and SS_API_KEY to the environment.";
  }
  return "Couldn't reach S&S Activewear. Try again in a minute.";
}

/** One row of the bulk-import checklist. `productId` is set once imported. */
export interface CatalogStyle {
  styleID: number;
  brand: string;
  styleName: string;
  title: string;
  image: string | null;
  category: string;
  productId: string | null;
}

/**
 * The whole S&S Canada catalog as a checklist (staff, products.manage).
 * Julian wanted to tick off everything he stocks in one pass rather than
 * search-and-import one style at a time, and /styles/ returns all ~1,060 rows
 * in a single call, so the client filters locally from here.
 */
export async function ssCatalogAction(): Promise<{ styles?: CatalogStyle[]; error?: string }> {
  await requirePermission("products.manage");
  const supabase = requireSupabaseServiceClient();

  try {
    // Already-imported styles are flagged rather than hidden, so Julian can see
    // at a glance what he has and jump straight to the editor.
    const [styles, { data: existing }] = await Promise.all([
      ssListAllStyles(),
      supabase.from("products").select("id, ss_style_id"),
    ]);
    const byStyleId = new Map(
      (existing ?? [])
        .filter((p) => p.ss_style_id)
        .map((p) => [String(p.ss_style_id), p.id as string]),
    );

    const rows: CatalogStyle[] = styles.map((s) => ({
      styleID: s.styleID,
      brand: s.brandName,
      styleName: s.styleName,
      title: s.title,
      image: ssImageUrl(s.styleImage),
      category: s.baseCategory ?? "",
      productId: byStyleId.get(String(s.styleID)) ?? null,
    }));
    rows.sort(
      (a, b) =>
        a.brand.localeCompare(b.brand) ||
        // numeric so 3001 sorts before 18500, not after
        a.styleName.localeCompare(b.styleName, undefined, { numeric: true }),
    );
    return { styles: rows };
  } catch (e) {
    return { error: friendlySsError(e) };
  }
}

/**
 * Cap per call. Each import makes 2 more S&S calls, so a 200-style tick-list
 * has to arrive in chunks rather than as one request that hammers their rate
 * limit and outlives the serverless timeout. Not exported: a "use server"
 * module may only export async functions, so the client keeps its own copy.
 */
const IMPORT_BATCH_SIZE = 10;

/**
 * Import several S&S styles at once. Runs SEQUENTIALLY on purpose (be kind to
 * S&S's rate limit) and reports per-style outcomes so the client can show the
 * ones that failed instead of failing the whole batch.
 */
export async function importStylesAction(styleIds: number[]): Promise<{
  results: { styleID: number; productId?: string; error?: string }[];
  error?: string;
}> {
  await requirePermission("products.manage");
  if (styleIds.length > IMPORT_BATCH_SIZE) {
    return { results: [], error: `Import at most ${IMPORT_BATCH_SIZE} styles per request.` };
  }

  const results: { styleID: number; productId?: string; error?: string }[] = [];
  for (const styleID of styleIds) {
    const res = await importStyleAction(styleID);
    results.push({ styleID, ...res });
  }
  return { results };
}

/** Styles that are hats, going by their name and S&S category. */
const HAT_WORDS = /\b(beanies?|toques?|caps?(?! sleeve)|hats?|truckers?|snapbacks?|visors?|headwear)\b/i;

/** Import an S&S style as a shop Product (or return the existing one if already imported). */
export async function importStyleAction(styleId: number): Promise<{ productId?: string; error?: string }> {
  await requirePermission("products.manage");
  const supabase = requireSupabaseServiceClient();

  // Already imported? Return it.
  const { data: existing } = await supabase
    .from("products")
    .select("id")
    .eq("ss_style_id", String(styleId))
    .maybeSingle();
  if (existing) return { productId: existing.id };

  try {
    const draft = await buildProductDraft(styleId);

    // Default allowed decoration methods = all active methods (admin narrows
    // later), except that hats are embroidered, not printed.
    const { data: methods } = await supabase
      .from("decoration_methods")
      .select("id, slug")
      .eq("is_active", true);
    const isHat = HAT_WORDS.test(`${draft.name} ${draft.baseCategory ?? ""}`);
    const allowed = (methods ?? []).filter((m) => !isHat || m.slug === "embroidery").map((m) => m.id);

    const { data, error } = await supabase
      .from("products")
      .insert({
        ss_style_id: draft.ssStyleId,
        ss_part_number: draft.ssPartNumber,
        ss_style_name: draft.ssStyleName,
        ss_last_synced_at: new Date().toISOString(),
        brand: draft.brand,
        name: draft.name,
        description: draft.description,
        photos: asJson(draft.photos),
        colours: asJson(draft.colours),
        sizes: asJson(draft.sizes),
        wholesale_cost: draft.wholesaleCost,
        pricing_rules: asJson({ costs: draft.costs }),
        stock_status: draft.stockStatus,
        allowed_decoration_method_ids: allowed,
        lead_time_days: 7,
        is_active: false, // staff activate after configuring category + print areas
        is_featured: false,
      })
      .select("id")
      .single();

    if (error) return { error: error.message };
    revalidatePath("/admin/products");
    return { productId: data.id };
  } catch (e) {
    return { error: friendlySsError(e) };
  }
}

export interface ProductConfigInput {
  name?: string;
  description?: string;
  categoryId?: string | null;
  subcategoryId?: string | null;
  allowedDecorationMethodIds?: string[];
  leadTimeDays?: number;
  stockStatus?: "in_stock" | "out_of_stock" | "made_to_order";
  enabledColours?: string[]; // names of S&S colours the shop offers (subset)
  enabledSizes?: string[];   // names of S&S sizes offered (subset)
  thumbnailColour?: string | null; // colour pinned as the card thumbnail (null = auto)
  thumbnailView?: "model" | "flat"; // which of the pinned colour's shots to show (default: model)
  /** This product's own numbers, or null to follow the shop. */
  ownPricing?: OwnPricing | null;
}

const rulesObject = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as Record<string, unknown>;

/** A price changed: the shop, the designer and the home page's quick quote all show it. */
function refreshPrices() {
  updateTag(PRICING_RECIPE_TAG);
  revalidatePath("/", "layout");
}

/** What's live changed: the shop, and the home and services "from $X" tags. */
function refreshCatalog() {
  updateTag(SHOP_CATALOG_TAG);
  revalidatePath("/shop");
  revalidatePath("/");
  revalidatePath("/services");
}

/**
 * Update Admin-owned product configuration. S&S-owned fields are not touched
 * here. An own price that moves this product's price a lot, or sells the
 * shirt below its blank cost, comes back with `confirm` and saves nothing
 * until it is sent again with `confirmed`.
 */
export async function updateProductAction(
  id: string,
  input: ProductConfigInput,
  opts: { confirmed?: boolean } = {},
): Promise<{ ok?: boolean; error?: string; confirm?: PriceImpact }> {
  await requirePermission("products.manage");
  const limit = input.ownPricing !== undefined ? ownLimitProblem(input.ownPricing) : null;
  if (limit) return { error: limit };
  const supabase = requireSupabaseServiceClient();

  const patch: ProductUpdate = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.description !== undefined) patch.description = input.description;
  if (input.categoryId !== undefined) patch.category_id = input.categoryId;
  if (input.subcategoryId !== undefined) patch.subcategory_id = input.subcategoryId;
  if (input.allowedDecorationMethodIds !== undefined)
    patch.allowed_decoration_method_ids = input.allowedDecorationMethodIds;
  if (input.leadTimeDays !== undefined) patch.lead_time_days = input.leadTimeDays;
  if (input.stockStatus !== undefined) patch.stock_status = input.stockStatus;

  // Colour/size enablement: mark each S&S colour/size with an `enabled` flag, and
  // pin the thumbnail colour with a `primary` flag (only one colour carries it).
  if (input.enabledColours || input.enabledSizes || input.thumbnailColour !== undefined) {
    const { data: prod } = await supabase
      .from("products")
      .select("colours, sizes")
      .eq("id", id)
      .single();
    if (prod) {
      if (input.enabledColours || input.thumbnailColour !== undefined) {
        const enabledSet = input.enabledColours ? new Set(input.enabledColours) : null;
        patch.colours = asJson(
          (prod.colours as unknown as Record<string, unknown>[]).map((c) => {
            const name = c.name as string;
            const out: Record<string, unknown> = { ...c };
            if (enabledSet) out.enabled = enabledSet.has(name);
            if (input.thumbnailColour !== undefined) {
              const isPrimary = name === input.thumbnailColour;
              out.primary = isPrimary;
              // primaryView only rides the pinned colour; clear it elsewhere.
              if (isPrimary && input.thumbnailView === "flat") out.primaryView = "flat";
              else delete out.primaryView;
            }
            return out;
          })
        );
      }
      if (input.enabledSizes) {
        const set = new Set(input.enabledSizes);
        patch.sizes = asJson(
          (prod.sizes as unknown as { name: string }[]).map((s) => ({ ...s, enabled: set.has(s.name) }))
        );
      }
    }
  }

  const touchesSale =
    input.ownPricing !== undefined ||
    input.allowedDecorationMethodIds !== undefined ||
    input.categoryId !== undefined ||
    input.subcategoryId !== undefined;
  if (touchesSale) {
    const [{ data: prod, error }, ctx] = await Promise.all([
      supabase.from("products").select(LIVE_CHECK_COLUMNS).eq("id", id).single(),
      getPricingContext(),
    ]);
    if (error) return { error: error.message };
    const rules = { ...rulesObject(prod.pricing_rules) };
    let ownChanged = false;
    if (input.ownPricing !== undefined) {
      const own = cleanOwnPricing(input.ownPricing);
      ownChanged = JSON.stringify(own) !== JSON.stringify(parsePriceRules(prod.pricing_rules).own);
      if (own) rules.own = own;
      else delete rules.own;
      patch.pricing_rules = asJson(rules);
    }
    const next: LiveCheckRow = {
      ...prod,
      pricing_rules: rules,
      allowed_decoration_method_ids: input.allowedDecorationMethodIds ?? prod.allowed_decoration_method_ids,
      category_id: input.categoryId !== undefined ? input.categoryId : prod.category_id,
      subcategory_id: input.subcategoryId !== undefined ? input.subcategoryId : prod.subcategory_id,
    };

    // A live product can't be saved into a state customers can't order.
    if (prod.is_active) {
      const gaps = sellGaps(next, ctx);
      if (gaps.length) return { error: `This product is live and would be left without ${listOf(gaps)}. Hide it first.` };
    }

    if (ownChanged && !opts.confirmed) {
      const impact = priceImpact([
        priceMove(prod.name, next, pricingForProduct(prod, ctx), pricingForProduct(next, ctx)),
      ]);
      if (impact) return { confirm: impact };
    }
  }

  const { error } = await supabase.from("products").update(patch).eq("id", id);
  if (error) return { error: error.message };

  revalidatePath("/admin/products");
  revalidatePath(`/admin/products/${id}`);
  refreshCatalog();
  if (input.ownPricing !== undefined) refreshPrices();
  return { ok: true };
}

/** Re-sync S&S-owned fields (price, inventory, colours, sizes, images). Preserves Admin config. */
export async function syncProductAction(id: string): Promise<{ ok?: boolean; error?: string }> {
  await requirePermission("products.manage");
  const supabase = requireSupabaseServiceClient();

  const { data: prod } = await supabase
    .from("products")
    .select("ss_style_id, colours, sizes, pricing_rules")
    .eq("id", id)
    .single();
  if (!prod?.ss_style_id) return { error: "Not an S&S-sourced product" };

  try {
    const draft = await buildProductDraft(prod.ss_style_id);

    // Preserve the admin `enabled` flags and the pinned thumbnail (`primary` + `primaryView`) across the sync.
    const prevColours = new Map(
      (prod.colours as unknown as { name: string; enabled?: boolean; primary?: boolean; primaryView?: "model" | "flat" }[]).map((c) => [c.name, c])
    );
    const prevSizes = new Map((prod.sizes as unknown as { name: string; enabled?: boolean }[]).map((s) => [s.name, s.enabled]));
    const colours = draft.colours.map((c) => {
      const prev = prevColours.get(c.name);
      return {
        ...c,
        enabled: prev?.enabled ?? true,
        ...(prev?.primary ? { primary: true } : {}),
        ...(prev?.primary && prev.primaryView ? { primaryView: prev.primaryView } : {}),
      };
    });
    const sizes = draft.sizes.map((s) => ({ ...s, enabled: prevSizes.get(s.name) ?? true }));

    // Note: name & description are deliberately NOT updated, they may be
    // admin-edited. Only refresh the S&S-owned media/price/inventory fields.
    const { error } = await supabase
      .from("products")
      .update({
        photos: asJson(draft.photos),
        colours: asJson(colours),
        sizes: asJson(sizes),
        wholesale_cost: draft.wholesaleCost,
        // Own prices live in here too, so add to it rather than replace it.
        pricing_rules: asJson({ ...rulesObject(prod.pricing_rules), costs: draft.costs }),
        stock_status: draft.stockStatus,
        ss_style_name: draft.ssStyleName,
        ss_last_synced_at: new Date().toISOString(),
      })
      .eq("id", id);
    if (error) return { error: error.message };

    refreshPrices();
    return { ok: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Sync failed" };
  }
}

type LiveCheckRow = PriceableProduct & {
  id: string;
  name: string;
  category_id: string | null;
  subcategory_id: string | null;
};

const LIVE_CHECK_COLUMNS =
  "id, name, is_active, category_id, subcategory_id, wholesale_cost, pricing_rules, allowed_decoration_method_ids";

/** "a category, a print area and a price" */
const listOf = (items: string[]) =>
  items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : (items[0] ?? "");

/**
 * What each product still needs before customers can order it: shown in the
 * shop it has to land in a category, open in the designer (a print area), and
 * be quoted (a ticked decoration method with a price). Empty list = ready.
 */
async function liveGaps(rows: LiveCheckRow[], ctx: PricingContext): Promise<Map<string, string[]>> {
  if (rows.length === 0) return new Map();
  const supabase = requireSupabaseServiceClient();
  const { data: areas } = await supabase
    .from("print_areas")
    .select("product_id")
    .in("product_id", rows.map((r) => r.id));
  const withArea = new Set((areas ?? []).map((a) => a.product_id));
  return new Map(
    rows.map((r) => {
      const gaps = sellGaps(r, ctx);
      return [r.id, withArea.has(r.id) ? gaps : [...gaps, "a print area"]];
    }),
  );
}

/** The gaps that live on the product row itself (print areas are their own table). */
function sellGaps(r: LiveCheckRow, ctx: PricingContext): string[] {
  const gaps: string[] = [];
  if (!r.category_id && !r.subcategory_id) gaps.push("a category");
  if (!r.allowed_decoration_method_ids?.length) gaps.push("a decoration method");
  else if (!pricingForProduct(r, ctx)) gaps.push("a price");
  return gaps;
}

export async function setProductFlagsAction(
  id: string,
  flags: { isActive?: boolean; isFeatured?: boolean }
): Promise<{ ok?: boolean; error?: string }> {
  await requirePermission("products.manage");
  const supabase = requireSupabaseServiceClient();

  // Going live needs everything a customer touches; nothing else checks this.
  if (flags.isActive) {
    const [{ data: row }, ctx] = await Promise.all([
      supabase.from("products").select(LIVE_CHECK_COLUMNS).eq("id", id).maybeSingle(),
      getPricingContext(),
    ]);
    if (!row) return { error: "That product was removed." };
    const gaps = (await liveGaps([row], ctx)).get(row.id) ?? [];
    if (gaps.length) return { error: `Not ready to go live. It needs ${listOf(gaps)}.` };
  }

  const patch: ProductUpdate = {};
  if (flags.isActive !== undefined) patch.is_active = flags.isActive;
  if (flags.isFeatured !== undefined) patch.is_featured = flags.isFeatured;

  const { error } = await supabase.from("products").update(patch).eq("id", id);
  if (error) return { error: error.message };

  revalidatePath("/admin/products");
  if (flags.isActive !== undefined) refreshCatalog();
  else revalidatePath("/shop");
  return { ok: true };
}

/**
 * Permanently remove a product (products.manage). Print areas cascade. Past
 * orders keep their line items (product_name is a snapshot, product_id goes
 * null via ON DELETE SET NULL), and saved designs keep their art but lose the
 * product link, so they can no longer be reopened in the designer.
 */
export async function deleteProductAction(id: string): Promise<{ ok?: boolean; error?: string }> {
  await requirePermission("products.manage");
  const supabase = requireSupabaseServiceClient();

  const { data, error } = await supabase.from("products").delete().eq("id", id).select("id");
  if (error) return { error: error.message };
  if (!data?.length) return { error: "That product was already removed." };

  revalidatePath("/admin/products");
  revalidatePath("/admin/pricing");
  refreshCatalog();
  return { ok: true };
}

/** How many orders and saved designs point at a product, for the delete dialog. */
export async function productUsageAction(id: string): Promise<{ orders: number; designs: number }> {
  await requirePermission("products.manage");
  const supabase = requireSupabaseServiceClient();
  const [lines, designs] = await Promise.all([
    supabase.from("line_items").select("order_id").eq("product_id", id),
    supabase.from("designs").select("id", { count: "exact", head: true }).eq("product_id", id),
  ]);
  const orders = new Set((lines.data ?? []).map((l) => l.order_id)).size;
  return { orders, designs: designs.count ?? 0 };
}

/**
 * Hide or publish many products at once. Same rule as the single toggle: a
 * product that isn't ready can't go live, so those are skipped and named
 * (with what they need) rather than failing the whole batch.
 */
export async function setProductsActiveAction(
  ids: string[],
  active: boolean,
): Promise<{ changed?: number; skipped?: string[]; error?: string }> {
  await requirePermission("products.manage");
  if (ids.length === 0) return { changed: 0, skipped: [] };
  const supabase = requireSupabaseServiceClient();

  let targetIds = ids;
  const skipped: string[] = [];
  if (active) {
    const [{ data: rows, error }, ctx] = await Promise.all([
      supabase.from("products").select(LIVE_CHECK_COLUMNS).in("id", ids),
      getPricingContext(),
    ]);
    if (error) return { error: error.message };
    // Only the ones going live are checked; a live one stays as it is.
    const hidden = (rows ?? []).filter((r) => !r.is_active);
    const gaps = await liveGaps(hidden, ctx);
    targetIds = [];
    for (const row of hidden) {
      const missing = gaps.get(row.id) ?? [];
      if (missing.length === 0) targetIds.push(row.id);
      else skipped.push(`${row.name} (needs ${listOf(missing)})`);
    }
    if (targetIds.length === 0) return { changed: 0, skipped };
  }

  // Only rows actually flipping, so the count in the toast is the real change.
  const { data, error } = await supabase
    .from("products")
    .update({ is_active: active })
    .in("id", targetIds)
    .eq("is_active", !active)
    .select("id");
  if (error) return { error: error.message };

  revalidatePath("/admin/products");
  refreshCatalog();
  return { changed: data?.length ?? 0, skipped };
}

/** Permanently remove many products. See deleteProductAction for what cascades. */
export async function deleteProductsAction(ids: string[]): Promise<{ deleted?: number; error?: string }> {
  await requirePermission("products.manage");
  if (ids.length === 0) return { deleted: 0 };
  const supabase = requireSupabaseServiceClient();

  const { data, error } = await supabase.from("products").delete().in("id", ids).select("id");
  if (error) return { error: error.message };

  revalidatePath("/admin/products");
  revalidatePath("/admin/pricing");
  refreshCatalog();
  return { deleted: data?.length ?? 0 };
}

/** How many orders and saved designs point at any of these products. */
export async function productsUsageAction(ids: string[]): Promise<{ orders: number; designs: number }> {
  await requirePermission("products.manage");
  if (ids.length === 0) return { orders: 0, designs: 0 };
  const supabase = requireSupabaseServiceClient();
  const [lines, designs] = await Promise.all([
    supabase.from("line_items").select("order_id").in("product_id", ids),
    supabase.from("designs").select("id", { count: "exact", head: true }).in("product_id", ids),
  ]);
  const orders = new Set((lines.data ?? []).map((l) => l.order_id)).size;
  return { orders, designs: designs.count ?? 0 };
}

export interface PrintAreaInput {
  id?: string;
  name: string;
  view: "front" | "back" | "left_sleeve" | "right_sleeve" | "sleeve";
  position: { x: number; y: number; width: number; height: number };
  maxWidthIn: number;
  maxHeightIn: number;
  pxPerInch: number;
  displayOrder: number;
  /** Per-size-range max dims (Youth/XS prints smaller than 3XL), admin-facing. */
  sizeLimits?: { label: string; maxWidthIn: number; maxHeightIn: number }[];
}

/** Replace a product's print areas with the supplied set. */
export async function savePrintAreasAction(
  productId: string,
  areas: PrintAreaInput[]
): Promise<{ ok?: boolean; error?: string }> {
  await requirePermission("products.manage");
  const supabase = requireSupabaseServiceClient();

  if (areas.length === 0) {
    const { data: prod } = await supabase.from("products").select("is_active").eq("id", productId).maybeSingle();
    if (prod?.is_active) return { error: "This product is live, so it needs a print area. Hide it first." };
  }

  const cleanLimits = (rows: PrintAreaInput["sizeLimits"]) =>
    (rows ?? [])
      .slice(0, 10)
      .map((r) => ({
        label: String(r.label ?? "").slice(0, 30).trim(),
        maxWidthIn: Number(r.maxWidthIn),
        maxHeightIn: Number(r.maxHeightIn),
      }))
      .filter((r) => r.label && r.maxWidthIn > 0 && r.maxHeightIn > 0);

  // Replace-all: delete existing, insert new (simple + correct for a small set).
  const { error: delErr } = await supabase.from("print_areas").delete().eq("product_id", productId);
  if (delErr) return { error: delErr.message };

  if (areas.length) {
    // size_limits joins the insert only when some area actually has rows, so
    // saving keeps working on a database where migration 0016 hasn't run yet
    // (typing limits there surfaces the missing-column error in the toast).
    const anyLimits = areas.some((a) => cleanLimits(a.sizeLimits).length > 0);
    const rows = areas.map((a) => ({
      product_id: productId,
      name: a.name,
      view: a.view,
      position: asJson(a.position),
      max_width_in: a.maxWidthIn,
      max_height_in: a.maxHeightIn,
      px_per_inch: a.pxPerInch,
      display_order: a.displayOrder,
      ...(anyLimits ? { size_limits: asJson(cleanLimits(a.sizeLimits)) } : {}),
    }));
    const { error } = await supabase.from("print_areas").insert(rows);
    if (error) return { error: error.message };
  }

  revalidatePath(`/admin/products/${productId}`);
  return { ok: true };
}
