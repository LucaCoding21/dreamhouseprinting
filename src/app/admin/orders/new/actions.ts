"use server";

import { normalizeCharges } from "@/lib/orders/priceBreakdown";
import { revalidatePath } from "next/cache";
import { requirePermission, getProfile } from "@/lib/auth";
import { requireSupabaseServiceClient } from "@/lib/supabase/service";
import { sendOrderStatusEmail } from "@/lib/notify";
import { inBackground } from "@/lib/background";
import { roundCents } from "@/lib/money";
import { rushTierFee } from "@/lib/pricing/turnaroundSettings";
import { loadStandardWindow, placementTurnaround, syncProductionClock, writeTurnaround } from "@/lib/orders/turnaroundServer";
import type { Json } from "@/lib/db/types";
import type { OrderStatus } from "@/lib/db/rows";
import type { DecorationSpot } from "../actions";
import { MANUAL_ORDER_STATUSES, type CustomerHit, type ManualOrderInput } from "./shared";

const asJson = (v: unknown) => v as unknown as Json;

/**
 * Type-ahead lookup for the "existing customer" picker. Gated on orders.edit
 * (the same permission the rest of this flow needs) so a staff member who can
 * write orders can always find the person the order is for.
 */
export async function searchCustomersAction(
  query: string
): Promise<{ customers?: CustomerHit[]; error?: string }> {
  await requirePermission("orders.edit");
  const service = requireSupabaseServiceClient();

  // PostgREST's `or` filter is comma/paren delimited, so those characters (plus
  // the wildcards) have to come out of the raw input before it is interpolated.
  const q = query.replace(/[,()%*\\]/g, " ").trim();
  if (q.length < 2) return { customers: [] };

  const { data, error } = await service
    .from("profiles")
    .select("id, name, email, phone, addresses")
    .eq("role", "customer")
    .or(`name.ilike.%${q}%,email.ilike.%${q}%`)
    .order("name")
    .limit(10);
  if (error) return { error: error.message };

  const customers: CustomerHit[] = (data ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    email: p.email,
    phone: p.phone,
    address: (((p.addresses ?? []) as CustomerHit["address"][])[0] ?? null) as CustomerHit["address"],
  }));
  return { customers };
}

const sumSizes = (sq: Record<string, number>) =>
  Object.values(sq).reduce((a, b) => a + (Number(b) > 0 ? Number(b) : 0), 0);

const money = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : null);

/** Clean a size map down to whole positive quantities. */
function cleanSizes(sq: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [size, qty] of Object.entries(sq ?? {})) {
    const key = size.trim();
    const n = Math.floor(Number(qty));
    if (key && Number.isFinite(n) && n > 0) out[key] = n;
  }
  return out;
}

const str = (v: unknown, max = 120) => (typeof v === "string" ? v.slice(0, max) : "");

/** Coerce the client's print spec into clean DecorationSpot rows. */
function cleanSpots(spots: unknown): DecorationSpot[] {
  if (!Array.isArray(spots)) return [];
  return spots.slice(0, 8).map((s) => {
    const spot = (s ?? {}) as Partial<DecorationSpot>;
    return {
      location: str(spot.location),
      type: str(spot.type),
      widthIn: str(spot.widthIn, 10),
      heightIn: str(spot.heightIn, 10),
      colours: str(spot.colours, 20),
      pantones: Array.isArray(spot.pantones) ? spot.pantones.map((p) => str(p, 30)).filter(Boolean).slice(0, 12) : [],
      puff: !!spot.puff,
      spotProcess: !!spot.spotProcess,
    };
  });
}

/**
 * Create an order that never came through the website: Julian took it by phone,
 * DM or over the counter. Mirrors the checkout's placeOrderAction (same order
 * row shape, same pricing jsonb, same line_items + activity), minus the design
 * funnel: items are picked straight from the catalog or typed in freeform, and
 * the price is suggested from the product's prices but staff-editable.
 *
 * Order numbers and the public /o/{token} link are both assigned by the
 * database on insert (an assign_order_number trigger and a random default on
 * public_token), exactly as they are for a customer order.
 */
