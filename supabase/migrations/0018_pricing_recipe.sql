-- Pricing moves from six hand-typed price lists (pricing_profiles, 0013) to one
-- recipe that prices every product from its blank cost:
--
--   per piece = blank x markup + setup / pieces + printing per print + shipping
--
-- The recipe lives in settings and is edited on Admin, Pricing. See
-- src/lib/pricing/recipe.ts. Screen print numbers are Julian's own; embroidery
-- is worked back from the old embroidery lists so its prices barely move; DTF
-- is blank until he sends his, and isn't offered to customers until then.
--
-- pricing_profiles and products.pricing_rules.quote are left in place but no
-- longer read, so the old prices can still be looked up.
insert into public.settings (key, value) values (
  'pricing_recipe',
  '{
    "markupPct": 50,
    "shippingPerPiece": 3,
    "decorations": {
      "screen": {
        "setup": 30,
        "printing": [
          {"minQty": 1, "price": 50}, {"minQty": 2, "price": 30}, {"minQty": 10, "price": 20},
          {"minQty": 20, "price": 12}, {"minQty": 50, "price": 9}, {"minQty": 100, "price": 6}
        ]
      },
      "dtf": {"setup": null, "printing": []},
      "embroidery": {
        "setup": 95,
        "printing": [
          {"minQty": 1, "price": 6}, {"minQty": 50, "price": 5.5},
          {"minQty": 100, "price": 5}, {"minQty": 500, "price": 4}
        ]
      }
    }
  }'::jsonb
) on conflict (key) do nothing;

-- Hats were embroidery-only because their price list was. Nothing else said so,
-- so say it on the products themselves.
update public.products p
set allowed_decoration_method_ids = array(select m.id from public.decoration_methods m where m.slug = 'embroidery')
where exists (
  select 1 from public.pricing_profiles pp
  where pp.id::text = p.pricing_rules ->> 'profileId'
    and pp.decorations = array['embroidery']
);
