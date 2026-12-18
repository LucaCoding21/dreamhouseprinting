"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Field } from "@/components/ui/Field";
import { DecorationNumbers, NumberBox, fromDraft, num, problemWith, toDraft, type Draft } from "@/components/admin/PriceFields";
import { cn } from "@/lib/cn";
import { formatCAD, roundCents } from "@/lib/money";
import {
  DECORATION_LABEL,
  applyOwnPricing,
  ownPricingFrom,
  parsePriceRules,
  priceJob,
  regularBlankCost,
  type OwnPricing,
  type PricingRecipe,
  type PriceSource,
  type ProductPricing,
} from "@/lib/pricing/recipe";
import type { QuoteDecoration } from "@/lib/db/rows";
import { PRICE_LIMITS, outsideLimit } from "@/lib/pricing/priceGuards";

/** Quantities shown in the price table, including the two the shop quotes most. */
const PREVIEW_QTYS = [20, 50, 100, 250];

/** What's typed on the card. The numbers survive a look at the shop price. */
export interface PriceDraft {
  isOwn: boolean;
  /** Dollars per piece, and whether they go on or come off. */
  extra: string;
  off: boolean;
  numbers: Draft;
}

export function toPriceDraft(product: PriceSource, recipe: PricingRecipe): PriceDraft {
  const { own } = parsePriceRules(product.pricing_rules);
  return {
    isOwn: own !== null,
    extra: own?.extra ? String(Math.abs(own.extra)) : "",
    off: (own?.extra ?? 0) < 0,
    numbers: toDraft(applyOwnPricing(recipe, own)),
  };
}

export function ownPricingOf(price: PriceDraft, recipe: PricingRecipe): OwnPricing | null {
  if (!price.isOwn) return null;
  const extra = roundCents(Math.abs(num(price.extra)) || 0);
  return ownPricingFrom(recipe, fromDraft(price.numbers), price.off ? -extra : extra);
}

export function priceProblem(price: PriceDraft): string | null {
  if (!price.isOwn) return null;
  if (price.extra.trim()) {
    const p = outsideLimit("Add or take off", num(price.extra), PRICE_LIMITS.extra, "$");
    if (p) return p;
  }
  return problemWith(price.numbers)?.replace("Shirt markup", "Markup") ?? null;
}

