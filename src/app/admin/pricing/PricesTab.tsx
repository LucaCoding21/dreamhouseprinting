"use client";

import { Fragment, useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Label } from "@/components/ui/Label";
import { Field } from "@/components/ui/Field";
import { Card } from "@/components/ui/Card";
import { useToast } from "@/components/ui/use-toast";
import { cn } from "@/lib/cn";
import { formatCAD } from "@/lib/money";
import {
  DECORATIONS,
  DECORATION_LABEL,
  isDecorationPriced,
  mergePricingRecipe,
  priceJob,
  printingPriceAt,
  productPricing,
  type PricingRecipe,
} from "@/lib/pricing/recipe";
import type { QuoteDecoration } from "@/lib/db/rows";
import { updatePricingRecipeAction } from "./actions";
import { PriceChart } from "./PriceChart";

export interface CheckerProduct {
  id: string;
  name: string;
  blankCost: number;
}

const SETUP_LABEL: Record<QuoteDecoration, string> = {
  screen: "Setup per colour",
  dtf: "Setup per print",
  embroidery: "Digitizing per design",
};

const PRESETS = [20, 50, 100, 250];
const LOCATIONS = ["Front", "Back", "Left chest", "Sleeve"];
const MAX_COLOURS = 8;

const INGREDIENTS = [
  { key: "garment", label: "Shirt", bg: "bg-dream-ink" },
  { key: "setup", label: "Setup", bg: "bg-dream-sun" },
  { key: "printing", label: "Printing", bg: "bg-dream-purple" },
  { key: "shipping", label: "Shipping", bg: "bg-dream-lavender" },
] as const;

/* Everything typed is held as text, so a half-typed number never snaps to 0. */

interface RowDraft {
  id: string;
  qty: string;
  price: string;
}
interface Draft {
  markup: string;
  shipping: string;
  decorations: Record<QuoteDecoration, { setup: string; rows: RowDraft[] }>;
}

let seq = 0;
const newId = () => `r${seq++}`;

/** "$12.50" and "12.5" both read as 12.5; blank or junk is NaN. */
const num = (v: string) => {
  const text = v.replace(/[$,%\s]/g, "");
  return text === "" ? NaN : Number(text);
};
const whole = (v: string) => Math.max(1, Math.round(num(v)) || 1);

const blankRows = (): RowDraft[] => ["1", "10", "20", "50", "100"].map((qty) => ({ id: newId(), qty, price: "" }));

