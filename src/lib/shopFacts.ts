import "server-only";

import { unstable_cache } from "next/cache";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { getMinimumOrderQty } from "@/lib/orders/minimumServer";
import { standardWindowFrom, type StandardWindow } from "@/lib/orders/turnaround";
import {
  DEFAULT_TURNAROUND_SETTINGS,
  TURNAROUND_SETTINGS_KEY,
  mergeTurnaroundSettings,
} from "@/lib/pricing/turnaroundSettings";

/**
 * The few facts the marketing pages quote (minimum order, ready window), read
 * from the same settings the order flow enforces, so the copy can't drift
 * from what checkout actually does. Cached so static pages stay static; the
 * admin saves bust the tags and revalidate the pages.
 */

/** Busted by the Rush settings save (admin/settings/actions.ts). */
export const TURNAROUND_TAG = "shop-turnaround";

const readStandardWindow = unstable_cache(
  async (): Promise<StandardWindow> => {
    const service = createSupabaseServiceClient();
    if (!service) return standardWindowFrom(DEFAULT_TURNAROUND_SETTINGS);
    const { data } = await service.from("settings").select("value").eq("key", TURNAROUND_SETTINGS_KEY).maybeSingle();
    return standardWindowFrom(mergeTurnaroundSettings(data?.value));
  },
  [TURNAROUND_TAG],
  { tags: [TURNAROUND_TAG] },
);

export interface ShopFacts {
  /** Fewest pieces per design, online and by quick quote. 0 = no minimum. */
  minQty: number;
  /** Business days from proof approval + payment to ready. */
  ready: StandardWindow;
}

export async function getShopFacts(): Promise<ShopFacts> {
  const [minQty, ready] = await Promise.all([getMinimumOrderQty(), readStandardWindow()]);
  return { minQty, ready };
}
