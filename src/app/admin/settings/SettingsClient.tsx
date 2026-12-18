"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AdminHeader } from "@/components/admin/AdminHeader";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { Switch } from "@/components/ui/Switch";
import { Field } from "@/components/ui/Field";
import { Badge } from "@/components/ui/Badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/Tabs";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/use-toast";
import { cn } from "@/lib/cn";
import type { DecorationMethodRow } from "@/lib/db/rows";
import type { CheckoutSettings } from "@/lib/checkoutSettings";
import type { PaymentSettings } from "@/lib/paymentSettings";
import type { BusinessSettings } from "@/lib/businessSettings";
import { MAX_MIN_ONLINE_ORDER_QTY } from "@/lib/orders/minimum";
import {
  updateDecorationMethodAction,
  updateCheckoutSettingsAction,
  updatePaymentSettingsAction,
  updateBusinessSettingsAction,
} from "./actions";
import { EmailTemplatesTab, type EmailPreviewContext } from "./EmailTemplatesTab";
import { StaffTab, type StaffRow } from "./StaffTab";


interface EmailTemplate {
  subject: string;
  body: string;
}

interface SettingsClientProps {
  decorationMethods: DecorationMethodRow[];
  /** Null when this person can't manage staff: the tab is left out. */
  staff: StaffRow[] | null;
  meId: string | null;
  emailTemplates: Record<string, EmailTemplate>;
  emailPreview: EmailPreviewContext;
  checkout: CheckoutSettings;
  payments: PaymentSettings;
  business: BusinessSettings;
}

