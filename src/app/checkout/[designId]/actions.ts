"use server";

import { requireSupabaseServiceClient } from "@/lib/supabase/service";
import { calcTax } from "@/lib/pricing/tax";
import { resolveTaxProvince } from "@/lib/orders/pricingMath";
import { roundCents, formatCAD } from "@/lib/money";
import { sendOrderStatusEmail, notifyJulian } from "@/lib/notify";
import { inBackground } from "@/lib/background";
import { rushFee } from "@/lib/pricing/rush";
import { rushTierFee, rushTierForDays } from "@/lib/pricing/turnaroundSettings";
import { loadTurnaroundSettings, placementTurnaround, writeTurnaround } from "@/lib/orders/turnaroundServer";
import { businessDaysBetween, shopToday, standardWindowFrom } from "@/lib/orders/turnaround";
import { colourCountFromText } from "@/lib/pricing/quote";
import { decorationForMethodSlug, piecesFromSizes, priceJob, type QuotePrint } from "@/lib/pricing/recipe";
import { getPricingContext, pricingForProduct } from "@/lib/pricing/recipeServer";
import { resolveCheckoutAuth } from "./context";
import { isUnderMinimum, minimumOrderMessage } from "@/lib/orders/minimum";
import { getMinimumOrderQty } from "@/lib/orders/minimumServer";
import type { Json } from "@/lib/db/types";

const asJson = (v: unknown) => v as unknown as Json;

/** Shown on the cart row and returned by checkout when this browser can't open the design. */
const DESIGN_UNREACHABLE =
  "This design was saved on another browser or has expired. Remove it or start a new one.";

const outOfStockMessage = (name: string | null | undefined) =>
  `${name || "This item"} is out of stock right now, so we can't take this order. Remove it or pick another product.`;

interface GuestContact {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  company?: string;
  street?: string;
  city?: string;
  province?: string;
  postal?: string;
}

interface StoredColorway {
  colourName?: string;
  colourHex?: string | null;
  sizeQuantities?: Record<string, number>;
  quantity?: number;
  unitPrice?: number;
  lineTotal?: number;
}

interface StoredAddress {
  name?: string;
  company?: string | null;
  phone?: string;
  street?: string;
  city?: string;
  prov?: string;
  postal?: string;
  country?: string;
}
interface StoredSnapshot {
  unitPrice?: number;
  subtotal?: number;
  setupTotal?: number;
  total?: number;
  quantity?: number;
  /** Colour count the designer priced with (provisional; artist confirms). */
  inkColours?: number;
  /** Rush request. New designs store the chosen tier; designs saved before rush
   *  tiers existed carry the legacy flat-rush boolean. */
  rush?: boolean | { days?: number; pct?: number; fee?: number } | null;
  /** Requested in-hand date (YYYY-MM-DD) from the designer's "Pick a date". */
  neededBy?: string | null;
  /** Free-text note the customer left in the designer. */
  customerNote?: string | null;
  decorationSpots?: {
    view?: string;
    location?: string;
    type?: string;
    widthIn?: string;
    heightIn?: string;
    colours?: string;
  }[];
}

/**
 * Pre-fill the admin decoration sheet (line_items.decorations) from the spec
 * the designer derived, real measured print size + colour count, so the
 * artist starts from real values instead of blanks. Returns null when the
 * design predates the spec (the sheet then starts empty, as before).
 */
function decorationsFromSnapshot(snap: StoredSnapshot) {
  const spots = (snap.decorationSpots ?? [])
    .filter((s) => s.location || s.view)
    .map((s) => ({
      location: s.location || s.view || "",
      type: s.type ?? "",
      widthIn: s.widthIn ?? "",
      heightIn: s.heightIn ?? "",
      colours: s.colours ?? "",
      pantones: [] as string[],
      puff: false,
      spotProcess: false,
    }));
  if (spots.length === 0) return null;
  return { spots, bagging: false, sewnTags: false, priceConfirmed: false };
}

export interface CheckoutContactInput {
  designId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  company?: string;
  street: string;
  city: string;
  province: string;
  postal: string;
}

/**
 * Persist the checkout contact + shipping address to the customer's profile so
 * it prefills next time and feeds the Order once it's placed. The Order itself
 * is created later in the funnel (after shipping + payment), so this only writes
 * the profile, abandoning here leaves no half-built order behind.
 */
