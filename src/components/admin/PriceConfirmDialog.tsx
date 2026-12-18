"use client";

import { Button } from "@/components/ui/Button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/Dialog";
import { formatCAD } from "@/lib/money";
import type { PriceImpact } from "@/lib/pricing/priceGuards";

/** Before and after for the products a price save would move a lot, with a way back. */
export function PriceConfirmDialog({
  impact,
  saving,
  onCancel,
  onConfirm,
}: {
  impact: PriceImpact | null;
  saving: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const below = impact?.moves.some((m) => m.belowBlank);
  const more = impact ? impact.total - impact.moves.length : 0;
  return (
    <Dialog open={impact !== null} onOpenChange={(o) => !o && !saving && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{below ? "Below blank cost" : "Big price change"}</DialogTitle>
          <DialogDescription>Price per piece at {impact?.qty} pieces, 1 colour print.</DialogDescription>
        </DialogHeader>
        <ul className="space-y-2 px-5 pb-4 text-sm">
          {impact?.moves.map((m) => (
            <li key={m.name} className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate text-dream-ink" title={m.name}>
                {m.name}
                {m.belowBlank && (
                  <span className="ml-2 rounded bg-dream-danger-soft px-1.5 py-0.5 text-xs font-semibold text-dream-danger">
                    below blank
                  </span>
                )}
              </span>
              <span className="shrink-0 whitespace-nowrap tabular-nums">
                <span className="text-dream-muted">{m.before === null ? "-" : formatCAD(m.before)}</span>
                <span className="mx-1.5 text-dream-faint">to</span>
                <span className="font-semibold text-dream-ink">{m.after === null ? "-" : formatCAD(m.after)}</span>
              </span>
            </li>
          ))}
          {more > 0 && (
            <li className="text-dream-muted">
              and {more} more {more === 1 ? "product" : "products"}
            </li>
          )}
        </ul>
        <DialogFooter>
          <Button variant="ghost" onClick={onCancel} disabled={saving}>
            Go back
          </Button>
          <Button variant={below ? "danger" : "primary"} loading={saving} onClick={onConfirm}>
            Save anyway
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
