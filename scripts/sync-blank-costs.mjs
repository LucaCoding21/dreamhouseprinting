#!/usr/bin/env node
/**
 * Fills in what every S&S product really costs by colour and size
 * (products.pricing_rules.costs), for products imported before prices used it.
 * New imports and "Sync from S&S" do this on their own.
 *
 * Only adds costs and the regular blank cost. Own prices are left alone.
 *
 * Usage:
 *   node --env-file=.env.local scripts/sync-blank-costs.mjs --dry   # report only
 *   node --env-file=.env.local scripts/sync-blank-costs.mjs
 */
import { createClient } from "@supabase/supabase-js";
import { blankCostsFromProducts } from "../src/lib/ss/blankCosts.ts";

const DRY = process.argv.includes("--dry");
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SS_ACCOUNT, SS_API_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !SS_ACCOUNT || !SS_API_KEY) {
  console.error("Missing SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SS_ACCOUNT or SS_API_KEY");
  process.exit(1);
}
const SS = process.env.SS_BASE_URL ?? "https://api-ca.ssactivewear.com/v2";
const headers = { Authorization: "Basic " + Buffer.from(`${SS_ACCOUNT}:${SS_API_KEY}`).toString("base64") };
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const { data: products, error } = await supabase
  .from("products")
  .select("id, name, ss_style_id, wholesale_cost, pricing_rules")
  .order("name");
if (error) throw new Error(error.message);

for (const p of products) {
  if (!p.ss_style_id) continue;
  const res = await fetch(`${SS}/products/?styleid=${p.ss_style_id}`, { headers });
  const costs = res.ok ? blankCostsFromProducts(await res.json()) : [];
  if (!costs.length) {
    console.log(`skipped  ${p.name} (${res.ok ? "no costs" : res.status})`);
    continue;
  }
  const sizes = Object.entries(costs[0].sizes).map(([s, c]) => `${s} ${c}`).join(", ");
  const others = costs.slice(1).map((g) => `${g.colours.length} other at ${g.regular}`).join(", ");
  console.log(`${p.name}: ${p.wholesale_cost} -> ${costs[0].regular}${sizes ? ` | ${sizes}` : ""}${others ? ` | ${others}` : ""}`);
  if (DRY) continue;
  const { error: saveError } = await supabase
    .from("products")
    .update({ wholesale_cost: costs[0].regular, pricing_rules: { ...(p.pricing_rules ?? {}), costs } })
    .eq("id", p.id);
  if (saveError) throw new Error(`${p.name}: ${saveError.message}`);
}
console.log(DRY ? "Dry run, nothing saved." : "Done.");
