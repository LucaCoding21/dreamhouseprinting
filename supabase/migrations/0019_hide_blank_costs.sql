-- ============================================================================
-- Hide what Julian pays for blanks.
--
-- Products are readable by anyone (the shop lists them), and RLS gates rows,
-- not columns, so the public anon key could read wholesale_cost and
-- pricing_rules (supplier costs by size and colour, and per-product prices).
-- Same fix as 0014 did for orders: revoke table-wide SELECT and grant back the
-- columns the shop needs. The app reads the cost columns with the service
-- role, which keeps its grants.
--
-- Apply AFTER deploying code that no longer selects those columns (or "*")
-- through the anon/authenticated client, or the shop's product list fails.
-- ============================================================================

revoke select on public.products from anon, authenticated;

grant select (
  id,
  ss_style_id,
  ss_part_number,
  ss_style_name,
  ss_last_synced_at,
  brand,
  name,
  description,
  photos,
  colours,
  sizes,
  category_id,
  subcategory_id,
  allowed_decoration_method_ids,
  lead_time_days,
  stock_status,
  is_active,
  is_featured,
  created_at,
  updated_at
) on public.products to anon, authenticated;
-- Withheld: wholesale_cost, pricing_rules, base_price, markup_type, markup_value.
