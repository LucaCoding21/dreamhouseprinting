"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import { Badge } from "@/components/ui/Badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { cn } from "@/lib/cn";
import { formatCAD } from "@/lib/money";

/** What the picker needs to show one product. */
export interface PickerProduct {
  id: string;
  name: string;
  image?: string | null;
  brand?: string | null;
  style?: string | null;
  isActive?: boolean;
}

function Thumb({ src, size }: { src?: string | null; size: number }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dream-line bg-dream-bg"
      style={{ width: size, height: size }}
    >
      {src && <Image src={src} alt="" width={size} height={size} className="h-full w-full object-contain" />}
    </span>
  );
}

const meta = (p: PickerProduct) => [p.brand, p.style].filter(Boolean).join(" ");

/**
 * The price checker's product field: a button showing the picked product's
 * photo and name, opening a searchable list. Each row shows that product's
 * per-piece price for the job set up in the checker, so Julian can compare
 * products without picking each one.
 */
export function CheckerProductPicker<P extends PickerProduct>({
  products,
  value,
  onChange,
  priceFor,
  qty,
  ownPrice,
}: {
  products: P[];
  value: P;
  onChange: (id: string) => void;
  /** Per-piece price for the current checker job, or null when it can't be priced. */
  priceFor: (p: P) => number | null;
  qty: number;
  ownPrice: (p: P) => boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = useMemo(
    () => (q ? products.filter((p) => `${p.name} ${meta(p)}`.toLowerCase().includes(q)) : products),
    [products, q],
  );

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setQuery("");
          setOpen(true);
        }}
        className="flex h-14 w-full items-center gap-3 rounded-xl border border-dream-line-strong bg-white px-2 text-left transition-colors hover:border-dream-purple"
      >
        <Thumb src={value.image} size={40} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-dream-ink">{value.name}</span>
          {meta(value) && <span className="block truncate text-xs text-dream-muted">{meta(value)}</span>}
        </span>
        <span className="shrink-0 pr-1 text-sm font-semibold text-dream-purple">Change</span>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Pick a product</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 p-5 pt-0">
            <Input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, brand or style"
              aria-label="Search products"
            />
            <div className="flex items-center justify-between px-1 text-xs font-semibold text-dream-muted">
              <span>{shown.length} product{shown.length === 1 ? "" : "s"}</span>
              <span>Per piece at {qty}</span>
            </div>
            <ul className="-mx-1 max-h-[55vh] overflow-y-auto">
              {shown.map((p) => {
                const price = priceFor(p);
                const on = p.id === value.id;
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      aria-pressed={on}
                      onClick={() => {
                        onChange(p.id);
                        setOpen(false);
                      }}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors",
                        on ? "bg-dream-lavender-mist" : "hover:bg-dream-bg",
                      )}
                    >
                      <Thumb src={p.image} size={48} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-dream-ink">{p.name}</span>
                        <span className="flex flex-wrap items-center gap-1.5">
                          {meta(p) && <span className="truncate text-xs text-dream-muted">{meta(p)}</span>}
                          {ownPrice(p) && <Badge variant="purple">Own price</Badge>}
                          {p.isActive === false && <Badge variant="neutral">Hidden</Badge>}
                        </span>
                      </span>
                      <span className="shrink-0 text-sm font-semibold tabular-nums text-dream-ink">
                        {price !== null ? formatCAD(price) : <span className="text-dream-faint">-</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
              {shown.length === 0 && (
                <li className="py-8 text-center text-sm text-dream-muted">Nothing matches &ldquo;{query}&rdquo;.</li>
              )}
            </ul>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