export async function createManualOrderAction(
  input: ManualOrderInput
): Promise<{ orderId?: string; orderNumber?: string; error?: string }> {
  await requirePermission("orders.edit");
  const service = requireSupabaseServiceClient();
  const profile = await getProfile();

  // ---- Customer -----------------------------------------------------------
  const name = input.customer?.name?.trim() ?? "";
  const email = input.customer?.email?.trim() ?? "";
  if (!name) return { error: "Add the customer's name." };
  // Optional (a walk-in may leave only a phone number); no email = no emails.
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return { error: "That customer email doesn't look right." };
  }
  const contactName = input.address.name?.trim() || name;
  const contactPhone = input.address.phone?.trim() || input.customer?.phone?.trim() || "";
  const company = input.address.company?.trim() || input.customer?.company?.trim() || null;

  let customerId: string | null = null;
  let guestEmail: string | null = email || null;
  if (input.customerId) {
    const { data: customer } = await service
      .from("profiles")
      .select("id, email")
      .eq("id", input.customerId)
      .maybeSingle();
    if (!customer) return { error: "That customer account no longer exists." };
    customerId = customer.id;
    // On an account order guest_email is only a per-order notification
    // override, so it stays null unless staff typed a different address
    // (same rule as updateOrderDetailsAction on the detail page).
    guestEmail = !email || email.toLowerCase() === (customer.email ?? "").trim().toLowerCase() ? null : email;
  }

  // ---- Items --------------------------------------------------------------
  const items = (input.items ?? [])
    .map((it) => ({ ...it, sizeQuantities: cleanSizes(it.sizeQuantities) }))
    .filter((it) => sumSizes(it.sizeQuantities) > 0);
  if (items.length === 0) return { error: "Add at least one item with a quantity." };
  for (const it of items) {
    if (!it.productName.trim()) return { error: "Every item needs a name or description." };
    if (money(it.unitPrice) === null) return { error: "Item prices must be zero or greater." };
  }

  // ---- Money (recomputed server-side, never trusted from the form) --------
  const shipping = money(input.shipping);
  const tax = money(input.tax);
  if (shipping === null || tax === null) return { error: "Shipping and tax must be zero or greater." };

  const subtotal = roundCents(
    items.reduce((sum, it) => sum + roundCents(it.unitPrice * sumSizes(it.sizeQuantities)), 0)
  );
  // Curve prices are all-inclusive, so a manual order carries no setup line.
  const setupFees = 0;
  // Rush is whatever the admin set: a flat dollar amount as-is, a percentage
  // recomputed here off the server-side subtotal.
  const rushValue =
    input.rush && Number.isFinite(Number(input.rush.value)) ? Math.max(0, Number(input.rush.value)) : 0;
  const rush =
    rushValue <= 0
      ? 0
      : input.rush!.type === "percent"
        ? rushTierFee(subtotal, setupFees, Math.min(500, rushValue))
        : roundCents(rushValue);
  const total = roundCents(subtotal + setupFees + rush + shipping + tax);

  // ---- Order row ----------------------------------------------------------
  const status: OrderStatus = MANUAL_ORDER_STATUSES.some((s) => s.value === input.status)
    ? input.status
    : "submitted";
  const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(input.dueDate ?? "") ? input.dueDate : null;

  // Written on pickup orders too: it is the only place a guest's name and phone
  // live, and the admin contact card reads them from here.
  const address = {
    name: contactName,
    company,
    phone: contactPhone,
    street: input.address.street?.trim() ?? "",
    unit: input.address.unit?.trim() ?? "",
    city: input.address.city?.trim() ?? "",
    prov: input.address.prov ?? "",
    postal: input.address.postal?.trim().toUpperCase() ?? "",
    country: "CA",
  };
  if (input.fulfillment === "ship" && !address.street) {
    return { error: "Add a shipping address, or switch this order to pickup." };
  }
  // Bill-to only exists when staff typed one; a blank card stays null so the
  // detail page and invoice keep treating the ship-to as the only address.
  const b = input.billing;
  const billingFields = {
    name: b?.name?.trim() ?? "",
    company: b?.company?.trim() ?? "",
    phone: b?.phone?.trim() ?? "",
    street: b?.street?.trim() ?? "",
    unit: b?.unit?.trim() ?? "",
    city: b?.city?.trim() ?? "",
    postal: b?.postal?.trim().toUpperCase() ?? "",
  };
  const billing = Object.values(billingFields).some(Boolean)
    ? { ...billingFields, company: billingFields.company || null, prov: b?.prov ?? "", country: "CA" }
    : null;

  const note = input.customerNote.trim();
  const notes = note
    ? [{ at: new Date().toISOString(), actor: profile?.name ?? "Staff", text: note }]
    : [];

  const { data: order, error: orderErr } = await service
    .from("orders")
    .insert({
      customer_id: customerId,
      guest_email: guestEmail,
      status,
      payment_status: "unpaid",
      pricing: asJson({
        subtotal,
        setupFees,
        rush,
        addons: 0,
        shipping,
        tax,
        discount: 0,
        total,
      }),
      due_date: dueDate,
      fulfillment_method: input.fulfillment,
      shipping_method: rush > 0 ? "rush" : "standard",
      shipping_address: asJson(address),
      billing_address: billing ? asJson(billing) : null,
      customer_notes: asJson(notes),
      sales_rep: profile?.name ?? null,
    })
    .select("id, order_number")
    .single();
  if (orderErr) return { error: orderErr.message };

  // ---- Line items ---------------------------------------------------------
  // The decorations blob carries the SAME spec the order detail page edits
  // (spots, finishing, supplier, per-line notes), so the created order opens
  // there with nothing lost and nothing to re-type.
  const lineRows = items.map((it, idx) => {
    const qty = sumSizes(it.sizeQuantities);
    return {
      order_id: order.id,
      product_id: it.kind === "catalog" ? it.productId : null,
      product_name: it.productName.trim(),
      colour: asJson({ name: it.colourName || null, hex: it.colourHex || null }),
      size_quantities: asJson(it.sizeQuantities),
      decoration_method_id: it.kind === "catalog" ? it.decorationMethodId : null,
      decorations: asJson({
        spots: cleanSpots(it.spots),
        bagging: !!it.bagging,
        sewnTags: !!it.sewnTags,
        priceConfirmed: false,
        supplier: str(it.supplier, 60),
        customerNotes: str(it.customerNotes, 2000),
        productionNotes: str(it.productionNotes, 2000),
        shippingNotes: str(it.shippingNotes, 2000),
        priceCharges: it.kind === "custom" ? normalizeCharges(it.priceCharges) : [],
        position: idx,
      }),
      unit_price: it.unitPrice,
      setup_fee: 0,
      line_total: roundCents(it.unitPrice * qty),
    };
  });

  const { data: insertedLines, error: liErr } = await service
    .from("line_items")
    .insert(lineRows)
    .select("id, decorations");
  if (liErr) {
    // Never leave a headless order behind when the items fail to write.
    await service.from("order_activity").delete().eq("order_id", order.id);
    await service.from("orders").delete().eq("id", order.id);
    return { error: liErr.message };
  }

  // Mockups uploaded while building the order: one pending proof per file,
  // pinned to its line (the same rows uploadProofsAction writes), so the
  // created order opens with the proof gate already satisfied for those
  // lines. Lines are matched back by the position we stamped above.
  const YEAR = 60 * 60 * 24 * 365;
  const lineIdByPos = new Map<number, string>();
  for (const li of insertedLines ?? []) {
    const pos = (li.decorations as { position?: number } | null)?.position;
    if (typeof pos === "number") lineIdByPos.set(pos, li.id);
  }
  const signed: { url: string; path: string }[] = [];
  const proofRows: { order_id: string; line_item_id: string | null; image: string; status: "pending"; created_by: string | null }[] = [];
  for (const [idx, it] of items.entries()) {
    for (const path of (it.mockupPaths ?? []).filter(Boolean)) {
      const { data } = await service.storage.from("proofs").createSignedUrl(path, YEAR);
      if (!data?.signedUrl) continue;
      signed.push({ url: data.signedUrl, path });
      proofRows.push({
        order_id: order.id,
        line_item_id: lineIdByPos.get(idx) ?? null,
        image: data.signedUrl,
        status: "pending",
        created_by: profile?.id ?? null,
      });
    }
  }
  if (proofRows.length > 0) {
    await service.from("proofs").insert(proofRows);
    await service
      .from("orders")
      .update({ official_mockups: asJson(signed) })
      .eq("id", order.id);
  }

  // An in-hands date typed here is a staff commitment; without one the order
  // counts the standard window from approval + payment. A phone order created
  // already approved and paid, or straight into production, starts counting now.
  await writeTurnaround(
    service,
    order.id,
    dueDate ? { kind: "date" } : placementTurnaround(await loadStandardWindow(service))
  );
  await syncProductionClock(service, order.id);

  await service.from("order_activity").insert({
    order_id: order.id,
    actor_id: profile?.id ?? null,
    actor_name: profile?.name ?? "Staff",
    type: "order_created",
    detail: asJson({
      via: "admin_manual",
      note: "Order created manually by staff",
      status,
      total,
      items: lineRows.length,
      guest: !customerId,
    }),
  });

  // Optional, and off by default: a phone order is usually confirmed on the
  // phone. Never fail the created order over mail.
  if (input.sendConfirmation && (email || customerId)) {
    inBackground("manual order confirmation", () => sendOrderStatusEmail(order.id, "submitted"));
  }

  revalidatePath("/admin/orders");
  revalidatePath("/admin");
  return { orderId: order.id, orderNumber: order.order_number ?? undefined };
}
