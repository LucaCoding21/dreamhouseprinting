import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { getAdminOrders } from "@/lib/admin/orders";
import { OrdersListClient } from "./OrdersListClient";

export const metadata = { title: "Orders | Admin" };

export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  // Permission gate and data race in parallel; the gate redirects before render.
  const [, { tab }, orders] = await Promise.all([
    requirePermission("orders.view"),
    searchParams,
    getAdminOrders(),
  ]);
  // Serialize down to the client-friendly shape.
  const rows = orders.map((o) => ({
    id: o.order.id,
    orderNumber: o.order.order_number,
    status: o.order.status,
    isRush: (o.order.shipping_method ?? "") === "rush",
    paymentStatus: o.order.payment_status,
    paymentMethod: o.order.payment_method,
    etransferReportedAt: o.order.etransfer_reported_at,
    invoiceSentAt: o.order.invoice_sent_at,
    paidAt: o.order.paid_at,
    dueDate: o.order.due_date,
    createdAt: o.order.created_at,
    salesRep: o.order.sales_rep,
    customerName: o.customerName,
    customerEmail: o.customerEmail,
    // Search by phone or city too, so a phone call finds the order in one field.
    customerPhone: ((o.order.shipping_address ?? {}) as { phone?: string }).phone ?? null,
    city: ((o.order.shipping_address ?? {}) as { city?: string }).city ?? null,
    pieces: o.pieces,
    total: o.total,
    mockups: o.mockups.slice(0, 3),
    latestNote: o.latestNote,
  }));
  return (
    <OrdersListClient
      rows={rows}
      initialTab={tab}
      headerAction={
        <Link
          href="/admin/orders/new"
          className="inline-flex h-10 items-center justify-center rounded-lg bg-dream-purple px-4 font-display text-sm font-medium text-white transition-colors hover:bg-dream-purple-dark"
        >
          New order
        </Link>
      }
    />
  );
}
