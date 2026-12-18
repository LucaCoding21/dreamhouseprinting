/**
 * Version stamps for optimistic concurrency on the admin order page. Two people
 * can have the same order open; a save carries the stamp of the data it was
 * edited from and the server refuses it when the stored data no longer matches,
 * instead of silently writing the stale copy over the other person's change.
 *
 * Pure (no server imports): the page stamps what it loaded, the server action
 * stamps what is stored now, and both must hash the same rows the same way.
 * Keys are sorted before hashing, so jsonb key order can never cause a false
 * mismatch.
 */

export const STALE_ORDER_ERROR = "This order was changed by someone else. Reload to see their changes.";

function stable(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

/** cyrb53: a fast 53-bit string hash, as base 36. */
function hash(str: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** Every line_items column the order page edits. */
export interface LineVersionSource {
  product_id: string | null;
  product_name: string | null;
  colour: unknown;
  size_quantities: unknown;
  unit_price: number;
  decorations: unknown;
}

export function lineVersion(row: LineVersionSource): string {
  return hash(
    stable({
      p: row.product_id,
      n: row.product_name,
      c: row.colour,
      s: row.size_quantities,
      u: Number(row.unit_price),
      d: row.decorations,
    }),
  );
}

export function pricingVersion(pricing: unknown): string {
  return hash(stable(pricing ?? {}));
}

/** The order columns the customer/shipping edit dialog writes. */
export interface DetailsVersionSource {
  shipping_address: unknown;
  billing_address: unknown;
  guest_email: string | null;
  shipping_method: string | null;
  fulfillment_method: string | null;
}

export function detailsVersion(o: DetailsVersionSource): string {
  return hash(
    stable({
      s: o.shipping_address,
      b: o.billing_address,
      e: o.guest_email,
      m: o.shipping_method,
      f: o.fulfillment_method,
    }),
  );
}
