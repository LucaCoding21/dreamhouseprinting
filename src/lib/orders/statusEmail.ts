import type { OrderStatus } from "@/lib/db/rows";

/** The customer email template each order status sends (see lib/notify.ts). */
export const STATUS_EMAIL_TEMPLATE: Partial<Record<OrderStatus, string>> = {
  submitted: "order_confirmation",
  proof_ready: "proof_ready",
  changes_requested: "changes_requested",
  in_production: "in_production",
  approved: "in_production",
  shipped: "shipped",
  ready_for_pickup: "ready_for_pickup",
};

/**
 * The template a status change made by staff sends, or null for none.
 * "We got your order" goes out once, when a draft is received; any other move
 * into Order received (a step back, resuming a hold) must not repeat it.
 */
export function statusMoveTemplate(from: string | null | undefined, to: OrderStatus): string | null {
  if (to === "submitted" && from && from !== "draft") return null;
  return STATUS_EMAIL_TEMPLATE[to] ?? null;
}
