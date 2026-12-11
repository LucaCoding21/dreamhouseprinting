"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/Input";
import { Field } from "@/components/ui/Field";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { InfoTip } from "@/components/ui/InfoTip";
import { useToast } from "@/components/ui/use-toast";
import type { TurnaroundSettings } from "@/lib/pricing/turnaroundSettings";
import { updateTurnaroundSettingsAction } from "@/app/admin/settings/actions";
import { StickySave } from "./StickySave";

/** Rows are held as strings so a half-typed number never snaps back to 0. */
interface RushRowDraft {
  id: string;
  days: string;
  pct: string;
}

let rowSeq = 0;
const newRowId = () => `row-${Date.now()}-${rowSeq++}`;

/** Whole non-negative number of days. */
const whole = (v: string) => Math.max(0, Math.round(Number(v) || 0));

const REMOVE_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="h-3.5 w-3.5" aria-hidden>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

export function RushTab({ settings }: { settings: TurnaroundSettings }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();

  const [standardMinDays, setStandardMinDays] = useState(String(settings.standardMinDays));
  const [standardDays, setStandardDays] = useState(String(settings.standardDays));
  const [rushRows, setRushRows] = useState<RushRowDraft[]>(() =>
    settings.rushTiers.map((t) => ({ id: t.id, days: String(t.days), pct: String(t.pct) }))
  );

  function save() {
    const payload: TurnaroundSettings = {
      standardMinDays: whole(standardMinDays) || settings.standardMinDays,
      standardDays: whole(standardDays) || settings.standardDays,
      rushTiers: rushRows
        .map((r) => ({ id: r.id, days: whole(r.days), pct: Math.max(0, Number(r.pct) || 0) }))
        .filter((t) => t.days > 0 && t.pct > 0)
        .sort((a, b) => b.days - a.days),
    };

    start(async () => {
      const res = await updateTurnaroundSettingsAction(payload);
      if (res.error) toast({ title: "Failed", description: res.error, variant: "error" });
      else {
        toast({ title: "Rush settings saved", variant: "success" });
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Turnaround and rush</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="max-w-sm">
            <Field
              label="Standard turnaround (business days)"
              htmlFor="dp-standard-min-days"
              hint="Counted from when the customer has approved the proof and paid. Customers see it on their order page and next to the rush choices. New orders start with this; change one order from its In hands box."
            >
              <div className="flex items-center gap-2 text-sm text-dream-muted">
                <Input
                  id="dp-standard-min-days"
                  aria-label="Fewest business days"
                  type="number"
                  min={1}
                  step="1"
                  value={standardMinDays}
                  onChange={(e) => setStandardMinDays(e.target.value)}
                  className="w-20"
                />
                <span>to</span>
                <Input
                  id="dp-standard-days"
                  aria-label="Most business days"
                  type="number"
                  min={1}
                  step="1"
                  value={standardDays}
                  onChange={(e) => setStandardDays(e.target.value)}
                  className="w-20"
                />
                <span>days</span>
              </div>
            </Field>
          </div>

          <div className="border-t border-dream-line pt-4">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-semibold text-dream-ink">Rush choices</span>
              <InfoTip text="The I just want it sooner options customers see at checkout. The percent is charged on the pre-tax job total." />
            </div>
            <p className="mt-1 mb-3 text-xs text-dream-muted">
              Remove every row to hide rush options from customers.
            </p>
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-dream-muted">
                <span className="w-24">Business days</span>
                <span className="w-24">Extra %</span>
              </div>
              {rushRows.map((row, i) => (
                <div key={row.id} className="flex items-center gap-1.5">
                  <Input
                    id={`dp-rush-days-${i}`}
                    aria-label="Business days"
                    type="number"
                    min={1}
                    step="1"
                    value={row.days}
                    placeholder="5"
                    onChange={(e) =>
                      setRushRows(rushRows.map((r, j) => (j === i ? { ...r, days: e.target.value } : r)))
                    }
                    className="h-8 w-24"
                  />
                  <div className="flex w-24 items-center gap-1">
                    <Input
                      id={`dp-rush-pct-${i}`}
                      aria-label="Extra percent"
                      type="number"
                      min={0}
                      step="1"
                      value={row.pct}
                      placeholder="15"
                      onChange={(e) =>
                        setRushRows(rushRows.map((r, j) => (j === i ? { ...r, pct: e.target.value } : r)))
                      }
                      className="h-8 min-w-0"
                    />
                    <span className="text-sm text-dream-muted">%</span>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove the ${row.days || "new"} day rush option`}
                    title="Remove this rush option"
                    className="-m-1 shrink-0 rounded p-2 text-dream-faint transition-colors hover:bg-dream-danger-soft hover:text-dream-danger"
                    onClick={() => setRushRows(rushRows.filter((_, j) => j !== i))}
                  >
                    {REMOVE_ICON}
                  </button>
                </div>
              ))}
              {rushRows.length === 0 && (
                <p className="text-[11px] text-dream-faint">
                  No rush options. Customers only see your standard turnaround.
                </p>
              )}
              <button
                type="button"
                className="py-1 text-xs font-semibold text-dream-purple hover:underline"
                onClick={() => setRushRows([...rushRows, { id: newRowId(), days: "", pct: "" }])}
              >
                + Add rush option
              </button>
            </div>
          </div>
        </CardContent>
      </Card>

      <StickySave label="Save" pending={pending} onClick={save} />
    </div>
  );
}