export async function saveContactAction(
  input: CheckoutContactInput
): Promise<{ ok?: boolean; error?: string }> {
  const auth = await resolveCheckoutAuth(input.designId);
  if (!auth) return { error: DESIGN_UNREACHABLE };
  if (input.phone.replace(/\D/g, "").length < 10) return { error: "Enter your phone number with the area code." };
  const service = requireSupabaseServiceClient();

  const fullName = `${input.firstName} ${input.lastName}`.replace(/\s+/g, " ").trim();

  if (auth.isGuest) {
    // Guests have no profile, so their contact + address lives on the design.
    const { error } = await service
      .from("designs")
      .update({
        guest_contact: asJson({
          firstName: input.firstName.trim(),
          lastName: input.lastName.trim(),
          email: input.email.trim(),
          phone: input.phone.trim(),
          company: input.company?.trim() || "",
          street: input.street.trim(),
          city: input.city.trim(),
          province: input.province,
          postal: input.postal.trim().toUpperCase(),
        }),
        lead_email: input.email.trim() || null,
      })
      .eq("id", input.designId)
      .eq("guest_token", auth.guestToken!);
    if (error) return { error: error.message };
    return { ok: true };
  }

  const address = {
    label: "Primary",
    name: fullName,
    company: input.company?.trim() || null,
    phone: input.phone.trim(),
    street: input.street.trim(),
    city: input.city.trim(),
    prov: input.province,
    postal: input.postal.trim().toUpperCase(),
    country: "CA",
  };

  const { error } = await service
    .from("profiles")
    .update({
      name: fullName || null,
      phone: input.phone.trim() || null,
      addresses: asJson([address]),
    })
    .eq("id", auth.userId!);
  if (error) return { error: error.message };

  return { ok: true };
}

