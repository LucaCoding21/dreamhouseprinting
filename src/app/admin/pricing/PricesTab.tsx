"use client";

import { Fragment, useId, useMemo, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  DecorationNumbers,
  LinkButton,
  NumberBox,
  RemoveButton,
  fromDraft,
  problemWith,
  toDraft,
  whole,
  type Draft,
} from "@/components/admin/PriceFields";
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
  applyOwnPricing,
  parsePriceRules,
  priceJob,
  printingPriceAt,
  productPricing,
  regularBlankCost,
  type PriceSource,
  type PricingRecipe,
} from "@/lib/pricing/recipe";
import type { QuoteDecoration } from "@/lib/db/rows";
import type { PriceImpact } from "@/lib/pricing/priceGuards";
import { PriceConfirmDialog } from "@/components/admin/PriceConfirmDialog";
import { useUnsavedGuard } from "@/components/admin/useUnsavedGuard";
import { updatePricingRecipeAction } from "./actions";
import { PriceChart } from "./PriceChart";
import { CheckerProductPicker } from "./CheckerProductPicker";

export interface CheckerProduct extends PriceSource {
  id: string;
  name: string;
  image?: string | null;
  brand?: string | null;
  style?: string | null;
  isActive?: boolean;
  /** Decorations it is sold with. Absent = all of them. */
  allowed?: QuoteDecoration[];
}

const PRESETS = [20, 50, 100, 250];
const LOCATIONS = ["Front", "Back", "Left chest", "Sleeve"];
const MAX_COLOURS = 8;

const INGREDIENTS = [
  { key: "garment", label: "Shirt", bg: "bg-dream-ink" },
  { key: "setup", label: "Setup", bg: "bg-dream-sun" },
  { key: "printing", label: "Printing", bg: "bg-dream-purple" },
  { key: "shipping", label: "Shipping", bg: "bg-dream-lavender" },
] as const;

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
  const [confirm, setConfirm] = useState<PriceImpact | null>(null);

  const live = useMemo(() => fromDraft(draft), [draft]);
  const problem = problemWith(draft);
  const dirty = problem !== null || JSON.stringify(live) !== JSON.stringify(saved);
  // Leaving with unsaved numbers (closing the tab or clicking away) asks first.
  const guard = useUnsavedGuard(() => dirty);

  function save(confirmed = false) {
    if (problem) {
      toast({ title: "Not saved", description: problem, variant: "error" });
      return;
    }
    startSave(async () => {
      const res = await updatePricingRecipeAction(live, { confirmed });
      if (res.confirm) {
        setConfirm(res.confirm);
        return;
      }
      setConfirm(null);
      if (res.error) {
        toast({ title: "Not saved", description: res.error, variant: "error" });
        return;
      }
      setSaved(live);
      toast({ title: "Shop prices saved", variant: "success" });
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
              <Button onClick={() => save()} loading={saving} disabled={!dirty} className="w-full sm:w-auto">
                Save prices
              </Button>
              <span className="text-sm text-dream-muted" role="status">
                {dirty ? (problem ?? "Not saved yet") : "Saved"}
              </span>
            </div>
          </Numbers>
        </div>
      </div>
      <PriceConfirmDialog impact={confirm} saving={saving} onCancel={() => setConfirm(null)} onConfirm={() => save(true)} />
      {guard.dialog}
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
  return (
    <Card className="p-5">
      <h2 className="font-display text-lg font-semibold text-dream-ink">Shop prices</h2>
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
        <DecorationNumbers draft={draft} onChange={onChange} decoration={decoration} onDecoration={onDecoration} />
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
  const options = products.length > 0 ? products : [{ id: "example", name: "Basic tee", wholesale_cost: 3, pricing_rules: null }];
  // "Shop prices" on a product lands here with that product picked.
  const asked = useSearchParams().get("product");
  const [productId, setProductId] = useState(options.find((p) => p.id === asked)?.id ?? options[0].id);
  const [qtyText, setQtyText] = useState("20");
  const [prints, setPrints] = useState([{ id: 0, location: "Front", colours: 1 }]);
  const printSeq = useRef(1);

  const product = options.find((p) => p.id === productId) ?? options[0];
  const qty = whole(qtyText);
  const sold = !product.allowed || product.allowed.includes(decoration);
  const pricing = sold ? productPricing(product, recipe, [decoration]) : null;
  const job = { qty, prints, decoration };
  const price = pricing ? priceJob(pricing, job) : null;
  const isScreen = decoration === "screen";
  const { own } = parsePriceRules(product.pricing_rules);

  const setPrint = (id: number, next: Partial<(typeof prints)[number]>) =>
    setPrints((list) => list.map((p) => (p.id === id ? { ...p, ...next } : p)));
  function addPrint() {
    const used = prints.map((p) => p.location);
    const location = LOCATIONS.find((l) => !used.includes(l)) ?? LOCATIONS[0];
    setPrints([...prints, { id: printSeq.current++, location, colours: 1 }]);
  }

  const captions = price && {
    garment: `+${applyOwnPricing(recipe, own).markupPct}% markup${own?.extra ? `, ${own.extra > 0 ? "+" : "-"}${formatCAD(Math.abs(own.extra))}` : ""}`,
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
        <div className="min-w-0">
          <Label className="mb-1.5 block">Product</Label>
          <CheckerProductPicker
            products={options}
            value={product}
            onChange={setProductId}
            qty={qty}
            ownPrice={(p) => !!parsePriceRules(p.pricing_rules).own}
            priceFor={(p) => {
              if (p.allowed && !p.allowed.includes(decoration)) return null;
              const pp = productPricing(p, recipe, [decoration]);
              return pp ? priceJob(pp, job).perUnit : null;
            }}
          />
          <p className="mt-1 text-xs text-dream-muted">{formatCAD(regularBlankCost(product))} blank</p>
        </div>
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
          {!sold
            ? `${product.name} isn't sold with ${DECORATION_LABEL[decoration]}.`
            : isDecorationPriced(recipe.decorations[decoration])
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