export function ProductPriceCard({
  id,
  className,
  product,
  price,
  onPrice,
  pricing,
  shopPricing,
  offered,
}: {
  id: string;
  className?: string;
  product: PriceSource & { id: string };
  price: PriceDraft;
  onPrice: (p: PriceDraft) => void;
  /** Priced with what's typed here. */
  pricing: ProductPricing | null;
  /** Priced with the shop's numbers, to compare. */
  shopPricing: ProductPricing | null;
  /** Colours and sizes customers can pick, so a switched-off one isn't listed. */
  offered: { colours: Set<string>; sizes: Set<string> };
}) {
  const uid = useId();
  const [decoration, setDecoration] = useState<QuoteDecoration>(pricing?.decorations[0] ?? "screen");
  const rows = variations(pricing, offered);

  return (
    <Card id={id} className={className}>
      <CardHeader className="flex-row items-center justify-between gap-3">
        <CardTitle>Price</CardTitle>
        <div role="group" aria-label="Price" className="flex gap-1 rounded-xl bg-dream-lavender-mist p-1">
          {[false, true].map((isOwn) => (
            <button
              key={String(isOwn)}
              type="button"
              aria-pressed={price.isOwn === isOwn}
              onClick={() => onPrice({ ...price, isOwn })}
              className={cn(
                "h-9 whitespace-nowrap rounded-lg px-3 text-sm font-semibold text-dream-ink transition-colors",
                price.isOwn === isOwn ? "bg-white shadow-sm" : "hover:bg-white/60",
              )}
            >
              {isOwn ? "Own price" : "Shop price"}
            </button>
          ))}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {price.isOwn && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Markup" htmlFor={`${uid}-markup`}>
              <NumberBox
                id={`${uid}-markup`}
                value={price.numbers.markup}
                onChange={(markup) => onPrice({ ...price, numbers: { ...price.numbers, markup } })}
                after="%"
              />
            </Field>
            <Field label="Add or take off" htmlFor={`${uid}-extra`}>
              <div className="flex gap-1.5">
                {/* A button, not a typed minus: phone number pads don't have one. */}
                <button
                  type="button"
                  aria-label={price.off ? "Taking off, switch to adding" : "Adding, switch to taking off"}
                  onClick={() => onPrice({ ...price, off: !price.off })}
                  className="h-10 w-10 shrink-0 rounded-lg border border-dream-line bg-white text-lg font-semibold text-dream-ink transition-colors hover:border-dream-purple"
                >
                  {price.off ? <>&minus;</> : "+"}
                </button>
                <div className="min-w-0 flex-1">
                  <NumberBox
                    id={`${uid}-extra`}
                    value={price.extra}
                    placeholder="0"
                    onChange={(v) =>
                      onPrice({ ...price, extra: v.replace("-", ""), off: v.includes("-") ? true : price.off })
                    }
                    before="$"
                  />
                </div>
              </div>
            </Field>
          </div>
        )}

        {pricing ? (
          <div className="overflow-x-auto rounded-lg border border-dream-line">
            <table className="w-full text-sm tabular-nums">
              <thead>
                <tr className="bg-dream-bg text-xs text-dream-muted">
                  <th className="px-3 py-1.5 text-left font-medium">Pieces</th>
                  {pricing.decorations.map((d) => (
                    <th key={d} className="px-3 py-1.5 text-right font-medium">
                      {DECORATION_LABEL[d]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {PREVIEW_QTYS.map((qty) => (
                  <tr key={qty} className="border-t border-dream-line align-top">
                    <td className="px-3 py-1.5 text-left text-dream-muted">{qty}</td>
                    {pricing.decorations.map((d) => {
                      const at = (p: ProductPricing) => priceJob(p, { qty, prints: [{ colours: 1 }], decoration: d }).perUnit;
                      const now = at(pricing);
                      const shop = price.isOwn && shopPricing?.rates[d] ? at(shopPricing) : now;
                      return (
                        <td key={d} className="whitespace-nowrap px-3 py-1.5 text-right font-medium text-dream-ink">
                          {formatCAD(now)}
                          {shop !== now && (
                            <s className="block text-xs font-normal text-dream-faint">{formatCAD(shop)}</s>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="rounded-lg bg-dream-sun-soft px-3 py-2 text-xs font-medium text-dream-ink">
            {regularBlankCost(product) > 0
              ? "No price yet. Tick a decoration method below that is on the Pricing page."
              : "No price yet. This product has no blank cost, so sync it from S&S."}
          </p>
        )}

        {rows.length > 0 && (
          <dl className="space-y-1 text-sm">
            {rows.map((r) => (
              <div key={r.label} className="flex justify-between gap-4">
                <dt className="min-w-0 truncate text-dream-muted" title={r.label}>
                  {r.label}
                </dt>
                <dd className="shrink-0 font-medium tabular-nums text-dream-ink">
                  {r.diff > 0 ? "+" : "-"}
                  {formatCAD(Math.abs(r.diff))}
                </dd>
              </div>
            ))}
          </dl>
        )}

        {price.isOwn && (
          <details className="group border-t border-dream-line pt-3">
            <summary className="flex cursor-pointer list-none items-center justify-between py-1 text-sm font-semibold text-dream-purple [&::-webkit-details-marker]:hidden">
              Setup, printing and shipping
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden>
                <path d="m6 9 6 6 6-6" />
              </svg>
            </summary>
            <div className="pt-3">
              <DecorationNumbers
                draft={price.numbers}
                onChange={(numbers) => onPrice({ ...price, numbers })}
                decoration={decoration}
                onDecoration={setDecoration}
              />
              <Field label="Shipping per piece" htmlFor={`${uid}-ship`} className="mt-4">
                <NumberBox
                  id={`${uid}-ship`}
                  value={price.numbers.shipping}
                  onChange={(shipping) => onPrice({ ...price, numbers: { ...price.numbers, shipping } })}
                  before="$"
                />
              </Field>
            </div>
          </details>
        )}

        <div className="flex justify-between gap-4 text-xs text-dream-muted">
          <span>Blank {formatCAD(regularBlankCost(product))}</span>
          <Link href={`/admin/pricing?product=${product.id}`} className="font-medium text-dream-purple hover:underline">
            Shop prices
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}

/** Sizes and colours that don't sell at the normal price, and by how much. */
function variations(pricing: ProductPricing | null, offered: { colours: Set<string>; sizes: Set<string> }) {
  const groups = (pricing?.garments ?? [])
    .map((g) => ({ ...g, colours: g.colours.filter((c) => offered.colours.has(c)) }))
    .filter((g) => g.colours.length > 0);
  if (!pricing || !groups.length) return [];
  const sizes = new Map<number, string[]>();
  for (const [size, cost] of Object.entries(groups[0].sizes)) {
    const diff = roundCents(cost - groups[0].regular);
    if (diff !== 0 && offered.sizes.has(size)) sizes.set(diff, [...(sizes.get(diff) ?? []), size]);
  }
  return [
    ...[...sizes].sort(([a], [b]) => a - b).map(([diff, names]) => ({ label: names.join(", "), diff })),
    ...groups
      .map((g) => ({ label: g.colours.join(", "), diff: roundCents(g.regular - pricing.garment) }))
      .filter((r) => r.diff !== 0),
  ];
}
