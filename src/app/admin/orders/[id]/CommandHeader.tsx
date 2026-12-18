"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/DropdownMenu";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/use-toast";
import { cn } from "@/lib/cn";
import { formatCAD } from "@/lib/money";
import { STATUS_META } from "@/lib/orderStatus";
import { fmtDaysRange, parseTurnaround } from "@/lib/orders/turnaround";
import { ORDER_STATUSES, type OrderStatus } from "@/lib/db/rows";
import {
  setOrderStatusAction,
  addOrderNoteAction,
  sendInvoiceAction,
  setTrackingAction,
} from "../actions";
import { EtransferVerify } from "./EtransferVerify";
import { ProofReviewDialog } from "./ProofReviewDialog";
import { OrderTopSummary } from "./OrderTopSummary";
import { StatusChangeConfirm } from "./StatusChangeConfirm";
import { goToSendPanel, useApprovalState } from "./SendForApprovalPanel";
import { LBL, fmtDay, relativeTime, nextAction, useOrderAction, type Can, type Detail } from "./shared";

const PRE_APPROVAL = new Set<string>(["draft", "submitted", "in_review", "proof_ready", "changes_requested"]);

export function CommandHeader({ detail, can, who }: { detail: Detail; can: Can; who: string }) {
  const { order } = detail;
  const { toast } = useToast();
  const { pending, run } = useOrderAction();
  const [proofOpen, setProofOpen] = useState(false);

  const status = order.status as OrderStatus;
  const kind = nextAction(order);

  const pricing = (order.pricing ?? {}) as { total?: number };
  const total = pricing.total ?? 0;

  // No due date yet: a business-day order whose count hasn't started. Say the rule.

  const [jumpOpen, setJumpOpen] = useState(false);
  const [invoiceConfirm, setInvoiceConfirm] = useState(false);
  const [approveConfirm, setApproveConfirm] = useState(false);
  const [approveReason, setApproveReason] = useState("");
  const [shipOpen, setShipOpen] = useState(false);
  const [moveTo, setMoveTo] = useState<OrderStatus | null>(null);
  const [tracking, setTracking] = useState(order.shipping_tracking ?? "");

  // Approve on the customer's behalf, recording WHY as an internal note (paper
  // trail, with many orders, an on-behalf approval needs a reason on record).
  function approveOnBehalf() {
    const reason = approveReason.trim();
    if (!reason) return;
    run(
      async () => {
        const r = await setOrderStatusAction(order.id, "approved");
        if (!r.error) await addOrderNoteAction(order.id, `Approved on customer's behalf: ${reason}`, "internal");
        return r;
      },
      "Proof approved",
      () => {
        setApproveConfirm(false);
        setApproveReason("");
      },
    );
  }

  // Proof coverage + "changed since sent", shared with the send panel under
  // the items (that's where Send for approval lives now).
  const {
    pendingProofs,
    proofLines,
    allLinesCovered,
    coverageCaption,
    canSend,
    lastSentAt,
    lastEditAt,
    changedSinceSend,
    panelVisible,
  } = useApprovalState(detail);

  // Latest change request (for the changes_requested callout).
  const latestChange = detail.proofs
    .filter((p) => p.status === "changes_requested" && p.change_request_comment)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0];

  function applyStatusMove(target: OrderStatus, confirmed = false, silent = false) {
    run(
      () => setOrderStatusAction(order.id, target, confirmed, { silent }),
      silent ? "Status updated, no email sent" : "Status updated",
      () => {
        setJumpOpen(false);
        setMoveTo(null);
      },
    );
  }

  function goToStatus(target: OrderStatus, confirmed = false) {
    if (target === status) return;
    // Cancelling has its own confirm; every other manual move goes through
    // the move dialog (what it skips, which email goes out, or none).
    if (target === "cancelled") {
      applyStatusMove(target, confirmed);
      return;
    }
    setJumpOpen(false);
    setMoveTo(target);
  }

  function putOnHold() {
    const reason = window.prompt("Reason for hold (optional), added as an internal comment:") ?? "";
    run(async () => {
      const r = await setOrderStatusAction(order.id, "on_hold");
      if (!r.error && reason.trim()) await addOrderNoteAction(order.id, `On hold: ${reason.trim()}`, "internal");
      return r;
    }, "Order placed on hold");
  }

  function sendInvoice() {
    if (PRE_APPROVAL.has(status)) {
      setInvoiceConfirm(true);
      return;
    }
    run(() => sendInvoiceAction(order.id), order.invoice_sent_at ? "Payment link re-sent" : "Payment link emailed");
  }

  function markShipped() {
    const willTrack = tracking.trim() !== "";
    run(
      () => (willTrack ? setTrackingAction(order.id, tracking) : setOrderStatusAction(order.id, "shipped")),
      "Order marked shipped",
      () => setShipOpen(false),
    );
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/o/${order.public_token}`);
      toast({ title: "Order link copied", variant: "success" });
    } catch {
      toast({ title: "Could not copy link", variant: "error" });
    }
  }

  const pickProof = () => setProofOpen(true);
  const hero = renderHero();

  const turnaround = parseTurnaround(order.turnaround ?? null);
  const isRush = order.shipping_method === "rush" || (((order.pricing ?? {}) as { rush?: number }).rush ?? 0) > 0;

  return (
    <div className="space-y-5 rounded-xl border border-dream-line bg-dream-surface p-5 shadow-sm sm:p-6">
      {/* Row 1, nav + utilities */}
      <div className="flex items-center justify-between gap-3">
        <Link href="/admin/orders" className="text-sm text-dream-purple hover:underline">
          Back to orders
        </Link>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={copyLink}>
            Copy order link
          </Button>
          {can.edit && (
            <DropdownMenu>
              <DropdownMenuTrigger className="flex h-8 w-8 items-center justify-center rounded-lg border border-dream-line bg-white text-dream-ink transition-colors hover:bg-dream-bg" aria-label="More actions">
                <span className="text-lg leading-none">⋯</span>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem disabled={status === "on_hold"} onClick={putOnHold}>
                  Put on hold
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={status === "cancelled"}
                  className="text-dream-danger hover:bg-dream-danger-soft"
                  onClick={() => {
                    // The prompt IS the human confirmation the server requires to
                    // cancel a paid order, so pass confirmed through.
                    if (window.confirm("Cancel this order?")) goToStatus("cancelled", true);
                  }}
                >
                  Cancel order
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {/* Row 2, identity + status + the money/stage summary, all above the fold */}
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
        <div className="min-w-0">
          {/* Status sits ABOVE the number as a plain coloured word at every
              width, like a kicker. No pill (per Julian). */}
          <div className="flex flex-col items-start gap-1">
            {can.edit ? (
              // Same dropdown as "Starting status" on the new-order page. Forward
              // moves apply at once, backward ones confirm first (goToStatus).
              // Cancelling stays in the menu, it has its own confirm.
              <label className="flex items-center gap-2 text-[13px] font-semibold text-dream-muted">
                Status
                <Select
                  value={status}
                  disabled={pending}
                  onChange={(e) => goToStatus(e.target.value as OrderStatus)}
                  aria-label="Order status"
                  className={cn(
                    "h-8 w-auto py-0 pr-8 text-[13px] font-semibold",
                    status === "changes_requested" ? "text-dream-warn" : "text-dream-ink",
                  )}
                >
                  {ORDER_STATUSES.filter(
                    // quality_check is legacy (folded into production).
                    (s) => (s !== "cancelled" && s !== "quality_check") || s === status,
                  ).map((s) => (
                    <option key={s} value={s}>
                      {STATUS_META[s].label}
                    </option>
                  ))}
                </Select>
              </label>
            ) : (
              <span className={cn("text-[13px] font-semibold", status === "changes_requested" ? "text-dream-warn" : "text-dream-muted")}>
                {STATUS_META[status].label}
              </span>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl font-bold text-dream-ink sm:text-3xl">Order {order.order_number ?? ""}</h1>
              {isRush && (
                <span className="rounded-full bg-dream-danger-soft px-2.5 py-0.5 text-xs font-bold text-dream-danger">
                  Rush{turnaround?.kind === "days" ? `, ${fmtDaysRange(turnaround)}` : ""}
                </span>
              )}
            </div>
          </div>
          {/* Customer on its own line, dates on the next. No dot separators:
              on a phone the middle dot wrapped between lines and read as
              clutter. Dates use whitespace instead. */}
          <div className="mt-1 text-sm">
            <div className="font-medium text-dream-ink">{who}</div>
            <div className="mt-0.5 flex flex-wrap gap-x-5 gap-y-0.5 text-dream-muted">
              <span>Created {fmtDay(order.created_at)}</span>
              {order.due_date && <span>Due {fmtDay(order.due_date)}</span>}
            </div>
          </div>
        </div>

        <OrderTopSummary order={order} />
      </div>

      {order.hold_note && (
        <div className="rounded-lg border border-dream-warn/40 bg-dream-warn-soft px-4 py-3 text-sm text-dream-warn">
          <strong>On hold:</strong> {order.hold_note}
        </div>
      )}

      {/* Row 3, hero action (with the stale-proof callout above it when it applies) */}
      {can.edit && (hero || changedSinceSend) && (
        <div className="border-t border-dream-line pt-5">
          {changedSinceSend && (
            <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-dream-warn/40 bg-dream-warn-soft px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-dream-warn">Order changed since it was sent for approval</p>
                <p className="mt-0.5 text-sm text-dream-warn">
                  {who} is looking at the old version. Last edit {relativeTime(lastEditAt!)}, last sent{" "}
                  {relativeTime(lastSentAt!)}.
                </p>
                {!allLinesCovered && <p className="mt-0.5 text-sm text-dream-warn">{coverageCaption}</p>}
              </div>
              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                {/* Same rule as everywhere else: it can only go out once every
                    line has a proof waiting. */}
                {allLinesCovered ? (
                  <Button variant="primary" className="w-full sm:w-auto" onClick={goToSendPanel}>
                    Go to Send for approval
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    className="w-full sm:w-auto"
                    disabled={!can.proofs}
                    onClick={pickProof}
                  >
                    Upload proof
                  </Button>
                )}
              </div>
            </div>
          )}
          {hero}
        </div>
      )}

      <ProofReviewDialog
        orderId={order.id}
        // Order-level upload: on a multi-item order the dialog asks which item
        // the proof is for, so every line ends up covered.
        lines={proofLines}
        open={proofOpen}
        onOpenChange={setProofOpen}
        orderNumber={order.order_number}
        customerName={who}
        isReplacement={status === "changes_requested" || status === "proof_ready"}
      />

      {/* Status move confirm, shared with the stage stepper */}
      <StatusChangeConfirm
        open={moveTo !== null}
        onOpenChange={(o) => !o && setMoveTo(null)}
        from={status}
        to={moveTo}
        detail={detail}
        pending={pending}
        onConfirm={({ silent }) => moveTo && applyStatusMove(moveTo, false, silent)}
      />

      {/* Status picker, opened by "Resume order" on an on-hold order */}
      <Dialog open={jumpOpen} onOpenChange={setJumpOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Jump to status</DialogTitle>
            <DialogDescription>Pick the status to resume at.</DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto p-5 pt-0">
            <ul className="space-y-1">
              {ORDER_STATUSES.map((s) => {
                const currentOne = s === status;
                return (
                  <li key={s}>
                    <button
                      type="button"
                      disabled={currentOne}
                      onClick={() => goToStatus(s)}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors",
                        currentOne ? "bg-dream-lavender-soft font-semibold text-dream-purple" : "text-dream-ink hover:bg-dream-bg",
                      )}
                    >
                      {STATUS_META[s].label}
                      {currentOne && <span className="text-xs">Current</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </DialogContent>
      </Dialog>

      {/* Invoice-before-approval confirm */}
      <Dialog open={invoiceConfirm} onOpenChange={setInvoiceConfirm}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Send invoice anyway?</DialogTitle>
            <DialogDescription>
              This proof isn’t approved yet ({STATUS_META[status].label}). You can still send the invoice, but the customer usually
              approves the proof first.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setInvoiceConfirm(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={pending}
              onClick={() => {
                setInvoiceConfirm(false);
                run(() => sendInvoiceAction(order.id), order.invoice_sent_at ? "Payment link re-sent" : "Payment link emailed");
              }}
            >
              Send anyway
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Approve on customer's behalf confirm */}
      <Dialog
        open={approveConfirm}
        onOpenChange={(o) => {
          setApproveConfirm(o);
          if (!o) setApproveReason("");
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Approve on the customer’s behalf?</DialogTitle>
            <DialogDescription>
              The order moves straight to Approved and the customer won’t get an approval email. Do this when the design is
              print-ready as-is, or when they already approved by text or phone.
            </DialogDescription>
          </DialogHeader>
          <div className="p-5 pt-0">
            <label className={`mb-1.5 block ${LBL}`}>
              Why are you approving for them? (internal, the customer never sees this)
            </label>
            <Textarea
              rows={3}
              autoFocus
              value={approveReason}
              onChange={(e) => setApproveReason(e.target.value)}
              placeholder="e.g. customer approved by text, print-ready as submitted"
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setApproveConfirm(false)}>
              Cancel
            </Button>
            <Button variant="primary" loading={pending} disabled={!approveReason.trim()} onClick={approveOnBehalf}>
              Approve
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Mark shipped dialog (ship orders) */}
      <Dialog open={shipOpen} onOpenChange={setShipOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mark as shipped</DialogTitle>
            <DialogDescription>Add a tracking number so the customer can follow their package, or skip it.</DialogDescription>
          </DialogHeader>
          <div className="p-5 pt-0">
            <Input value={tracking} onChange={(e) => setTracking(e.target.value)} placeholder="Tracking number e.g. 1Z…" />
          </div>
          <DialogFooter>
            <Button
              variant="ghost"
              loading={pending}
              onClick={() => run(() => setOrderStatusAction(order.id, "shipped"), "Order marked shipped", () => setShipOpen(false))}
            >
              Skip tracking
            </Button>
            <Button variant="primary" loading={pending} onClick={markShipped}>
              Mark shipped
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );

  function renderHero() {
    switch (kind) {
      case "mark-received":
        return (
          <HeroButton
            label="Mark received"
            loading={pending}
            onClick={() => run(() => setOrderStatusAction(order.id, "submitted"), "Order received")}
          />
        );
      case "upload-proof":
        // Every line has a proof: sending is the next step. The message box
        // lives in the panel under the items, so this jumps there.
        if (canSend) return <SendHero />;
        return (
          <div className="flex flex-wrap items-center gap-4">
            <Button
              variant="primary"
              size="lg"
              disabled={!can.proofs}
              onClick={pickProof}
              className="w-full sm:w-auto sm:min-w-48"
            >
              Upload proof
            </Button>
            <p className="text-sm text-dream-muted">
              {/* Part-proofed: name what's still missing, since that is the
                  only thing standing between here and sending. */}
              {pendingProofs > 0
                ? coverageCaption
                : "The customer sees it as a draft until you send it for approval."}
            </p>
          </div>
        );
      case "awaiting-approval":
        return (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold text-dream-warn">Waiting on customer approval</span>
            <p className="text-sm text-dream-muted">They&rsquo;ll be asked to pay the current total the moment they approve</p>
            <div className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto">
              {/* The banner above already points there when the order changed. */}
              {!changedSinceSend && panelVisible && (
                <Button variant="secondary" className="w-full sm:w-auto" onClick={goToSendPanel}>
                  Send for approval again
                </Button>
              )}
              <Button variant="secondary" className="w-full sm:w-auto" disabled={!can.proofs} onClick={pickProof}>
                Upload new proof
              </Button>
              <Button variant="secondary" className="w-full sm:w-auto" onClick={() => setApproveConfirm(true)}>
                Approve on customer’s behalf
              </Button>
            </div>
          </div>
        );
      case "upload-new-proof":
        return (
          <div className="space-y-3">
            {latestChange && (
              <div className="rounded-lg border border-dream-warn/40 bg-dream-warn-soft px-4 py-3 text-sm text-dream-warn">
                Customer asked: “{latestChange.change_request_comment}”
              </div>
            )}
            {canSend ? (
              <SendHero />
            ) : (
              <HeroButton
                label="Upload new proof"
                // A change request needs a NEW proof on every line, the old
                // (now decided) ones don't count towards coverage.
                caption={
                  pendingProofs > 0
                    ? coverageCaption
                    : "Uploads just save to the order, send it for approval when it's ready"
                }
                disabled={!can.proofs}
                onClick={pickProof}
              />
            )}
          </div>
        );
      case "verify-etransfer":
        return (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold text-dream-warn">E-transfer to verify</span>
            <p className="text-sm text-dream-muted">
              The customer says they sent {formatCAD(total)} by Interac e-Transfer. Check your bank, then confirm.
            </p>
            <div className="w-full sm:ml-auto sm:w-auto">
              <EtransferVerify
                orderId={order.id}
                amount={total}
                reportedAt={order.etransfer_reported_at ?? order.created_at}
                orderStatus={status}
                compact
              />
            </div>
          </div>
        );
      case "approved-invoice":
        return (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold text-dream-warn">Approved, awaiting payment</span>
            <div className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto">
              {can.pricing && (
                <Button
                  variant="secondary"
                  className="w-full sm:w-auto"
                  loading={pending}
                  disabled={total <= 0}
                  onClick={sendInvoice}
                >
                  {order.invoice_sent_at ? "Re-send payment link" : "Email payment link"}
                </Button>
              )}
              <Button
                variant="secondary"
                className="w-full sm:w-auto"
                loading={pending}
                onClick={() => run(() => setOrderStatusAction(order.id, "in_production"), "Moved to production")}
              >
                Start production
              </Button>
            </div>
          </div>
        );
      case "start-production":
        return (
          <HeroButton
            label="Start production"
            loading={pending}
            onClick={() => run(() => setOrderStatusAction(order.id, "in_production"), "Moved to production")}
          />
        );
      case "mark-shipped":
        return <HeroButton label="Mark shipped" loading={pending} onClick={() => setShipOpen(true)} />;
      case "ready-for-pickup":
        return (
          <HeroButton
            label="Ready for pickup"
            loading={pending}
            onClick={() => run(() => setOrderStatusAction(order.id, "ready_for_pickup"), "Marked ready for pickup")}
          />
        );
      case "complete":
        return (
          <HeroButton
            label="Complete order"
            loading={pending}
            onClick={() => run(() => setOrderStatusAction(order.id, "completed"), "Order completed")}
          />
        );
      case "completed":
        return <span className="text-sm font-semibold text-dream-success">Order complete</span>;
      case "on-hold":
        return (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold text-dream-warn">On hold</span>
            <Button variant="primary" className="w-full sm:ml-auto sm:w-auto" onClick={() => setJumpOpen(true)}>
              Resume order
            </Button>
          </div>
        );
      case "cancelled":
        return <span className="text-sm font-semibold text-dream-danger">Cancelled</span>;
      default:
        return null;
    }
  }
}

function SendHero() {
  return (
    <div className="flex flex-wrap items-center gap-4">
      <Button variant="primary" size="lg" onClick={goToSendPanel} className="w-full sm:w-auto sm:min-w-48">
        Send for approval
      </Button>
      <p className="text-sm text-dream-muted">Every item has a proof.</p>
    </div>
  );
}

function HeroButton({
  label,
  caption,
  loading,
  disabled,
  onClick,
  inline,
}: {
  label: string;
  caption?: string;
  loading?: boolean;
  disabled?: boolean;
  onClick: () => void;
  inline?: boolean;
}) {
  return (
    <div className={cn(inline ? "" : "flex flex-wrap items-center gap-4")}>
      <Button
        variant="primary"
        size="lg"
        loading={loading}
        disabled={disabled}
        onClick={onClick}
        className="w-full sm:w-auto sm:min-w-48"
      >
        {label}
      </Button>
      {caption && <p className="text-sm text-dream-muted">{caption}</p>}
    </div>
  );
}

