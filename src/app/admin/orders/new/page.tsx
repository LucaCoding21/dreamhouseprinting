import { requirePermission } from "@/lib/auth";
import { requireSupabaseServiceClient } from "@/lib/supabase/service";
import { loadAdminCatalog } from "@/lib/admin/catalog";
import { NewOrderClient } from "./NewOrderClient";

export const metadata = { title: "New order | Admin" };

/**
 * Manual order entry: the phone / DM / walk-in path that never touches the
 * storefront funnel. Catalog products (including hidden ones, since Julian may
 * sell something not yet live) plus freeform lines for off-catalog jobs.
 * Renders as a fill-in clone of the order detail screen so both feel the same.
 */
export default async function NewOrderPage() {
  const service = requireSupabaseServiceClient();

  // Permission gate races the catalog read; the gate redirects before render.
  const [, catalog] = await Promise.all([
    requirePermission("orders.edit"),
    loadAdminCatalog(service),
  ]);

  return (
    <NewOrderClient
      products={catalog.products}
      methodNames={catalog.methodNames}
    />
  );
}
