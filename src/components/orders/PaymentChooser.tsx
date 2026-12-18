"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { PaymentMethodDialog, type PaymentDialogStep } from "./PaymentMethodDialog";
import type { OrderViewActions, OrderViewEtransfer } from "./types";
import type { ReadyBy } from "@/lib/orders/turnaround";
import type { TrustStats } from "@/lib/businessSettings";

type OpenChooser = (step?: PaymentDialogStep) => void;

const ChooserContext = createContext<OpenChooser | null>(null);

/**
 * Owns the order page's single "How would you like to pay?" dialog. It sits
 * above the panels that open it because the server response to their own
 * actions removes them: approving hides ProofPanel, reporting an e-transfer
 * hides BalanceDueBanner. A dialog inside either would unmount mid-flow.
 * It only shows while the order is payable, so a refresh that finds the order
 * paid takes it down.
 */
export function PaymentChooserProvider({
  payable,
  amountDue,
  orderNumber,
  etransfer,
  payNow,
  reportEtransfer,
  readyBy,
  trust,
  children,
}: {
  payable: boolean;
  amountDue: number;
  orderNumber: string | null;
  etransfer: OrderViewEtransfer | null;
  payNow: OrderViewActions["payNow"];
  reportEtransfer: OrderViewActions["reportEtransfer"];
  readyBy?: ReadyBy | null;
  trust?: TrustStats | null;
  children: ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<PaymentDialogStep>("choose");

  const openChooser = useCallback<OpenChooser>((s = "choose") => {
    setStep(s);
    setOpen(true);
  }, []);

  return (
    <ChooserContext.Provider value={etransfer ? openChooser : null}>
      {children}
      {etransfer && (
        <PaymentMethodDialog
          open={open && payable}
          onOpenChange={setOpen}
          amountDue={amountDue}
          orderNumber={orderNumber}
          etransfer={etransfer}
          payNow={payNow}
          reportEtransfer={reportEtransfer}
          onReported={() => router.refresh()}
          initialStep={step}
          readyBy={readyBy}
          trust={trust}
        />
      )}
    </ChooserContext.Provider>
  );
}

/** Opens the card / e-transfer chooser; null when e-transfer is off (card goes straight to Stripe). */
export function usePaymentChooser(): OpenChooser | null {
  return useContext(ChooserContext);
}
