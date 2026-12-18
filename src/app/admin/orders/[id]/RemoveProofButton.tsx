"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/use-toast";
import { cn } from "@/lib/cn";
import { removeProofAction } from "../actions";

/**
 * Take back a proof that hasn't been answered yet (a wrong file, a stray
 * upload). "link" sits beside View proof; "corner" is the X on a history tile.
 */
export function RemoveProofButton({
  orderId,
  proofId,
  look = "link",
  className,
}: {
  orderId: string;
  proofId: string;
  look?: "link" | "corner";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const { toast } = useToast();

  function remove() {
    start(async () => {
      const res = await removeProofAction(orderId, proofId);
      if (res.error) {
        toast({ title: "Proof not removed", description: res.error, variant: "error" });
        return;
      }
      setOpen(false);
      toast({ title: "Proof removed" });
    });
  }

  return (
    <>
      {look === "corner" ? (
        <button
          type="button"
          aria-label="Remove proof"
          title="Remove proof"
          onClick={(e) => {
            e.stopPropagation();
            setOpen(true);
          }}
          className={cn(
            "absolute right-0.5 top-0.5 grid h-6 w-6 place-items-center rounded-full bg-white/90 text-dream-muted shadow-sm transition-colors hover:text-dream-danger",
            className,
          )}
        >
          <svg viewBox="0 0 16 16" className="h-3 w-3" aria-hidden>
            <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={cn("text-sm text-dream-muted hover:text-dream-danger max-sm:-my-2 max-sm:py-2", className)}
        >
          Remove
        </button>
      )}

      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Remove this proof?</DialogTitle>
            <DialogDescription>It comes off the order. The customer won&apos;t see it.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button variant="danger" onClick={remove} loading={pending}>
              Remove
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