function toDraft(recipe: PricingRecipe): Draft {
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

function fromDraft(draft: Draft): PricingRecipe {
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
function problemWith(draft: Draft): string | null {
  const bad = (v: string) => !(num(v) >= 0);
  if (bad(draft.markup)) return "Shirt markup needs a number.";
  if (bad(draft.shipping)) return "Shipping needs a number. Use 0 for none.";
  for (const d of DECORATIONS) {
    const { setup, rows } = draft.decorations[d];
    if (setup.trim() && bad(setup)) return `${DECORATION_LABEL[d]} setup needs a number.`;
    for (const r of rows) {
      // An empty price is a row Julian hasn't got to yet, unless it's the only gap.
      if (!r.price.trim()) continue;
      if (bad(r.price)) return `${DECORATION_LABEL[d]} has a price that isn't a number.`;
      if (!(num(r.qty) >= 1)) return `${DECORATION_LABEL[d]} has a price with no quantity.`;
    }
    const qtys = rows.filter((r) => r.price.trim()).map((r) => whole(r.qty));
    const twice = qtys.find((q, i) => qtys.indexOf(q) !== i);
    if (twice) return `${DECORATION_LABEL[d]} has two rows for ${twice}+ pcs.`;
  }
  return null;
}

/**
 * The whole price list on one screen: the numbers on the left, what they add
 * up to on the right, before anything is saved.
 */
export function PricesTab({ recipe, products }: { recipe: PricingRecipe; products: CheckerProduct[] }) {
  const router = useRouter();
  const { toast } = useToast();
  const [saving, startSave] = useTransition();
  const [draft, setDraft] = useState(() => toDraft(recipe));
  const [saved, setSaved] = useState(recipe);
  const [decoration, setDecoration] = useState<QuoteDecoration>("screen");

  const live = useMemo(() => fromDraft(draft), [draft]);
  const problem = problemWith(draft);
  const dirty = problem !== null || JSON.stringify(live) !== JSON.stringify(saved);

  // Closing the tab on unsaved numbers asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function save() {
    if (problem) {
      toast({ title: "Not saved", description: problem, variant: "error" });
      return;
    }
    startSave(async () => {
      const res = await updatePricingRecipeAction(live);
      if (res.error) {
        toast({ title: "Not saved", description: res.error, variant: "error" });
        return;
      }
      setSaved(live);
      toast({ title: "Prices saved", description: "Every product uses them now.", variant: "success" });
      router.refresh();
    });
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2" aria-label="How a price is worked out">
        {INGREDIENTS.map((g, i) => (
          <Fragment key={g.key}>
            {i > 0 && <span className="font-bold text-dream-muted">+</span>}
            <span className="inline-flex items-center gap-2 whitespace-nowrap rounded-full border border-dream-line-strong bg-white px-3 py-1.5 text-sm font-semibold text-dream-ink">
              <Swatch className={g.bg} />
              {g.key === "setup" ? <>Setup &divide; pieces</> : g.label}
            </span>
          </Fragment>
        ))}
      </div>

      {/* Phones get the checker first: checking a price is the thing you'd do standing up. */}
      <div className="mt-6 grid items-start gap-5 lg:grid-cols-2">
        <div className="min-w-0 lg:order-2">
          <Checker recipe={live} products={products} decoration={decoration} onDecoration={setDecoration} />
        </div>
        <div className="min-w-0 lg:order-1">
          <Numbers draft={draft} onChange={setDraft} decoration={decoration} onDecoration={setDecoration}>
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={save} loading={saving} disabled={!dirty} className="w-full sm:w-auto">
                Save prices
              </Button>
              <span className="text-sm text-dream-muted" role="status">
                {dirty ? (problem ?? "Not saved yet") : "Saved"}
              </span>
            </div>
          </Numbers>
        </div>
      </div>
    </div>
  );
}

/* --------------------------------- numbers --------------------------------- */

function Numbers({
  draft,
  onChange,
  decoration,
  onDecoration,
  children,
}: {
  draft: Draft;
  onChange: (d: Draft) => void;
  decoration: QuoteDecoration;
  onDecoration: (d: QuoteDecoration) => void;
  children: React.ReactNode;
}) {
  const uid = useId();
  const current = draft.decorations[decoration];
  const patch = (next: Partial<typeof current>) =>
    onChange({ ...draft, decorations: { ...draft.decorations, [decoration]: { ...current, ...next } } });
  const patchRow = (id: string, next: Partial<RowDraft>) =>
    patch({ rows: current.rows.map((r) => (r.id === id ? { ...r, ...next } : r)) });

  return (
    <Card className="p-5">
      <h2 className="font-display text-lg font-semibold text-dream-ink">Your numbers</h2>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <Field label="Shirt markup" htmlFor={`${uid}-markup`}>
          <NumberBox
            id={`${uid}-markup`}
            value={draft.markup}
            onChange={(markup) => onChange({ ...draft, markup })}
            after="%"
          />
        </Field>
        <Field label="Shipping per piece" htmlFor={`${uid}-ship`}>
          <NumberBox
            id={`${uid}-ship`}
            value={draft.shipping}
            onChange={(shipping) => onChange({ ...draft, shipping })}
            before="$"
          />
        </Field>
      </div>

      <div className="mt-5 border-t border-dream-line pt-5">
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
      </div>

      <div className="mt-5 border-t border-dream-line pt-5">{children}</div>
    </Card>
  );
}

/* --------------------------------- checker --------------------------------- */

function Checker({
  recipe,
  products,
  decoration,
  onDecoration,
}: {
  recipe: PricingRecipe;
  products: CheckerProduct[];
  decoration: QuoteDecoration;
  onDecoration: (d: QuoteDecoration) => void;
}) {
  const uid = useId();
  const options = products.length > 0 ? products : [{ id: "example", name: "Basic tee", blankCost: 3 }];
  const [productId, setProductId] = useState(options[0].id);
  const [qtyText, setQtyText] = useState("20");
  const [prints, setPrints] = useState([{ id: 0, location: "Front", colours: 1 }]);
  const printSeq = useRef(1);

  const product = options.find((p) => p.id === productId) ?? options[0];
  const qty = whole(qtyText);
  const pricing = productPricing(product.blankCost, recipe, [decoration]);
  const job = { qty, prints, decoration };
  const price = pricing ? priceJob(pricing, job) : null;
  const isScreen = decoration === "screen";

  const setPrint = (id: number, next: Partial<(typeof prints)[number]>) =>
    setPrints((list) => list.map((p) => (p.id === id ? { ...p, ...next } : p)));
  function addPrint() {
    const used = prints.map((p) => p.location);
    const location = LOCATIONS.find((l) => !used.includes(l)) ?? LOCATIONS[0];
    setPrints([...prints, { id: printSeq.current++, location, colours: 1 }]);
  }

  const captions = price && {
    garment: `+${recipe.markupPct}% markup`,
    setup: `${isScreen ? `${price.screens} screen${price.screens === 1 ? "" : "s"}, ` : ""}${formatCAD(price.setupTotal).replace(/\.00$/, "")} / ${qty}`,
    printing:
      prints.length > 1
        ? `${prints.length} prints x ${formatCAD(printingPriceAt(pricing!.rates[decoration]!.printing, qty))}`
        : "1 print",
    shipping: "built in",
  };

  return (
    <Card className="p-5">
      <h2 className="font-display text-lg font-semibold text-dream-ink">Price checker</h2>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field label="Product" htmlFor={`${uid}-product`} className="min-w-0">
          <Select id={`${uid}-product`} value={product.id} onChange={(e) => setProductId(e.target.value)}>
            {options.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({formatCAD(p.blankCost)} blank)
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Decoration" htmlFor={`${uid}-decoration`} className="min-w-0">
          <Select
            id={`${uid}-decoration`}
            value={decoration}
            onChange={(e) => onDecoration(e.target.value as QuoteDecoration)}
          >
            {DECORATIONS.map((d) => (
              <option key={d} value={d}>
                {DECORATION_LABEL[d]}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-2">
        <Field label="Pieces" htmlFor={`${uid}-qty`} className="w-24">
          <Input
            id={`${uid}-qty`}
            inputMode="numeric"
            value={qtyText}
            onChange={(e) => setQtyText(e.target.value)}
            onBlur={() => setQtyText(String(qty))}
          />
        </Field>
        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={n === qty}
              onClick={() => setQtyText(String(n))}
              className={cn(
                "h-10 rounded-full border px-3.5 text-sm font-semibold transition-colors",
                n === qty
                  ? "border-dream-ink bg-dream-ink text-white"
                  : "border-dream-line-strong bg-white text-dream-ink hover:border-dream-purple",
              )}
            >
              {n}
            </button>
          ))}
        </div>
      </div>

      <Label className="mt-4 block">Prints</Label>
      <div className="mt-1.5 space-y-2">
        {prints.map((p, i) => (
          <div key={p.id} className="flex items-center gap-2">
            <div className="min-w-0 max-w-44 flex-1">
              <Select
                aria-label={`Print ${i + 1} placement`}
                value={p.location}
                onChange={(e) => setPrint(p.id, { location: e.target.value })}
              >
                {LOCATIONS.map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </Select>
            </div>
            {isScreen && (
              <div className="inline-flex shrink-0 items-center rounded-lg border border-dream-line">
                <StepButton
                  label={`Fewer colours, print ${i + 1}`}
                  disabled={p.colours <= 1}
                  onClick={() => setPrint(p.id, { colours: p.colours - 1 })}
                >
                  &minus;
                </StepButton>
                <span className="w-[4.75rem] text-center text-sm font-semibold tabular-nums text-dream-ink">
                  {p.colours} colour{p.colours === 1 ? "" : "s"}
                </span>
                <StepButton
                  label={`More colours, print ${i + 1}`}
                  disabled={p.colours >= MAX_COLOURS}
                  onClick={() => setPrint(p.id, { colours: p.colours + 1 })}
                >
                  +
                </StepButton>
              </div>
            )}
            {prints.length > 1 && (
              <RemoveButton
                label={`Remove print ${i + 1}`}
                onClick={() => setPrints(prints.filter((x) => x.id !== p.id))}
              />
            )}
          </div>
        ))}
      </div>
      {prints.length < LOCATIONS.length && <LinkButton onClick={addPrint}>+ Add a print</LinkButton>}

      {pricing && price && captions ? (
        <>
          <p className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-1" aria-live="polite">
            <span className="font-display text-5xl font-extrabold leading-none tracking-tight tabular-nums text-dream-ink">
              {formatCAD(price.perUnit)}
            </span>
            <span className="text-sm text-dream-muted">
              each, {formatCAD(price.total)} for {qty}
            </span>
          </p>
          <div className="mt-3.5 flex h-5 overflow-hidden rounded-md" aria-hidden="true">
            {INGREDIENTS.map((g) => (
              <span
                key={g.key}
                className={cn("block h-full transition-[width] duration-300", g.bg)}
                style={{ width: `${(price.parts[g.key] / price.perUnit) * 100}%` }}
              />
            ))}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {INGREDIENTS.map((g) => (
              <div key={g.key} className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-dream-muted">
                  <Swatch className={g.bg} />
                  {g.label}
                </div>
                <div className="font-display text-lg font-bold tabular-nums text-dream-ink">
                  {formatCAD(price.parts[g.key])}
                </div>
                <div className="text-xs text-dream-muted">{captions[g.key]}</div>
              </div>
            ))}
          </div>
          <p className="mt-5 text-sm font-semibold text-dream-ink">Price per piece, 1 to 500 pieces</p>
          <PriceChart pricing={pricing} job={job} />
        </>
      ) : (
        <p className="mt-5 rounded-xl border border-dashed border-dream-line-strong p-4 text-sm text-dream-muted">
          {isDecorationPriced(recipe.decorations[decoration])
            ? "This product has no blank cost yet."
            : `Add your ${DECORATION_LABEL[decoration]} numbers to see a price. Customers can't pick it until then.`}
        </p>
      )}
    </Card>
  );
}

/* ---------------------------------- pieces ---------------------------------- */

function Swatch({ className }: { className: string }) {
  return <span aria-hidden="true" className={cn("h-2.5 w-2.5 shrink-0 rounded-[3px]", className)} />;
}

/** A number with its unit inside the box. */
function NumberBox({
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

function StepButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="h-10 w-9 text-base font-semibold text-dream-ink transition-colors hover:text-dream-purple disabled:opacity-30"
    >
      {children}
    </button>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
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

function LinkButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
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
