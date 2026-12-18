"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/Dialog";
import { formatCAD } from "@/lib/money";
import { STATUS_META, TRACKER_STAGES, isBackwardStatus, statusStageIndex } from "@/lib/orderStatus";
import { PRE_APPROVAL_STATUSES } from "@/lib/orders/turnaround";
import { statusMoveTemplate } from "@/lib/orders/statusEmail";
import { TEMPLATE_GUIDE } from "@/lib/email/orderEmail";
import type { OrderStatus } from "@/lib/db/rows";
import type { Detail } from "./shared";

const PRODUCTION_OR_LATER = new Set<string>(["in_production", "quality_check", "shipped", "ready_for_pickup", "completed"]);
const APPROVED_OR_LATER = new Set<string>(["approved", ...PRODUCTION_OR_LATER]);

/**
 * Confirm for every manual status move (stage stepper, status menu, resume from
 * hold). Says what the move skips, what it promises the customer that isn't
 * true yet, and which email goes out, with a way to send none. Step-backs
 * default to no email: a reprint rarely needs the customer told again.
 */
export function StatusChangeConfirm({
  open,
  onOpenChange,
  from,
  to,
  detail,
  pending,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  from: OrderStatus;
  to: OrderStatus | null;
  detail: Detail;
  pending: boolean;
  onConfirm: (opts: { silent: boolean }) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {to && (
          <MoveBody
            key={to}
            from={from}
            to={to}
            detail={detail}
            pending={pending}
            onCancel={() => onOpenChange(false)}
            onConfirm={onConfirm}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function MoveBody({
  from,
  to,
  detail,
  pending,
  onCancel,
  onConfirm,
}: {
  from: OrderStatus;
  to: OrderStatus;
  detail: Detail;
  pending: boolean;
  onCancel: () => void;
  onConfirm: (opts: { silent: boolean }) => void;
}) {
  const { order, customer } = detail;
  const backwards = isBackwardStatus(from, to);
  const [silent, setSilent] = useState(backwards);

  const warnings: string[] = [];
  const i = statusStageIndex(from);
  const j = statusStageIndex(to);
  if (!backwards && i >= 0 && j > i + 1) {
    warnings.push(`Skips ${TRACKER_STAGES.slice(i + 1, j).map((s) => s.label).join(", ")}.`);
  }
  if (APPROVED_OR_LATER.has(to) && PRE_APPROVAL_STATUSES.has(from)) {
    warnings.push("The customer hasn't approved a proof.");
  }
  const total = ((order.pricing ?? {}) as { total?: number }).total ?? 0;
  if (PRODUCTION_OR_LATER.has(to) && !order.paid_at && total > 0) {
    warnings.push(`Not paid yet, ${formatCAD(total)} due.`);
  }

  const template = statusMoveTemplate(from, to);
  const recipient = order.guest_email || customer?.email || null;
  const emailTitle = template ? (TEMPLATE_GUIDE[template]?.title ?? STATUS_META[to].label) : null;
  const emailing = !!template && !!recipient && !silent;

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {backwards ? "Move back to" : "Move to"} &ldquo;{STATUS_META[to].label}&rdquo;?
        </DialogTitle>
        <DialogDescription>
          {STATUS_META[from].label} to {STATUS_META[to].label}.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-3 p-5 pt-0 text-sm">
        {warnings.length > 0 && (
          <ul className="space-y-1 rounded-lg border border-dream-warn/40 bg-dream-warn-soft px-3 py-2 text-dream-warn">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
        {!template ? (
          <p className="text-dream-muted">No email for this move.</p>
        ) : !recipient ? (
          <p className="text-dream-muted">No email on this order, nothing is sent.</p>
        ) : (
          <div className="space-y-2">
            <p className={emailing ? "text-dream-ink" : "text-dream-muted"}>
              {emailing ? (
                <>
                  Emails <span className="font-semibold">{recipient}</span>: &ldquo;{emailTitle}&rdquo;
                </>
              ) : (
                "No email."
              )}
            </p>
            <Checkbox
              id="status-move-silent"
              checked={silent}
              onChange={(e) => setSilent(e.target.checked)}
              label="Don't email the customer"
            />
          </div>
        )}
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="primary" loading={pending} onClick={() => onConfirm({ silent })}>
          {backwards ? "Move back" : "Move"}
        </Button>
      </DialogFooter>
    </>
  );
}
