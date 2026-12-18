"use client";

import { useId } from "react";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { Field } from "@/components/ui/Field";
import { cn } from "@/lib/cn";
import { DECORATIONS, DECORATION_LABEL, mergePricingRecipe, type PricingRecipe } from "@/lib/pricing/recipe";
import { PRICE_LIMITS, outsideLimit } from "@/lib/pricing/priceGuards";
import type { QuoteDecoration } from "@/lib/db/rows";

/**
 * The boxes prices are typed into, shared by the Pricing page (the whole shop)
 * and the product page (one product's own price).
 */

const SETUP_LABEL: Record<QuoteDecoration, string> = {
  screen: "Setup per colour",
  dtf: "Setup per print",
  embroidery: "Digitizing per design",
};

/* Everything typed is held as text, so a half-typed number never snaps to 0. */

export interface RowDraft {
  id: string;
  qty: string;
  price: string;
}
export interface Draft {
  markup: string;
  shipping: string;
  decorations: Record<QuoteDecoration, { setup: string; rows: RowDraft[] }>;
}

let seq = 0;
const newId = () => `r${seq++}`;

/** "$12.50" and "12.5" both read as 12.5; blank or junk is NaN. */
export const num = (v: string) => {
  const text = v.replace(/[$,%\s]/g, "");
  return text === "" ? NaN : Number(text);
};
export const whole = (v: string) => Math.max(1, Math.round(num(v)) || 1);

const blankRows = (): RowDraft[] => ["1", "10", "20", "50", "100"].map((qty) => ({ id: newId(), qty, price: "" }));

export function toDraft(recipe: PricingRecipe): Draft {
  const decorations = {} as Draft["decorations"];
  for (const d of DECORATIONS) {
    const r = recipe.decorations[d];
    decorations[d] = {
      setup: r.setup === null ? "" : String(r.setup),
      rows: r.printing.length
        ? r.printing.map((p) => ({ id: newId(), qty: String(p.minQty), price: String(p.price) }))
        : blankRows(),
    };
  }
  return { markup: String(recipe.markupPct), shipping: String(recipe.shippingPerPiece), decorations };
}

export function fromDraft(draft: Draft): PricingRecipe {
  const decorations = {} as PricingRecipe["decorations"];
  for (const d of DECORATIONS) {
    const { setup, rows } = draft.decorations[d];
    decorations[d] = {
      setup: num(setup),
      printing: rows.map((r) => ({ minQty: num(r.qty), price: num(r.price) })),
    };
  }
  // The same repair the server does, so what's checked is what gets saved.
  return mergePricingRecipe({ markupPct: num(draft.markup), shippingPerPiece: num(draft.shipping), decorations });
}

/** The first thing stopping a save, in words. */
export function problemWith(draft: Draft): string | null {
  if (Number.isNaN(num(draft.shipping))) return "Shipping needs a number. Use 0 for none.";
  const top =
    outsideLimit("Shirt markup", num(draft.markup), PRICE_LIMITS.markupPct, "%") ??
    outsideLimit("Shipping per piece", num(draft.shipping), PRICE_LIMITS.shippingPerPiece, "$");
  if (top) return top;
  for (const d of DECORATIONS) {
    const { setup, rows } = draft.decorations[d];
    const label = DECORATION_LABEL[d];
    if (setup.trim()) {
      const p = outsideLimit(`${label} setup`, num(setup), PRICE_LIMITS.setup, "$");
      if (p) return p;
    }
    for (const r of rows) {
      // An empty price is a row Julian hasn't got to yet, unless it's the only gap.
      if (!r.price.trim()) continue;
      const p = outsideLimit(`${label} printing`, num(r.price), PRICE_LIMITS.printing, "$");
      if (p) return p;
      if (!(num(r.qty) >= 1)) return `${label} has a price with no quantity.`;
    }
    const qtys = rows.filter((r) => r.price.trim()).map((r) => whole(r.qty));
    const twice = qtys.find((q, i) => qtys.indexOf(q) !== i);
    if (twice) return `${DECORATION_LABEL[d]} has two rows for ${twice}+ pcs.`;
  }
  return null;
}