export function SettingsClient({
  decorationMethods,
  staff,
  meId,
  emailTemplates,
  emailPreview,
  checkout,
  payments,
  business,
}: SettingsClientProps) {
  return (
    <div>
      <AdminHeader title="Settings" />
      <div className="px-4 py-6 sm:px-8">
        <Tabs defaultValue="decoration">
          <TabsList>
            <TabsTrigger value="decoration">Decoration methods</TabsTrigger>
            <TabsTrigger value="checkout">Checkout</TabsTrigger>
            <TabsTrigger value="payments">Payments</TabsTrigger>
            {staff && <TabsTrigger value="staff">Staff</TabsTrigger>}
            <TabsTrigger value="email">Email templates</TabsTrigger>
          </TabsList>

          <TabsContent value="decoration" className="mt-4">
            <DecorationMethodsTab methods={decorationMethods} />
          </TabsContent>

          <TabsContent value="checkout" className="mt-4 space-y-6">
            <MinimumOrderCard settings={business} />
            <CheckoutTab settings={checkout} />
            <PickupAddressCard settings={business} />
            <TrustBadgesCard settings={business} />
          </TabsContent>

          <TabsContent value="payments" className="mt-4">
            <PaymentsTab settings={payments} />
          </TabsContent>

          {staff && (
            <TabsContent value="staff" className="mt-4">
              <StaffTab staff={staff} meId={meId} />
            </TabsContent>
          )}

          <TabsContent value="email" className="mt-4">
            <EmailTemplatesTab templates={emailTemplates} preview={emailPreview} />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Decoration methods                                                 */
/* ------------------------------------------------------------------ */

function DecorationMethodsTab({ methods }: { methods: DecorationMethodRow[] }) {
  if (methods.length === 0) {
    return <EmptyState title="No decoration methods" description="Decoration methods are the techniques you offer, like screen print and embroidery. Their pricing lives on the Pricing page." />;
  }
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {methods.map((method) => (
        <DecorationMethodCard key={method.id} method={method} />
      ))}
    </div>
  );
}

function DecorationMethodCard({ method }: { method: DecorationMethodRow }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();

  const [name, setName] = useState(method.name);
  const [description, setDescription] = useState(method.description ?? "");
  const [active, setActive] = useState(method.is_active);

  function save() {
    start(async () => {
      const res = await updateDecorationMethodAction(method.id, {
        name: name.trim(),
        description: description.trim() || null,
        is_active: active,
      });
      if (res.error) toast({ title: "Failed", description: res.error, variant: "error" });
      else {
        toast({ title: "Decoration method saved", variant: "success" });
        router.refresh();
      }
    });
  }

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>{method.name}</CardTitle>
        <Badge variant={active ? "success" : "neutral"}>{active ? "Active" : "Inactive"}</Badge>
      </CardHeader>
      <CardContent className="space-y-3">
        <Field label="Name" htmlFor={`name-${method.id}`}>
          <Input id={`name-${method.id}`} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Description" htmlFor={`desc-${method.id}`}>
          <Textarea
            id={`desc-${method.id}`}
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        {/* No money fields here. These once fed a cost-plus estimate that no
            longer exists; all pricing now lives on the Pricing page. */}
        <div className="flex items-center justify-between border-t border-dream-line pt-3">
          <label className="flex items-center gap-2 text-sm text-dream-ink">
            <Switch checked={active} onCheckedChange={setActive} />
            Active
          </label>
          <Button variant="primary" loading={pending} onClick={save}>
            Save
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Checkout                                                           */
/* ------------------------------------------------------------------ */

function CheckoutTab({ settings }: { settings: CheckoutSettings }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [draft, setDraft] = useState<CheckoutSettings>(settings);

  const set = (patch: Partial<CheckoutSettings>) => setDraft((d) => ({ ...d, ...patch }));

  function save() {
    start(async () => {
      const res = await updateCheckoutSettingsAction(draft);
      if (res.error) toast({ title: "Failed", description: res.error, variant: "error" });
      else {
        toast({ title: "Checkout settings saved", variant: "success" });
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-6">
      <p className="text-sm text-dream-muted">
        Controls the copy and options on the customer checkout (delivery + timeline steps). Tax rates are statutory and
        set in code.
      </p>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Delivery</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Field label="Shipping note" htmlFor="co-shipping">
              <Input id="co-shipping" value={draft.shippingNote} onChange={(e) => set({ shippingNote: e.target.value })} />
            </Field>
            <label className="flex items-center gap-2 text-sm text-dream-ink">
              <Switch checked={draft.pickupEnabled} onCheckedChange={(v) => set({ pickupEnabled: v })} />
              Offer in-shop pickup
            </label>
            <Field label="Pickup note" htmlFor="co-pickup">
              <Input
                id="co-pickup"
                value={draft.pickupNote}
                onChange={(e) => set({ pickupNote: e.target.value })}
                disabled={!draft.pickupEnabled}
              />
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Timeline</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <label className="flex items-center gap-2 text-sm text-dream-ink">
              <Switch checked={draft.rushEnabled} onCheckedChange={(v) => set({ rushEnabled: v })} />
              Offer the rush / ASAP option
            </label>
            <Field label="Standard note" htmlFor="co-standard">
              <Input id="co-standard" value={draft.standardNote} onChange={(e) => set({ standardNote: e.target.value })} />
            </Field>
            <Field label="Rush note" htmlFor="co-rush">
              <Input
                id="co-rush"
                value={draft.rushNote}
                onChange={(e) => set({ rushNote: e.target.value })}
                disabled={!draft.rushEnabled}
              />
            </Field>
            <Field label="Timeline intro" htmlFor="co-timeline">
              <Textarea
                id="co-timeline"
                rows={3}
                value={draft.timelineNote}
                onChange={(e) => set({ timelineNote: e.target.value })}
                disabled={!draft.rushEnabled}
              />
            </Field>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Reassurance footnote</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Field label="Shown under the checkout buttons" htmlFor="co-footnote">
            <Textarea id="co-footnote" rows={2} value={draft.footnote} onChange={(e) => set({ footnote: e.target.value })} />
          </Field>
          <div className="flex justify-end">
            <Button variant="primary" loading={pending} onClick={save} className="w-full sm:w-auto">
              Save checkout settings
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Minimum order                                                      */
/* ------------------------------------------------------------------ */

const MINIMUM_PRESETS = [0, 10, 15, 20, 25];

function MinimumOrderCard({ settings }: { settings: BusinessSettings }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [text, setText] = useState(String(settings.minimumOrderQty));
  const value = text.trim() === "" ? NaN : Number(text);
  const valid = Number.isInteger(value) && value >= 0 && value <= MAX_MIN_ONLINE_ORDER_QTY;
  const dirty = valid && value !== settings.minimumOrderQty;

  function save() {
    if (!valid) return;
    start(async () => {
      const res = await updateBusinessSettingsAction({ minimumOrderQty: value });
      if (res.error) toast({ title: "Failed", description: res.error, variant: "error" });
      else {
        toast({
          title: value > 1 ? `Minimum order set to ${value} pieces` : "No minimum order",
          description: "The shop, designer, cart and quick quote all follow it now.",
          variant: "success",
        });
        router.refresh();
      }
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Minimum order</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-dream-muted">
          The fewest pieces a customer can order online, counted per design across all colours. Applies to the
          designer, the cart, the product-page estimate, the shop prices and the quick quote. Orders you create in
          the admin are never limited.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          {MINIMUM_PRESETS.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setText(String(n))}
              className={cn(
                "h-10 rounded-lg border px-3 text-sm font-medium transition-colors",
                valid && value === n
                  ? "border-dream-purple bg-dream-purple text-white"
                  : "border-dream-line bg-white text-dream-ink hover:border-dream-purple",
              )}
            >
              {n === 0 ? "No minimum" : n}
            </button>
          ))}
          <Field label="Custom" htmlFor="biz-min-order" className="w-28">
            <Input
              id="biz-min-order"
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_MIN_ONLINE_ORDER_QTY}
              step={1}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && save()}
            />
          </Field>
        </div>
        {!valid && (
          <p className="text-sm text-dream-danger">Enter a whole number from 0 to {MAX_MIN_ONLINE_ORDER_QTY}.</p>
        )}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-dream-muted">
            Currently:{" "}
            <span className="font-medium text-dream-ink">
              {settings.minimumOrderQty > 1 ? `${settings.minimumOrderQty} pieces` : "no minimum"}
            </span>
          </p>
          <Button variant="primary" loading={pending} disabled={!dirty} onClick={save} className="w-full sm:w-auto">
            Save minimum
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Pickup address                                                     */
/* ------------------------------------------------------------------ */

function PickupAddressCard({ settings }: { settings: BusinessSettings }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [address, setAddress] = useState(settings.pickupAddress);

  function save() {
    start(async () => {
      const res = await updateBusinessSettingsAction({ pickupAddress: address.trim() });
      if (res.error) toast({ title: "Failed", description: res.error, variant: "error" });
      else {
        toast({ title: "Pickup address saved", variant: "success" });
        router.refresh();
      }
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Pickup address</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-dream-muted">
          Shown at checkout when a customer chooses to pick up, with an embedded map. Leave blank to keep the exact
          address private until you confirm the order.
        </p>
        <Field label="Shop / pickup address" htmlFor="biz-pickup-address">
          <Textarea
            id="biz-pickup-address"
            rows={3}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="123 Main St, Vancouver, BC V6A 1A1"
          />
        </Field>
        <div className="flex justify-end">
          <Button variant="primary" loading={pending} onClick={save} className="w-full sm:w-auto">
            Save pickup address
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Trust badges                                                       */
/* ------------------------------------------------------------------ */

const TRUST_FIELDS = [
  { key: "googleReviews", label: "Google reviews", step: "1" },
  { key: "googleRating", label: "Google rating", step: "0.1" },
  { key: "ordersPrinted", label: "Orders printed", step: "1" },
] as const;

function TrustBadgesCard({ settings }: { settings: BusinessSettings }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [draft, setDraft] = useState(() => ({
    googleReviews: String(settings.googleReviews),
    googleRating: String(settings.googleRating),
    ordersPrinted: String(settings.ordersPrinted),
  }));
  const nums = {
    googleReviews: Number(draft.googleReviews),
    googleRating: Number(draft.googleRating),
    ordersPrinted: Number(draft.ordersPrinted),
  };
  const valid =
    Object.values(draft).every((v) => v.trim() !== "") &&
    Number.isInteger(nums.googleReviews) &&
    nums.googleReviews >= 0 &&
    Number.isInteger(nums.ordersPrinted) &&
    nums.ordersPrinted >= 0 &&
    nums.googleRating >= 0 &&
    nums.googleRating <= 5;
  const dirty =
    nums.googleReviews !== settings.googleReviews ||
    nums.googleRating !== settings.googleRating ||
    nums.ordersPrinted !== settings.ordersPrinted;

  function save() {
    if (!valid) return;
    start(async () => {
      const res = await updateBusinessSettingsAction(nums);
      if (res.error) toast({ title: "Failed", description: res.error, variant: "error" });
      else {
        toast({ title: "Trust badges saved", variant: "success" });
        router.refresh();
      }
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Trust badges</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-dream-muted">Shown under the payment options. 0 hides a badge.</p>
        <div className="grid gap-3 sm:grid-cols-3">
          {TRUST_FIELDS.map((f) => (
            <Field key={f.key} label={f.label} htmlFor={`biz-${f.key}`}>
              <Input
                id={`biz-${f.key}`}
                type="number"
                inputMode="decimal"
                min={0}
                max={f.key === "googleRating" ? 5 : undefined}
                step={f.step}
                value={draft[f.key]}
                onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
              />
            </Field>
          ))}
        </div>
        <div className="flex justify-end">
          <Button
            variant="primary"
            loading={pending}
            disabled={!valid || !dirty}
            onClick={save}
            className="w-full sm:w-auto"
          >
            Save trust badges
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Payments                                                           */
/* ------------------------------------------------------------------ */

function PaymentsTab({ settings }: { settings: PaymentSettings }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [draft, setDraft] = useState<PaymentSettings>(settings);

  const set = (patch: Partial<PaymentSettings>) => setDraft((d) => ({ ...d, ...patch }));
  const live = draft.etransferEnabled && draft.etransferEmail.trim() !== "";

  function save() {
    start(async () => {
      const res = await updatePaymentSettingsAction(draft);
      if (res.error) toast({ title: "Failed", description: res.error, variant: "error" });
      else {
        toast({ title: "Payment settings saved", variant: "success" });
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-6">
      <p className="text-sm text-dream-muted">
        Card payments run through Stripe and are always on. Interac e-Transfer shows as a second option in the
        customer&rsquo;s payment step once it&rsquo;s enabled and has a recipient email.
      </p>
      <Card className="max-w-xl">
        <CardHeader className="flex-row items-center justify-between gap-3">
          <CardTitle>Interac e-Transfer</CardTitle>
          <Badge variant={live ? "success" : "neutral"}>{live ? "Offered to customers" : "Hidden"}</Badge>
        </CardHeader>
        <CardContent className="space-y-3">
          <label className="flex items-center gap-2 text-sm text-dream-ink">
            <Switch checked={draft.etransferEnabled} onCheckedChange={(v) => set({ etransferEnabled: v })} />
            Accept Interac e-Transfer
          </label>
          <Field label="Send transfers to (email)" htmlFor="pay-et-email">
            <Input
              id="pay-et-email"
              type="email"
              value={draft.etransferEmail}
              onChange={(e) => set({ etransferEmail: e.target.value })}
              placeholder="payments@yourshop.com"
              disabled={!draft.etransferEnabled}
            />
          </Field>
          <Field label="Note shown with the instructions" htmlFor="pay-et-note">
            <Textarea
              id="pay-et-note"
              rows={2}
              value={draft.etransferNote}
              onChange={(e) => set({ etransferNote: e.target.value })}
              placeholder="e.g. Autodeposit is on, so no security question is needed."
              disabled={!draft.etransferEnabled}
            />
          </Field>
          <p className="text-xs text-dream-faint">
            When a customer says they&rsquo;ve sent a transfer, the order shows in the dashboard under
            &ldquo;E-transfers to verify&rdquo;. Check your bank, then confirm it on the order to mark it paid.
          </p>
          <div className="flex justify-end">
            <Button variant="primary" loading={pending} onClick={save} className="w-full sm:w-auto">
              Save payment settings
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

