"use client";

import { useState, useTransition } from "react";
import { formatCAD } from "@/lib/money";
import { Button } from "@/components/ui/Button";
import { usePaymentChooser } from "./PaymentChooser";
import type { OrderViewActions } from "./types";

/**
 * Loud balance-due strip pinned ABOVE the order tracker. Exists for the
 * admin-skipped-proof path: when an order goes straight to approved or
 * production with no proof to approve, nothing else on the page asks the
 * customer for money, and they read the tracker and leave. Hidden whenever a
 * pending proof is showing (ProofPanel's "Approve & pay" owns that moment) or
 * a reported e-transfer is being verified.
 */
export function BalanceDueBanner({
  amountDue,
  payNow,
}: {
  amountDue: number;
  payNow: OrderViewActions["payNow"];
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const chooser = usePaymentChooser();

  function payByCard() {
    start(async () => {
      setError(null);
      const r = await payNow();
      if (r.url) window.location.assign(r.url);
      else setError(r.error ?? "Could not start checkout. Please try again.");
    });
  }

  return (
    <div className="rounded-3xl bg-dream-sun px-5 py-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="min-w-0 flex-1">
          <div className="font-display text-base sm:text-lg font-extrabold text-dream-ink">
            Balance due: {formatCAD(amountDue)}
          </div>
          <p className="mt-0.5 text-sm text-dream-ink/80">
            Your order is confirmed. Complete payment so we can keep it moving.
          </p>
        </div>
        <Button
          variant="primary"
          loading={pending}
          onClick={() => (chooser ? chooser() : payByCard())}
        >
          {pending ? "Starting checkout…" : `Pay ${formatCAD(amountDue)}`}
        </Button>
      </div>
      {error && <p className="mt-2 text-sm text-dream-danger">{error}</p>}
    </div>
  );
}