/** Setup and the printing rows, one decoration at a time. */
export function DecorationNumbers({
  draft,
  onChange,
  decoration,
  onDecoration,
}: {
  draft: Draft;
  onChange: (d: Draft) => void;
  decoration: QuoteDecoration;
  onDecoration: (d: QuoteDecoration) => void;
}) {
  const uid = useId();
  const current = draft.decorations[decoration];
  const patch = (next: Partial<typeof current>) =>
    onChange({ ...draft, decorations: { ...draft.decorations, [decoration]: { ...current, ...next } } });
  const patchRow = (id: string, next: Partial<RowDraft>) =>
    patch({ rows: current.rows.map((r) => (r.id === id ? { ...r, ...next } : r)) });

  return (
    <>
        <div role="group" aria-label="Decoration" className="flex gap-1 rounded-xl bg-dream-lavender-mist p-1">
          {DECORATIONS.map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={d === decoration}
              onClick={() => onDecoration(d)}
              className={cn(
                "h-10 flex-1 whitespace-nowrap rounded-lg px-2 text-sm font-semibold text-dream-ink transition-colors",
                d === decoration ? "bg-white shadow-sm" : "hover:bg-white/60",
              )}
            >
              {DECORATION_LABEL[d]}
            </button>
          ))}
        </div>

        <Field label={SETUP_LABEL[decoration]} htmlFor={`${uid}-setup`} className="mt-4">
          <NumberBox
            id={`${uid}-setup`}
            value={current.setup}
            onChange={(setup) => patch({ setup })}
            before="$"
            placeholder="?"
          />
        </Field>

        <Label className="mt-4 block">Printing per piece</Label>
        <div className="mt-1.5 space-y-2">
          {current.rows.map((row, i) => (
            <div key={row.id} className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] items-center gap-2">
              <Input
                inputMode="numeric"
                aria-label={`Pieces, row ${i + 1}`}
                value={row.qty}
                onChange={(e) => patchRow(row.id, { qty: e.target.value })}
              />
              <span className="text-sm text-dream-muted">+ pcs</span>
              <NumberBox
                label={`Price per piece, row ${i + 1}`}
                value={row.price}
                onChange={(price) => patchRow(row.id, { price })}
                before="$"
                placeholder="?"
              />
              <RemoveButton
                label={`Remove row ${i + 1}`}
                onClick={() => patch({ rows: current.rows.filter((r) => r.id !== row.id) })}
              />
            </div>
          ))}
        </div>
        <LinkButton
          onClick={() => {
            const last = num(current.rows.at(-1)?.qty ?? "");
            patch({ rows: [...current.rows, { id: newId(), qty: String(last > 0 ? last * 2 : 1), price: "" }] });
          }}
        >
          + Add row
        </LinkButton>
    </>
  );
}

/** A number with its unit inside the box. */
export function NumberBox({
  id,
  label,
  value,
  onChange,
  before,
  after,
  placeholder,
}: {
  id?: string;
  label?: string;
  value: string;
  onChange: (v: string) => void;
  before?: string;
  after?: string;
  placeholder?: string;
}) {
  return (
    <div className="relative">
      {before && (
        <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-dream-muted">
          {before}
        </span>
      )}
      <Input
        id={id}
        aria-label={label}
        inputMode="decimal"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={cn(before && "pl-7", after && "pr-8")}
      />
      {after && (
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-dream-muted">
          {after}
        </span>
      )}
    </div>
  );
}

export function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex h-10 w-9 shrink-0 items-center justify-center rounded-lg text-dream-faint transition-colors hover:bg-dream-danger-soft hover:text-dream-danger"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="h-3.5 w-3.5" aria-hidden>
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </button>
  );
}

export function LinkButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mt-1 py-2 text-sm font-semibold text-dream-purple hover:underline"
    >
      {children}
    </button>
  );
}