export interface PlaceOrderInput {
  designId: string;
  /** Pickup at the shop vs ship to the saved address (both free). */
  fulfillment: "ship" | "pickup";
  /**
   * Legacy per-design checkout funnel only. "rush" here still means
   * "requested, fee quoted on the proof" with no automatic surcharge.
   */
  turnaround?: "standard" | "rush";
  /** Customer's requested in-hand date (YYYY-MM-DD), only on a rush. */
  neededBy?: string | null;
  /**
   * The priced rush tier chosen at checkout, or null for "no rush". Rush is an
   * order-level ask, so the cart sends it per placement rather than reading it
   * off the design.
   *
   * Presence is what makes it authoritative: `undefined` (key absent) falls back
   * to the design's price snapshot, which is how designs saved back when the
   * designer owned the rush box still get their fee. An explicit `null` means
   * the customer declined rush at checkout and beats any stale snapshot value.
   */
  rushTier?: { days: number; pct: number } | null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

type SavedDesign = {
  product_id: string | null;
  colour: Json | null;
  colorways: Json | null;
  size_quantities: Json | null;
  price_snapshot: Json | null;
  decoration_method_id: string | null;
};

/**
 * What a saved design costs right now, the way the order is placed: off the
 * live prices, never the numbers the browser remembered. The cart shows this
 * too, so what it says is what gets ordered.
 */
async function priceSavedDesign(service: ReturnType<typeof requireSupabaseServiceClient>, design: SavedDesign) {
  const snap = (design.price_snapshot ?? {}) as StoredSnapshot;

  // One line item per garment colourway. Built up front because the combined
  // quantity across colourways is what the job is priced at.
  const rawColorways = (design.colorways ?? []) as StoredColorway[];
  const legacySizes = (design.size_quantities ?? {}) as Record<string, number>;
  const legacyColour = (design.colour ?? {}) as { name?: string; hex?: string | null };
  const cwQuantity = (cw: StoredColorway) => {
    const fromSizes = Object.values(cw.sizeQuantities ?? {}).reduce(
      (s, n) => s + (Number(n) > 0 ? Number(n) : 0),
      0
    );
    return fromSizes > 0 ? fromSizes : Math.max(0, Number(cw.quantity ?? 0));
  };
  const colorways: StoredColorway[] = rawColorways.length
    ? rawColorways
    : [
        {
          colourName: legacyColour.name,
          colourHex: legacyColour.hex ?? null,
          sizeQuantities: legacySizes,
          quantity: Object.values(legacySizes).reduce((s, n) => s + (Number(n) > 0 ? Number(n) : 0), 0),
        },
      ];
  const colourwayQtys = colorways.map(cwQuantity);
  const combinedQty = colourwayQtys.reduce((s, n) => s + n, 0);

  // What the product costs, and how this design is decorated. Independent
  // reads, so they go out together.
  const [{ data: product }, { data: method }, pricingContext] = await Promise.all([
    design.product_id
      ? service
          .from("products")
          .select(
            "name, lead_time_days, stock_status, wholesale_cost, pricing_rules, allowed_decoration_method_ids"
          )
          .eq("id", design.product_id)
          .single()
      : Promise.resolve({ data: null }),
    design.decoration_method_id
      ? service.from("decoration_methods").select("slug").eq("id", design.decoration_method_id).maybeSingle()
      : Promise.resolve({ data: null }),
    getPricingContext(),
  ]);

  // The prints the designer priced with: one per decorated ZONE, each with its
  // OWN colour count, because Julian charges each print separately. A side can
  // hold several zones (a left chest beside a full front) and each is its own
  // print. All of it is provisional (the artist confirms the real screen count
  // at proofing and nothing is charged before the invoice), so we mirror the
  // designer here.
  //
  // Falls back to the whole-job colour count for designs saved before the spec
  // carried per-spot colours, which reproduces the old whole-job pricing.
  const inkColours = Math.max(1, Number(snap.inkColours ?? 1) || 1);
  const spots = (snap.decorationSpots ?? []).filter((s) => s.location || s.view);
  const prints: QuotePrint[] = spots.length
    ? spots.map((s) => ({ colours: colourCountFromText(s.colours, inkColours) }))
    : [{ colours: inkColours }];

  // Price it here, the way the designer does, off the live recipe. Setup and
  // shipping are inside the per-piece price, so there is no setup line.
  const pricing = product ? pricingForProduct(product, pricingContext) : null;
  // Each colour is its own line, priced on its own sizes.
  const unitPrices = colorways.map((cw) =>
    pricing
      ? priceJob(pricing, {
          qty: Math.max(combinedQty, 1),
          pieces: piecesFromSizes(cw.colourName, cw.sizeQuantities ?? {}),
          prints,
          decoration: decorationForMethodSlug(method?.slug) ?? pricing.decorations[0],
        }).perUnit
      : // The product was deleted or lost its price since the design was saved:
        // honour the estimate the customer was shown.
        Number(snap.unitPrice ?? 0)
  );
  const setup = pricing ? 0 : Number(snap.setupTotal ?? 0);

  // Each colourway's price on its own quantity,
  // matching the designer's grand subtotal (round per line, then sum).
  const subtotal = roundCents(
    colourwayQtys.reduce((s, q, i) => s + roundCents(unitPrices[i] * q), 0)
  );

  return { snap, colorways, colourwayQtys, combinedQty, product, unitPrices, setup, subtotal };
}

export type CartQuote =
  | {
      designId: string;
      issue?: "out_of_stock";
      quantity: number;
      total: number;
      colourSummary: string;
      /** Email typed when the design was saved, so the cart can prefill it. */
      leadEmail: string | null;
    }
  | { designId: string; issue: "missing" };

/**
 * Fresh numbers for the cart's rows, plus what would stop each one ordering:
 * a design this browser can't open (guest cookie gone, saved elsewhere) or a
 * product that went out of stock.
 */
export async function cartQuotesAction(designIds: string[]): Promise<CartQuote[]> {
  const service = requireSupabaseServiceClient();
  return Promise.all(
    designIds.slice(0, 20).map(async (designId): Promise<CartQuote> => {
      if (!(await resolveCheckoutAuth(designId))) return { designId, issue: "missing" };
      const { data: design } = await service
        .from("designs")
        .select("product_id, colour, colorways, size_quantities, price_snapshot, decoration_method_id, lead_email")
        .eq("id", designId)
        .maybeSingle();
      if (!design) return { designId, issue: "missing" };
      const p = await priceSavedDesign(service, design);
      const active = p.colorways.filter((_, i) => p.colourwayQtys[i] > 0);
      return {
        designId,
        ...(p.product?.stock_status === "out_of_stock" ? { issue: "out_of_stock" as const } : {}),
        quantity: p.combinedQty,
        total: roundCents(p.subtotal + p.setup),
        colourSummary:
          active.length > 1
            ? `${active.length} colours · ${p.combinedQty} pcs`
            : `${active[0]?.colourName ?? ""} · ${p.combinedQty} pcs`,
        leadEmail: design.lead_email ?? null,
      };
    })
  );
}

type PriorOrder = { orderId: string; orderNumber?: string; publicToken?: string };

/** The order already placed for a design, if any. */
async function findPriorOrder(
  service: ReturnType<typeof requireSupabaseServiceClient>,
  designId: string
): Promise<PriorOrder | null> {
  const { data: priorLine } = await service
    .from("line_items")
    .select("order_id")
    .eq("design_id", designId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!priorLine?.order_id) return null;
  const { data: priorOrder } = await service
    .from("orders")
    .select("id, order_number, public_token")
    .eq("id", priorLine.order_id)
    .maybeSingle();
  if (!priorOrder) return null;
  return {
    orderId: priorOrder.id,
    orderNumber: priorOrder.order_number ?? undefined,
    publicToken: priorOrder.public_token ?? undefined,
  };
}

// A claimed design with no order after this long was left by a request that
// died between the claim and the insert; a later submit may take it over.
const STALE_CLAIM_MS = 30_000;

/**
 * Take the design for this request, atomically: only one UPDATE can move it
 * off "draft", so two tabs submitting the same cart can't both create an order.
 * Losing the race returns the winner's order once it exists.
 */
async function claimDesign(
  service: ReturnType<typeof requireSupabaseServiceClient>,
  designId: string,
  auth: { isGuest: boolean; userId: string | null; guestToken: string | null },
  from: { status: string; updatedAt?: string }
): Promise<boolean> {
  let q = service.from("designs").update({ status: "submitted" }).eq("id", designId).eq("status", from.status);
  if (from.updatedAt) q = q.eq("updated_at", from.updatedAt);
  q = auth.isGuest ? q.eq("guest_token", auth.guestToken!) : q.eq("customer_id", auth.userId!);
  const { data } = await q.select("id");
  return !!data?.length;
}

/**
 * Take the design for this request, atomically: only one UPDATE can move it
 * off "draft", so two tabs submitting the same cart can't both create an order.
 * Losing the race returns the winner's order once it exists.
 */
async function claimOrFindOrder(
  service: ReturnType<typeof requireSupabaseServiceClient>,
  designId: string,
  auth: { isGuest: boolean; userId: string | null; guestToken: string | null }
): Promise<{ claimed: true } | { claimed: false; prior: PriorOrder | null }> {
  if (await claimDesign(service, designId, auth, { status: "draft" })) return { claimed: true };

  // Someone else holds it. Their order lands within a second or two.
  for (let i = 0; i < 12; i++) {
    const prior = await findPriorOrder(service, designId);
    if (prior) return { claimed: false, prior };
    await new Promise((r) => setTimeout(r, 400));
  }

  // Still no order. The holder either gave the design back (its insert failed)
  // or died between claim and insert. Take a stale claim over by
  // compare-and-set on updated_at, which the touch trigger bumps, so only one
  // taker wins.
  const { data: row } = await service.from("designs").select("status, updated_at").eq("id", designId).maybeSingle();
  if (row?.status === "draft" && (await claimDesign(service, designId, auth, { status: "draft" }))) {
    return { claimed: true };
  }
  if (
    row?.status === "submitted" &&
    Date.now() - new Date(row.updated_at).getTime() > STALE_CLAIM_MS &&
    (await claimDesign(service, designId, auth, { status: "submitted", updatedAt: row.updated_at }))
  ) {
    return { claimed: true };
  }
  return { claimed: false, prior: null };
}

/**
 * The end of the checkout funnel: turns the saved design + the profile's
 * contact/address into a real Order (this is where the order number, a plain
 * 1000+ integer, is finally assigned by a DB trigger). Tax is computed from the saved province; shipping is free
 * for now. No payment is taken, the order lands as submitted/unpaid for Julian
 * to review and proof.
 */
export async function placeOrderAction(
  input: PlaceOrderInput
): Promise<{ orderId?: string; orderNumber?: string; publicToken?: string; isGuest?: boolean; error?: string }> {
  const auth = await resolveCheckoutAuth(input.designId);
  if (!auth) return { error: DESIGN_UNREACHABLE };
  const service = requireSupabaseServiceClient();

  const { data: design } = await service
    .from("designs")
    .select("id, name, status, product_id, colour, colorways, size_quantities, price_snapshot, decoration_method_id, guest_contact")
    .eq("id", input.designId)
    .single();
  if (!design) return { error: DESIGN_UNREACHABLE };

  // Idempotency: a back-button resubmit or a cart retry must not create a
  // second order (and a second batch of emails). Return the order already
  // placed for this design. The claim below closes the same-moment race.
  if (design.status === "submitted") {
    const prior = await findPriorOrder(service, design.id);
    if (prior) return { ...prior, isGuest: auth.isGuest };
  }

  // Independent reads, sent together: the profile (members), the live price,
  // the minimum, and the ready window.
  const [{ data: profile }, priced, minQty, turnaroundSettings] = await Promise.all([
    auth.isGuest
      ? Promise.resolve({ data: null })
      : service.from("profiles").select("addresses").eq("id", auth.userId!).single(),
    // The snapshot the designer wrote is the customer-facing estimate + print
    // spec ONLY. The money actually charged (approve-and-pay bills pricing.total)
    // is rebuilt here from the product's authoritative pricing rules, so a
    // tampered save cannot place a real job at a fake price.
    priceSavedDesign(service, design),
    getMinimumOrderQty(),
    loadTurnaroundSettings(service),
  ]);
  const standardWindow = standardWindowFrom(turnaroundSettings);

  // Contact + shipping address: the profile for logged-in customers, the
  // design's guest_contact for guests (who have no profile).
  let address: StoredAddress | null;
  let guestEmail: string | null = null;
  if (auth.isGuest) {
    const gc = (design.guest_contact ?? {}) as GuestContact;
    const fullName = `${gc.firstName ?? ""} ${gc.lastName ?? ""}`.replace(/\s+/g, " ").trim();
    guestEmail = gc.email?.trim() || null;
    address = gc.street
      ? {
          name: fullName,
          company: gc.company || null,
          phone: gc.phone || "",
          street: gc.street,
          city: gc.city || "",
          prov: gc.province || "",
          postal: gc.postal || "",
          country: "CA",
        }
      : null;
  } else {
    address = (((profile?.addresses ?? []) as StoredAddress[])[0] ?? null) as StoredAddress | null;
  }
  if (!address?.street) return { error: "Add your contact details first." };

  const { snap, colorways, colourwayQtys, combinedQty, product, unitPrices, setup, subtotal } = priced;

  // Julian can't buy the blank, so the shop can't promise the job.
  if (product?.stock_status === "out_of_stock") return { error: outOfStockMessage(product.name) };

  // Self-serve minimum, enforced here and not only in the UI: the cart and the
  // designer both block early, but a stale cart item or a hand-crafted request
  // must not be able to place a run smaller than Julian's production can take.
  // Admin-created orders never pass through this action.
  if (isUnderMinimum(combinedQty, minQty)) return { error: minimumOrderMessage(combinedQty, minQty) };

  // Flag when the trustworthy server number departs from the client estimate by
  // more than a rounding cent so admin can see the estimate was superseded.
  const snapBasis = Number(snap.subtotal ?? 0) + Number(snap.setupTotal ?? 0);
  const serverRepriced = Math.abs(subtotal + setup - snapBasis) > 0.05;

  // Rush. The checkout's "I just want it sooner" tiers carry a real percentage
  // surcharge, recomputed here off the SERVER subtotal (never the client's fee)
  // so a tampered request can only change which tier was asked for, not the
  // math. A bare requested date adds nothing, the shop quotes that on the proof.
  //
  // The caller wins when it sends the field at all (see PlaceOrderInput.rushTier).
  // Only when it stays silent do we read the design's snapshot, which is what
  // keeps designs saved while the designer owned the rush box working, including
  // the pre-tiers flat-rush boolean at its old 50% rate.
  const snapRush = snap.rush ?? null;
  const snapTier =
    snapRush && typeof snapRush === "object" && Number(snapRush.pct) > 0
      ? { days: Math.max(0, Math.round(Number(snapRush.days) || 0)), pct: Number(snapRush.pct) }
      : null;
  const fromInput = input.rushTier !== undefined;
  // When the caller owns the ask, the tier is looked up in the shop's own
  // settings, never taken from the request: a picked date is charged the tier
  // it lands in (the same rule the cart shows), and a picked tier is matched by
  // its day count so a tampered percentage can't lower the fee.
  const inputDate = ISO_DATE.test(input.neededBy ?? "") ? input.neededBy! : null;
  if (fromInput && inputDate && inputDate < shopToday()) {
    return { error: "That date has passed. Pick a new one." };
  }
  let rushTier: { days: number; pct: number } | null = snapTier;
  if (fromInput) {
    rushTier = null;
    if (inputDate) {
      const { tier } = rushTierForDays(businessDaysBetween(shopToday(), inputDate), turnaroundSettings);
      if (tier) rushTier = { days: tier.days, pct: tier.pct };
    } else if (input.rushTier) {
      const days = Math.round(Number(input.rushTier.days) || 0);
      const tier = turnaroundSettings.rushTiers.find((t) => t.days === days);
      if (!tier) return { error: "Rush options just changed. Refresh the page and pick again." };
      rushTier = { days: tier.days, pct: tier.pct };
    }
  }
  const rush = rushTier
    ? rushTierFee(subtotal, setup, rushTier.pct)
    : fromInput
      ? 0
      : rushFee(subtotal, setup, snapRush === true);
  // Picked up at the shop, so it is sold in BC whatever the customer's address.
  const province = resolveTaxProvince({ prov: address.prov, fulfillmentMethod: input.fulfillment }).code;
  const tax = calcTax(subtotal + setup + rush, province).total;
  const shipping = 0;
  const total = roundCents(subtotal + setup + rush + shipping + tax);

  // The customer's picked need-by date IS the order's target date, so it drives
  // due_date (otherwise there is none until approval + payment). Same authority rule as
  // the tier above: a caller that owns the rush ask owns the date with it, so a
  // stale snapshot date can't resurrect a deadline the customer just cleared.
  // Only trust a well-formed YYYY-MM-DD so a tampered request can't write garbage.
  const neededBy = ISO_DATE.test(input.neededBy ?? "")
    ? input.neededBy!
    : !fromInput && ISO_DATE.test(snap.neededBy ?? "")
      ? snap.neededBy!
      : null;
  const rushRequested = input.turnaround === "rush" || !!rushTier || !!neededBy;
  // No date at placement unless the customer picked one: the order counts
  // business days from approval + payment (lib/orders/turnaround.ts), and
  // due_date is stamped when that count starts.
  const dueDate = neededBy;

  const notes: { at: string; actor: string; text: string }[] = [];
  if (rushRequested) {
    // Rendered where notes use whitespace-pre-wrap, so one fact per line
    // reads as a scannable list. No bullet glyphs: the orders list previews
    // the first line and Julian wants no separator characters anywhere.
    const lines = [
      rushTier
        ? neededBy
          ? `Rush requested: their date needs the ${rushTier.days} business day rush (+${rushTier.pct}%, ${formatCAD(rush)})`
          : `Rush requested: ${rushTier.days} business days (+${rushTier.pct}%, ${formatCAD(rush)})`
        : "Rush turnaround requested",
      neededBy ? `Needs it by ${neededBy}` : null,
      "Confirm the timeline",
      rushTier ? null : "Quote the rush fee",
    ].filter(Boolean);
    // Staff-only: the to-dos are Julian's, and every customer_notes entry is
    // shown on the customer's order page.
    notes.push({ at: new Date().toISOString(), actor: "Checkout", text: lines.join("\n") });
  }

  // The customer's own note travels to each line's customerNotes (the one
  // per-line note field staff label "Customer notes" and the customer sees
  // echoed on their order page). Old orders carried it at
  // orders.production_notes.customer; the serializer still falls back there.
  const customerNote = (snap.customerNote ?? "").trim();

  // Everything above only read. From here on the design is this request's:
  // a second tab that got this far too gets the order this one creates.
  const claim = await claimOrFindOrder(service, design.id, auth);
  if (!claim.claimed) {
    return claim.prior
      ? { ...claim.prior, isGuest: auth.isGuest }
      : { error: "This design is already being ordered. Check your email for the confirmation." };
  }
  // Give the design back when the order can't be made, so a retry can claim it.
  const release = async () => {
    await service.from("designs").update({ status: "draft" }).eq("id", design.id).eq("status", "submitted");
  };

  const { data: order, error: orderErr } = await service
    .from("orders")
    .insert({
      customer_id: auth.userId,
      guest_email: guestEmail,
      status: "submitted",
      payment_status: "unpaid",
      pricing: asJson({
        subtotal,
        setupFees: setup,
        rush,
        shipping,
        tax,
        total,
        ...(serverRepriced ? { serverRepriced: true } : {}),
      }),
      due_date: dueDate,
      fulfillment_method: input.fulfillment,
      shipping_method: rushRequested ? "rush" : "standard",
      // Pickup keeps who to call, not an address, so it can't be read as a shipment.
      shipping_address: asJson(
        input.fulfillment === "ship"
          ? address
          : { name: address.name, phone: address.phone, company: address.company ?? null }
      ),
      customer_notes: asJson([]),
      internal_notes: asJson(notes),
    })
    .select("id, order_number, public_token")
    .single();
  if (orderErr) {
    await release();
    return { error: orderErr.message };
  }

  // Same artwork on every colourway, so every line gets the same pre-filled decoration spec (measured size + colour count
  // from the designer). Setup is a single shared fee on the first line so the
  // line totals sum to the order's subtotal + setup.
  const baseDecorations = decorationsFromSnapshot(snap);
  const decorations = customerNote
    ? { ...(baseDecorations ?? { spots: [] }), customerNotes: customerNote }
    : baseDecorations;
  const lineRows = colorways.map((cw, i) => ({
    order_id: order.id,
    product_id: design.product_id,
    design_id: design.id,
    product_name: product?.name ?? null,
    colour: asJson({ name: cw.colourName ?? null, hex: cw.colourHex ?? null }),
    size_quantities: asJson(cw.sizeQuantities ?? {}),
    decoration_method_id: design.decoration_method_id,
    unit_price: unitPrices[i],
    setup_fee: i === 0 ? setup : 0,
    line_total: roundCents(roundCents(unitPrices[i] * colourwayQtys[i]) + (i === 0 ? setup : 0)),
    ...(decorations ? { decorations: asJson(decorations) } : {}),
  }));
  const { error: liErr } = await service.from("line_items").insert(lineRows);
  if (liErr) {
    // Roll back the just-created order (and any activity) so a failed line
    // insert can't leave a headless submitted order with no items behind.
    await service.from("order_activity").delete().eq("order_id", order.id);
    await service.from("orders").delete().eq("id", order.id);
    await release();
    return { error: liErr.message };
  }

  // How the ready date is decided: the rush tier's day count, the customer's
  // picked date (a request until Julian confirms), or the standard window.
  // Best-effort: a DB without 0017 falls back to the same rules at read time.
  await writeTurnaround(
    service,
    order.id,
    placementTurnaround(standardWindow, { rushDays: rushTier?.days, neededBy })
  );

  await service.from("order_activity").insert({
    order_id: order.id,
    actor_id: auth.userId,
    actor_name: "Customer",
    type: "order_created",
    detail: asJson({
      via: "checkout",
      fulfillment: input.fulfillment,
      turnaround: rushRequested ? "rush" : "standard",
      rushTier,
      neededBy,
      guest: auth.isGuest,
    }),
  });

  // Confirmation emails, the done page tells the customer to watch their
  // inbox, and Julian needs to hear about new orders without polling /admin.
  // Never fail the placed order over mail.
  inBackground("order confirmation emails", async () => {
    await sendOrderStatusEmail(order.id, "submitted");
    await notifyJulian(
      `New order ${order.order_number ?? order.id}, ${formatCAD(total)}`,
      [
        `${address?.name || "A customer"} placed ${order.order_number ?? "an order"} for ${formatCAD(total)}.`,
        rushTier
          ? `RUSH: ${rushTier.days} business days, +${rushTier.pct}% (${formatCAD(rush)}) already on the total${neededBy ? `, needed by ${neededBy}` : ""}. Confirm the timeline.`
          : rushRequested
            ? `RUSH turnaround requested${neededBy ? `, needed by ${neededBy}` : ""}. Confirm timeline and quote the fee.`
            : null,
        customerNote ? `Customer note: ${customerNote}` : null,
      ]
        .filter(Boolean)
        .join("\n\n"),
      { orderId: order.id, kicker: "New order", tone: "purple", amountLabel: "Order total" }
    );
  });

  return {
    orderId: order.id,
    orderNumber: order.order_number ?? undefined,
    publicToken: order.public_token ?? undefined,
    isGuest: auth.isGuest,
  };
}
