import "server-only";

import { revalidatePath } from "next/cache";
import { getStripe } from "@/lib/stripe";
import { sendOrderEmail, notifyJulian } from "@/lib/notify";
import { inBackground } from "@/lib/background";
import { publicOrderPath, appOrigin } from "@/lib/orders/publicLink";
import { formatCAD } from "@/lib/money";
import { PAYABLE_ORDER_STATUSES } from "@/lib/orderStatus";
import { mergePaymentSettings } from "@/lib/paymentSettings";
import { syncProductionClock } from "@/lib/orders/turnaroundServer";
import type { OrderStatus, PaymentMethod } from "@/lib/db/rows";
import type { Json } from "@/lib/db/types";
import type { requireSupabaseServiceClient } from "@/lib/supabase/service";

type Service = ReturnType<typeof requireSupabaseServiceClient>;
const asJson = (v: unknown) => v as unknown as Json;

/**
 * Why an order can't be paid right now, or null when it can. Payability is
 * approval-driven (approve-and-pay): once the proof is approved the customer
 * pays self-serve at the CURRENT pricing.total, an explicit invoice email is
 * only required for pre-approval payment.
 */
export function orderPayableError(order: {
  status: string;
  paid_at: string | null;
  payment_status: string | null;
  invoice_sent_at: string | null;
  pricing: Json;
}): string | null {
  // paid_at is set by the Stripe path; payment_status alone reaches
  // 'paid_in_full' when Julian records a manual (cash/e-transfer) payment in
  // admin without minting a Stripe session, either means "don't charge again".
  if (order.paid_at || order.payment_status === "paid_in_full") return "This order is already paid.";
  if (order.status === "cancelled") return "This order was cancelled.";
  const pricing = (order.pricing ?? {}) as { total?: number };
  if (!(typeof pricing.total === "number" && pricing.total > 0)) {
    return "This order doesn't have a total yet, we'll email you when it's ready to pay.";
  }
  if (!PAYABLE_ORDER_STATUSES.has(order.status as OrderStatus) && !order.invoice_sent_at) {
    return "Payment opens as soon as you approve your proof.";
  }
  return null;
}

interface CheckoutOrder {
  id: string;
  order_number: string | null;
  public_token: string;
  customer_id: string | null;
  guest_email: string | null;
  pricing: Json;
  stripe_checkout_session_id: string | null;
}

const orderTotal = (order: CheckoutOrder): number => {
  const pricing = (order.pricing ?? {}) as { total?: number };
  return typeof pricing.total === "number" ? pricing.total : 0;
};

/**
 * Return a payable Stripe Checkout session URL for the order, reusing the
 * stored session when it is still open AND its amount matches the current
 * order total (a price edit after invoicing mints a fresh session so the
 * customer can never underpay), else creating and storing a new one.
 */
export async function ensureCheckoutSession(
  service: Service,
  order: CheckoutOrder
): Promise<{ url?: string; sessionId?: string; alreadyPaid?: boolean; error?: string }> {
  const stripe = getStripe();
  if (!stripe) return { error: "Stripe isn't configured (STRIPE_SECRET_KEY missing)." };

  const total = orderTotal(order);
  if (total <= 0) return { error: "Order total must be greater than zero before invoicing." };
  const amountCents = Math.round(total * 100);

  if (order.stripe_checkout_session_id) {
    try {
      const existing = await stripe.checkout.sessions.retrieve(order.stripe_checkout_session_id);
      // Already paid on this very session but our row never caught up (webhook
      // missed, customer closed the receipt tab): reconcile idempotently and
      // refuse to mint a fresh payable session, a new one would double-charge.
      // Surfaced as an "already paid" message; every caller already returns
      // `.error` to the user, and a page refresh now shows the paid state.
      // A session already recorded as a payment was consumed: staff reopened
      // the order as unpaid since, so mint a fresh one instead.
      if (existing.payment_status === "paid" && !(await sessionAlreadyRecorded(service, order.id, existing.id))) {
        await markOrderPaid(service, order.id, existing.id, "reconcile");
        return { alreadyPaid: true, error: "This order is already paid." };
      }
      if (existing.status === "open" && existing.amount_total === amountCents && existing.url) {
        return { url: existing.url, sessionId: existing.id };
      }
      // Stale (expired/completed/amount drift), expire an open mismatch so
      // the old link in the customer's inbox can't charge the wrong amount.
      if (existing.status === "open") {
        await stripe.checkout.sessions.expire(existing.id).catch(() => {});
      }
    } catch {
      // Session id not retrievable (deleted test data etc.), fall through.
    }
  }

  let email = order.guest_email ?? undefined;
  if (order.customer_id) {
    const { data: customer } = await service
      .from("profiles")
      .select("email")
      .eq("id", order.customer_id)
      .maybeSingle();
    email = customer?.email ?? email;
  }

  const [origin, image] = await Promise.all([appOrigin(), checkoutImage(service, order.id)]);
  const orderPage = `${origin}${publicOrderPath(order.public_token)}`;

  try {
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      currency: "cad",
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "cad",
            product_data: {
              name: `Dreamhouse Printing, Order ${order.order_number ?? order.id}`,
              // Their own approved proof beside the card field.
              ...(image ? { images: [image] } : {}),
            },
            unit_amount: amountCents,
          },
        },
      ],
      customer_email: email,
      metadata: { order_id: order.id, order_number: order.order_number ?? "" },
      success_url: `${orderPage}?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: orderPage,
    });
    if (!session.url) return { error: "Stripe did not return a checkout URL." };

    await service.from("orders").update({ stripe_checkout_session_id: session.id }).eq("id", order.id);
    return { url: session.url, sessionId: session.id };
  } catch (e) {
    console.error("[payments] checkout session create failed", e);
    return { error: "Could not create the Stripe checkout session." };
  }
}

/** A picture Stripe can show: a public https image, not a PDF. */
const showableImage = (url: unknown): url is string =>
  typeof url === "string" && url.startsWith("https://") && url.length <= 2000 && !/\.pdf(\?|$)/i.test(url);

/**
 * The picture for the Checkout line: the newest approved proof, else the
 * newest proof, else the customer's own mockup. Null when there is nothing
 * Stripe can show (only PDFs, nothing uploaded). Never throws.
 */
async function checkoutImage(service: Service, orderId: string): Promise<string | null> {
  try {
    const { data: proofs } = await service
      .from("proofs")
      .select("image, status")
      .eq("order_id", orderId)
      .order("created_at", { ascending: false });
    const usable = (proofs ?? []).filter((p) => showableImage(p.image));
    const proof = usable.find((p) => p.status === "approved") ?? usable[0];
    if (proof) return proof.image;

    const { data: lines } = await service
      .from("line_items")
      .select("designs(mockup_images)")
      .eq("order_id", orderId)
      .not("design_id", "is", null);
    for (const line of lines ?? []) {
      const design = line.designs as { mockup_images?: unknown } | null;
      const mockups = Array.isArray(design?.mockup_images) ? (design.mockup_images as { url?: unknown }[]) : [];
      const hit = mockups.find((m) => showableImage(m?.url));
      if (hit) return hit.url as string;
    }
  } catch {
    // A picture is a nicety; never block payment over it.
  }
  return null;
}

/** Was this Checkout session already logged as a payment on the order? */
async function sessionAlreadyRecorded(service: Service, orderId: string, sessionId: string): Promise<boolean> {
  const { data } = await service
    .from("order_activity")
    .select("id")
    .eq("order_id", orderId)
    .eq("type", "payment_received")
    .contains("detail", { sessionId })
    .limit(1);
  return !!data?.length;
}

/**
 * Reconcile-on-return: Stripe sends the customer back with ?session_id after
 * paying, and this settles the order if that session paid for it. Runs during
 * a page render, so it never revalidates. A session already recorded is
 * skipped: reloading an old success URL after staff set the order back to
 * unpaid must not re-mark it paid. Returns true when the session paid the
 * order (here or in a racing webhook), so the caller reloads it.
 */
export async function reconcileReturnedSession(service: Service, orderId: string, sessionId: string): Promise<boolean> {
  const stripe = getStripe();
  if (!stripe) return false;
  try {
    if (await sessionAlreadyRecorded(service, orderId, sessionId)) return false;
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.metadata?.order_id !== orderId || session.payment_status !== "paid") return false;
    const res = await markOrderPaid(service, orderId, session.id, "reconcile", false);
    return !!res.ok;
  } catch {
    // Stale or unknown session: show the order as it is.
    return false;
  }
}

/**
 * Mark an order paid. Idempotent across the webhook / reconcile-on-return
 * race: the UPDATE is guarded on `paid_at is null`, so only the first caller
 * logs activity and sends emails. The Stripe paths (webhook / reconcile) stamp
 * payment_method 'card'; admin's e-transfer confirmation calls this with
 * source "manual" + method "etransfer" (and its own actor name, and no staff
 * notification: the staff member confirming IS the audience).
 */
export async function markOrderPaid(
  service: Service,
  orderId: string,
  sessionId: string | null,
  source: "webhook" | "reconcile" | "manual",
  /** Pass false when calling during a page RENDER (reconcile-on-return), revalidatePath is illegal there. */
  revalidate = true,
  opts: { method?: PaymentMethod; actorName?: string } = {}
): Promise<{ ok?: boolean; alreadyPaid?: boolean; error?: string }> {
  const method = opts.method ?? "card";
  const { data: updated, error } = await service
    .from("orders")
    .update({ payment_status: "paid_in_full", paid_at: new Date().toISOString(), payment_method: method })
    .eq("id", orderId)
    .is("paid_at", null)
    .select("id, order_number, pricing")
    .maybeSingle();
  if (error) return { error: error.message };
  if (!updated) return { ok: true, alreadyPaid: true }; // the other path won the race

  // Paid after approval (the normal approve-and-pay path) starts the
  // business-day count to the ready date. Before the emails, so they can read it.
  await syncProductionClock(service, orderId);

  await service.from("order_activity").insert({
    order_id: orderId,
    actor_name: opts.actorName ?? "Stripe",
    type: "payment_received",
    detail: asJson({ sessionId, source, method }),
  });

  const pricing = (updated.pricing ?? {}) as { total?: number };
  const label = updated.order_number ?? orderId;
  inBackground("payment emails", async () => {
    await sendOrderEmail(orderId, "payment_received");
    if (source !== "manual") {
      const via = method === "etransfer" ? "by Interac e-Transfer" : "via Stripe";
      await notifyJulian(
        `Payment received: ${label}`,
        `${formatCAD(pricing.total ?? 0)} was paid on order ${label} ${via}. It's ready for production.`,
        { orderId, kicker: "Payment received", tone: "success", amountLabel: "Amount paid" }
      );
    }
  });

  if (revalidate) {
    revalidatePath(`/admin/orders/${orderId}`);
    revalidatePath("/admin/orders");
    revalidatePath("/admin");
    revalidatePath(`/account/orders/${orderId}`);
  }
  return { ok: true };
}

/**
 * Customer clicked "I've sent the e-transfer". Stamps payment_method +
 * etransfer_reported_at (the order stays UNPAID until admin verifies the
 * deposit and confirms), logs it, emails the customer a "watching for it"
 * confirmation and alerts Julian to verify. Re-clicking only refreshes the
 * timestamp: no duplicate emails or activity.
 */
export async function reportEtransferCore(
  service: Service,
  orderId: string
): Promise<{ ok?: boolean; error?: string }> {
  const { data: order } = await service
    .from("orders")
    .select("id, order_number, status, paid_at, payment_status, invoice_sent_at, pricing, etransfer_reported_at")
    .eq("id", orderId)
    .maybeSingle();
  if (!order) return { error: "Order not found" };

  const notPayable = orderPayableError(order);
  if (notPayable) return { error: notPayable };

  const already = !!order.etransfer_reported_at;
  const { error } = await service
    .from("orders")
    .update({ payment_method: "etransfer", etransfer_reported_at: new Date().toISOString() })
    .eq("id", orderId)
    .is("paid_at", null);
  if (error) return { error: error.message };

  if (!already) {
    const pricing = (order.pricing ?? {}) as { total?: number };
    const label = order.order_number ?? orderId;

    await service.from("order_activity").insert({
      order_id: orderId,
      actor_name: "Customer",
      type: "etransfer_reported",
      detail: asJson({ total: pricing.total ?? 0 }),
    });

    const { data: setting } = await service.from("settings").select("value").eq("key", "payments").maybeSingle();
    const payments = mergePaymentSettings(setting?.value);
    inBackground("e-transfer emails", async () => {
      await sendOrderEmail(orderId, "etransfer_reported", { etransferEmail: payments.etransferEmail });
      await notifyJulian(
        `E-transfer on the way: ${label}`,
        `The customer says they sent ${formatCAD(pricing.total ?? 0)} by Interac e-Transfer for order ${label}. Check your bank inbox, then confirm it on the order's Payment card to mark the order paid.`,
        { orderId, kicker: "E-transfer to verify", tone: "warn", amountLabel: "Amount expected" }
      );
    });
  }

  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  revalidatePath("/admin");
  revalidatePath(`/account/orders/${orderId}`);
  return { ok: true };
}

/**
 * Expire the order's OPEN Stripe Checkout session, if any, so a pending payment
 * link can no longer be paid, call this when cancelling an order. Safe to call
 * when there is no session, it's already closed, or the id is stale: every
 * failure is swallowed (best-effort cleanup).
 */
export async function expireOpenCheckoutSession(order: {
  stripe_checkout_session_id: string | null;
}): Promise<void> {
  const stripe = getStripe();
  if (!stripe || !order.stripe_checkout_session_id) return;
  try {
    const existing = await stripe.checkout.sessions.retrieve(order.stripe_checkout_session_id);
    if (existing.status === "open") {
      await stripe.checkout.sessions.expire(existing.id).catch(() => {});
    }
  } catch {
    // Session id not retrievable (deleted test data etc.), nothing to expire.
  }
}
