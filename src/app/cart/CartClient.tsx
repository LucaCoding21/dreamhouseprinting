"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useCart } from "@/lib/cart/CartContext";
import { cartQuotesAction } from "@/app/checkout/[designId]/actions";
import { formatCAD } from "@/lib/money";
import { PROVINCES, calcTax, isProvinceCode, provinceName } from "@/lib/pricing/tax";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { HelpPrompt } from "@/components/support/HelpPrompt";
import { mapEmbedUrl } from "@/lib/businessSettings";
import { rushTierFee, type RushTier } from "@/lib/pricing/turnaroundSettings";
import {
  RushRequest,
  EMPTY_RUSH,
  resolveRushTier,
  type RushRequestValue,
} from "@/components/RushRequest";
import { OrderPlacingOverlay } from "@/components/OrderPlacingOverlay";
import { placeCartOrdersAction } from "./actions";
import { isUnderMinimum, piecesShortOfMinimum } from "@/lib/orders/minimum";
import { useMinimumOrder } from "@/lib/orders/MinimumOrderContext";

export interface CartPrefill {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  company: string;
  street: string;
  city: string;
  province: string;
  postal: string;
}

export function CartClient({
  prefill,
  pickupAddress,
  rushTiers,
  standardMinDays,
  standardDays,
}: {
  prefill: CartPrefill;
  pickupAddress: string | null;
  /** "I just want it sooner" options from Settings, Pricing. Empty hides them. */
  rushTiers: RushTier[];
  /** Standard production time in business days, shown next to the rush tiers. */
  standardMinDays: number;
  standardDays: number;
}) {
  const router = useRouter();
  const { items, count, ready, removeItem, clearCart, refreshItems } = useCart();
  // The cart remembers numbers from when each design was added; the design may
  // have been edited since (from the emailed link, or another tab) and prices
  // move. Re-read them so the cart shows what will actually be ordered.
  const ids = items.map((i) => i.designId).join(",");
  useEffect(() => {
    if (!ready || !ids) return;
    let live = true;
    cartQuotesAction(ids.split(",")).then((fresh) => live && fresh.length && refreshItems(fresh)).catch(() => {});
    return () => {
      live = false;
    };
    // Only when the set of designs changes, not on every refresh it causes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, ids]);
  const [contact, setContact] = useState<CartPrefill>(prefill);
  const [fulfillment, setFulfillment] = useState<"ship" | "pickup">("ship");
  const [busy, setBusy] = useState(false);
  // How many designs the in-flight submit covers, captured at click time
  // (items empty out as orders place, but the overlay copy shouldn't change).
  const [placingCount, setPlacingCount] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const minQty = useMinimumOrder();
  const [notice, setNotice] = useState<string | null>(null);
  // Rush is asked once for the whole checkout, not per design: everything in
  // this cart is going out on the same deadline.
  const [rush, setRush] = useState<RushRequestValue>(EMPTY_RUSH);

  // Each item.total is that design's pre-tax price (goods + setup). Rush is
  // added below, on top of the combined subtotal, so a two-design cart pays the
  // percentage once against the whole job.
  const subtotal = items.reduce((s, i) => s + (Number(i.total) || 0), 0);
  // Self-serve minimum, per design (each carted design becomes its own order,
  // so each has to clear the bar on its own). The server re-checks this in
  // placeOrderAction; blocking here just saves the customer a failed submit.
  const underMinimum = items.filter((i) => isUnderMinimum(Number(i.quantity) || 0, minQty));
  // Setup is already inside the per-piece price, so the fee base is just the
  // subtotal. The server re-derives this per order at placement; this is the
  // customer-facing preview of the same math.
  const rushTier = resolveRushTier(rush, rushTiers);
  const rushAmount = rushTier ? rushTierFee(subtotal, 0, rushTier.pct) : 0;
  // Shipping is free on every order (see checkout settings), so the only line
  // between subtotal and the out-the-door number is rush and sales tax. Compute
  // tax live from the province the customer types into their address, so the
  // "Estimated total" is what they'll actually be charged.
  // Pickup is sold at the shop, so it is always BC tax.
  const province =
    fulfillment === "pickup" ? "BC" : isProvinceCode(contact.province) ? contact.province : null;
  const tax = calcTax(subtotal + rushAmount, province);
  const grandTotal = subtotal + rushAmount + tax.total;
  const set = (k: keyof CartPrefill, v: string) => setContact((c) => ({ ...c, [k]: v }));

  async function request() {
    setError(null);
    setNotice(null);
    if (underMinimum.length > 0) {
      setError(
        `Online orders start at ${minQty} pieces per design. ${
          underMinimum.length === 1 ? "One design is" : `${underMinimum.length} designs are`
        } under that, tap Edit to add sizes.`
      );
      return;
    }
    const required: (keyof CartPrefill)[] = ["firstName", "lastName", "email", "phone", "street", "city", "province", "postal"];
    const missing = required.find((k) => !contact[k]?.trim());
    if (missing) {
      setError("Please fill in your name, email, phone and shipping address.");
      return;
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact.email.trim())) {
      setError("Enter a valid email.");
      return;
    }
    if (contact.phone.replace(/\D/g, "").length < 10) {
      setError("Enter your phone number with the area code.");
      return;
    }
    setBusy(true);
    setPlacingCount(items.length);
    try {
      const res = await placeCartOrdersAction({
        designIds: items.map((i) => i.designId),
        contact,
        fulfillment,
        rushTier: rushTier ? { days: rushTier.days, pct: rushTier.pct } : null,
        neededBy: rush.mode === "date" ? rush.date : null,
      });
      // Drop every successfully placed design from the cart.
      res.placed.forEach((p) => removeItem(p.designId));
      if (res.placed.length === 0) {
        setBusy(false);
        setError(res.failed[0]?.error ?? "We couldn’t place your request. Please try again.");
        return;
      }
      if (res.failed.length > 0) {
        setBusy(false);
        // Some went through, some didn't. Celebrate the successes and flag the
        // stragglers separately (they stay in the cart to retry).
        const placedNums = res.placed.map((p) => p.orderNumber).filter(Boolean).join(", ");
        setNotice(
          res.placed.length === 1
            ? `Order request placed (${placedNums}). We’ll email your proof.`
            : `${res.placed.length} order requests placed (${placedNums}). We’ll email your proofs.`
        );
        setError(
          `${res.failed.length} ${res.failed.length === 1 ? "design" : "designs"} couldn’t be sent and ${res.failed.length === 1 ? "is" : "are"} still in your cart. Please try again.`
        );
        return;
      }
      clearCart();
      // Land on the real order, never on a confirmation interstitial. The public
      // order page renders for guests and signed-in customers alike, so the
      // customer arrives at the thing they just created.
      //
      // A multi-design cart still places one order per design, so the extras ride
      // along as `?also=` tokens and the order page banners them. The page
      // resolves each token against the database, so only tokens go in the URL.
      const first = res.placed[0];
      if (first?.publicToken) {
        const rest = res.placed
          .slice(1)
          .map((p) => p.publicToken)
          .filter(Boolean);
        const suffix = rest.length ? `?also=${rest.join(",")}` : "";
        router.push(`/o/${first.publicToken}${suffix}`);
        return;
      }
      // No token to link to (shouldn't happen: the DB trigger mints one). Fall
      // back to the branded confirmation page, which lists every placed order as
      // an `orderNumber:publicToken:orderId` triple in `orders`. `order` keeps
      // the first number for back-compat.
      const params = new URLSearchParams();
      if (first?.orderNumber) params.set("order", first.orderNumber);
      const triples = res.placed
        .filter((p) => p.orderNumber)
        .map((p) => `${p.orderNumber}:${p.publicToken ?? ""}:${p.orderId ?? ""}`);
      if (triples.length) params.set("orders", triples.join(","));
      const qs = params.toString();
      router.push(`/checkout/done${qs ? `?${qs}` : ""}`);
      // Both success paths deliberately leave `busy` true: the overlay stays up
      // while Next renders the destination, instead of flashing the (now empty)
      // cart during the navigation.
    } catch {
      setBusy(false);
      setError("Something went wrong placing your request. Please try again.");
    }
  }

  // Empty cart, warm, on-brand, with the doodle dog.
  // While a submit is in flight the cart empties out item by item; without the
  // `!busy` guard this branch would flash "Your cart is empty" between placing
  // the orders and landing on the order page.
  if (ready && count === 0 && !busy) {
    return (
      <main className="mx-auto w-full max-w-2xl px-4 py-20 text-center sm:px-6">
        <Image
          src="/testimonailsplusfooter/dogasset.png"
          alt=""
          width={120}
          height={205}
          className="mx-auto mb-3 h-32 w-auto"
        />
        <h1 className="font-display text-3xl font-extrabold text-dream-ink">Your cart is empty</h1>
        <p className="mx-auto mt-3 max-w-md text-dream-muted">
          Design a shirt, hoodie or hat and it&rsquo;ll show up here, ready to request. No payment now, no pressure.
        </p>
        <Link
          href="/shop"
          className="rough-pill rough-pill-filled mt-7 inline-flex items-center justify-center px-8 py-3.5 font-display text-base font-bold text-white transition-transform hover:-translate-y-0.5"
        >
          Browse the shop
        </Link>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-16 sm:pb-44 pt-8 sm:px-6 lg:pb-56">
      {busy && <OrderPlacingOverlay plural={placingCount > 1} />}

      {/* Back to shop, top-left, where people look to keep browsing */}
      <Link
        href="/shop"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-dream-purple transition-colors hover:text-dream-ink"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 18l-6-6 6-6" /></svg>
        Keep designing
      </Link>

      {/* Header */}
      <header className="mt-4">
        <h1 className="font-display text-2xl font-extrabold text-dream-ink sm:text-4xl">Your cart</h1>
        <p className="mt-1.5 text-sm text-dream-muted">
          {count} {count === 1 ? "design" : "designs"} in your cart
        </p>
      </header>

      <div className="mt-8 flex flex-col gap-8 lg:flex-row lg:items-start">
        {/* Left, carted designs. Sticky on desktop so the designs stay in view
            while the taller "Send the proof" form scrolls alongside them. */}
        <section className="flex-1 lg:sticky lg:top-6 lg:self-start">
          <SectionHeading n={1}>Your designs</SectionHeading>

          <div className="mt-4 space-y-3.5">
            {items.map((item) => (
              // The whole row opens the design in the designer (stretched link
              // on the product name, see below), so a tap anywhere on a phone
              // works. Remove sits above that link so it stays its own target.
              <div
                key={item.designId}
                className="group relative flex items-stretch gap-4 rounded-xl border border-dream-line bg-white p-3.5 transition-transform sm:p-4 sm:hover:-translate-y-0.5"
              >
                {/* Mockup in a white frame */}
                <span className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dream-line bg-white sm:h-24 sm:w-24">
                  {item.mockupUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.mockupUrl} alt="" className="h-full w-full object-contain p-1.5" />
                  ) : (
                    <span className="text-[14px] text-dream-faint">No preview</span>
                  )}
                </span>

                {/* Name + colour on the left, price pinned to the top-right,
                    Edit / Remove to the bottom-right, at every width. */}
                <div className="flex min-w-0 flex-1 flex-col gap-2 self-stretch">
                  <div className="flex min-w-0 items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-col gap-1">
                      <p className="truncate font-display text-base font-bold text-dream-ink sm:text-lg">
                        {item.productId ? (
                          <Link
                            href={`/design/${item.productId}?design=${item.designId}&step=review`}
                            className="after:absolute after:inset-0 after:rounded-xl after:content-['']"
                          >
                            {item.productName}
                          </Link>
                        ) : (
                          item.productName
                        )}
                      </p>
                      <p className="truncate text-[14px] text-dream-muted">{item.colourSummary}</p>
                      {isUnderMinimum(Number(item.quantity) || 0, minQty) && (
                        <p className="inline-flex w-fit items-center gap-1.5 rounded-full bg-dream-warn-soft px-2.5 py-1 text-[14px] font-semibold text-dream-warn">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 shrink-0" aria-hidden>
                            <path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
                          </svg>
                          {minQty}-piece minimum, add {piecesShortOfMinimum(Number(item.quantity) || 0, minQty)} more
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 font-display text-base sm:text-lg font-extrabold text-dream-purple">
                      {formatCAD(item.total)}
                    </span>
                  </div>

                  <div className="mt-auto flex justify-end">
                    <div className="relative z-10 flex items-center gap-3 text-[14px] font-semibold">
                      {item.productId && (
                        <Link
                          href={`/design/${item.productId}?design=${item.designId}&step=review`}
                          className="inline-flex items-center gap-1 text-dream-purple transition-colors hover:text-dream-ink"
                        >
                          <PencilIcon className="h-3.5 w-3.5" />
                          Edit
                        </Link>
                      )}
                      {item.productId && <span aria-hidden className="h-3 w-px bg-dream-line-strong" />}
                      <button
                        type="button"
                        onClick={() => removeItem(item.designId)}
                        className="inline-flex items-center gap-1 text-dream-faint transition-colors hover:text-dream-danger"
                      >
                        <TrashIcon className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Right, contact + request, sticky on desktop */}
        <aside className="w-full lg:sticky lg:top-6 lg:w-[440px] lg:shrink-0">
          <div className="overflow-hidden rounded-xl border border-dream-line-strong bg-white shadow-[0_2px_0_0_rgba(27,20,88,0.06)]">
            {/* Lavender header strip */}
            <div className="border-b border-dream-line-strong bg-dream-lavender-soft px-5 py-4 sm:px-6">
              <SectionHeading n={2}>Send the proof</SectionHeading>
              <p className="mt-1.5 text-sm text-dream-ink-soft">
                We&rsquo;ll email your proof here first.
              </p>
            </div>

            <div className="px-5 py-5 sm:px-6">
              {/* Your contact */}
              <p className="text-[16px] font-semibold text-dream-ink">Your contact</p>
              {/* Always two explicit columns: with grid-cols-1 below 400px the
                  col-span-2 fields created an implicit auto column sized by the
                  input's intrinsic width, squeezing "First name" into a wrap. */}
              <div className="mt-3 grid grid-cols-2 gap-3">
                <Field label="First name" htmlFor="c-first" required>
                  <Input id="c-first" value={contact.firstName} onChange={(e) => set("firstName", e.target.value)} />
                </Field>
                <Field label="Last name" htmlFor="c-last" required>
                  <Input id="c-last" value={contact.lastName} onChange={(e) => set("lastName", e.target.value)} />
                </Field>
                <Field label="Email" htmlFor="c-email" required className="col-span-2">
                  <Input id="c-email" type="email" value={contact.email} onChange={(e) => set("email", e.target.value)} placeholder="you@email.com" />
                </Field>
                <Field label="Phone" htmlFor="c-phone" required className="col-span-2">
                  <Input id="c-phone" value={contact.phone} onChange={(e) => set("phone", e.target.value)} placeholder="(555) 555-5555" />
                </Field>
              </div>

              {/* Fulfillment, segmented Ship / Pickup */}
              <p className="mt-6 text-[16px] font-semibold text-dream-ink">How you&rsquo;ll get it</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <ToggleSeg active={fulfillment === "ship"} onClick={() => setFulfillment("ship")}>Ship to me</ToggleSeg>
                <ToggleSeg active={fulfillment === "pickup"} onClick={() => setFulfillment("pickup")}>Pick up</ToggleSeg>
              </div>

              {/* Pickup panel, shows the shop address + map the moment "Pick up"
                  is chosen, with the "we still need an address" tip right here so
                  it reads alongside the choice rather than buried under the form. */}
              {fulfillment === "pickup" && (
                <div className="mt-3 rounded-xl border border-dream-line-strong bg-dream-cream/60 p-4">
                  <p className="text-[16px] font-semibold text-dream-ink">Pick up from</p>
                  {pickupAddress ? (
                    <>
                      <address className="mt-1.5 whitespace-pre-line font-display text-base font-bold not-italic leading-snug text-dream-ink">
                        {pickupAddress}
                      </address>
                      <div className="mt-3 overflow-hidden rounded-lg border border-dream-line">
                        <iframe
                          title="Pickup location map"
                          src={mapEmbedUrl(pickupAddress)}
                          loading="lazy"
                          referrerPolicy="no-referrer-when-downgrade"
                          className="block h-44 w-full"
                        />
                      </div>
                    </>
                  ) : (
                    <p className="mt-1.5 text-sm text-dream-ink-soft">
                      Pickup address shared when your order is confirmed. We&rsquo;ll include it in your proof email.
                    </p>
                  )}
                  <p className="mt-3 flex items-start gap-1.5 text-[14px] text-dream-muted">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="mt-px shrink-0 text-dream-purple">
                      <circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" />
                    </svg>
                    <span>We still need an address on file for your order and receipt, even though you&rsquo;ll grab it at the shop.</span>
                  </p>
                </div>
              )}

              {/* Address */}
              <div className="mt-3 grid grid-cols-2 gap-3">
                <Field label="Street address" htmlFor="c-street" required className="col-span-2">
                  <Input id="c-street" value={contact.street} onChange={(e) => set("street", e.target.value)} />
                </Field>
                <Field label="City" htmlFor="c-city" required>
                  <Input id="c-city" value={contact.city} onChange={(e) => set("city", e.target.value)} />
                </Field>
                <Field label="Province" htmlFor="c-prov" required>
                  <Select id="c-prov" value={contact.province} onChange={(e) => set("province", e.target.value)}>
                    <option value="">Select…</option>
                    {PROVINCES.map((p) => (
                      <option key={p.code} value={p.code}>{p.code}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Postal code" htmlFor="c-postal" required className="col-span-2">
                  <Input id="c-postal" value={contact.postal} onChange={(e) => set("postal", e.target.value)} placeholder="A1A 1A1" />
                </Field>
              </div>

              {/* Rush belongs to the checkout, not to one design: the whole
                  cart ships on one deadline, so the ask sits here beside the
                  pricing it changes. */}
              <RushRequest
                className="mt-5"
                value={rush}
                onChange={setRush}
                tiers={rushTiers}
                standardMinDays={standardMinDays}
                standardDays={standardDays}
                subtotal={subtotal}
                setupTotal={0}
              />

              {/* Order summary, a transparent line-item breakdown so the
                  customer sees the real out-the-door number (goods + free
                  shipping + tax), not just the goods subtotal. Tax is computed
                  live from the province in their address above. */}
              <div className="mt-5 border-t border-dream-line pt-4">
                <p className="text-[16px] font-semibold text-dream-ink">Order summary</p>
                <dl className="mt-3 space-y-2 text-sm">
                  <div className="flex items-center justify-between">
                    <dt className="text-dream-muted">{count === 1 ? "Design" : `Designs (${count})`}</dt>
                    <dd className="text-dream-ink">{formatCAD(subtotal)}</dd>
                  </div>
                  {rushTier && rushAmount > 0 && (
                    <div className="flex items-center justify-between">
                      <dt className="text-dream-muted">
                        Rush (+{rushTier.pct}%, {rushTier.days} business days)
                      </dt>
                      <dd className="text-dream-ink">{formatCAD(rushAmount)}</dd>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <dt className="text-dream-muted">Shipping</dt>
                    <dd className="text-dream-ink">Free</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-dream-muted">
                      {province ? `Tax, ${provinceName(province)} (${tax.lines.map((l) => l.label).join(" + ")})` : "Tax"}
                    </dt>
                    <dd className={province ? "text-dream-ink" : "text-dream-faint"}>
                      {province ? formatCAD(tax.total) : "Enter province"}
                    </dd>
                  </div>
                </dl>
                <div className="mt-3 flex items-center justify-between gap-3 border-t border-dream-line pt-3">
                  <span className="text-[16px] font-semibold text-dream-ink">Estimated total</span>
                  <span className="text-[16px] sm:text-[17px] font-semibold text-dream-ink">{formatCAD(grandTotal)}</span>
                </div>
                <p className="mt-1 text-[12px] text-dream-muted">Final price confirmed on your proof.</p>
              </div>

              {notice && <p className="mt-3 rounded-xl bg-dream-success-soft px-3 py-2 text-sm text-dream-success">{notice}</p>}
              {error && <p className="mt-3 rounded-xl bg-dream-danger-soft px-3 py-2 text-sm text-dream-danger">{error}</p>}

              {underMinimum.length > 0 && !error && (
                <p className="mt-3 rounded-xl bg-dream-warn-soft px-3 py-2 text-sm text-dream-warn">
                  Our minimum order is {minQty} pieces per design.{" "}
                  {underMinimum.length === 1 ? "One design is" : `${underMinimum.length} designs are`} under that, tap Edit to add
                  sizes.
                </p>
              )}
              <button
                onClick={request}
                disabled={busy || count === 0 || underMinimum.length > 0}
                className="rough-pill rough-pill-filled mt-4 flex w-full items-center justify-center px-6 py-3.5 font-display text-base font-bold text-white transition-transform hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0"
              >
                {busy ? "Submitting…" : count === 1 ? "Submit order" : "Submit orders"}
              </button>
              <p className="mt-3 text-center text-[14px] leading-relaxed text-dream-faint">
                No payment now. Our team reviews &amp; cleans up your artwork, then emails a proof to approve.
              </p>
            </div>
          </div>

          <HelpPrompt variant="inline" title="Questions before you send?" className="mt-5" />
        </aside>
      </div>
    </main>
  );
}

/** Numbered step heading, a purple circle badge + Archivo label. */
function SectionHeading({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <h2 className="flex items-center gap-2.5 font-display text-base sm:text-lg font-extrabold text-dream-ink">
      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-dream-purple text-[11px] font-bold text-white">
        {n}
      </span>
      {children}
    </h2>
  );
}

/** One half of the Ship / Pickup segmented control. */
function ToggleSeg({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={
        active
          ? "rounded-lg border border-dream-purple bg-dream-lavender-soft px-3 py-2.5 text-sm font-bold text-dream-ink"
          : "rounded-lg border border-dream-line bg-white px-3 py-2.5 text-sm font-semibold text-dream-muted transition-colors hover:text-dream-ink"
      }
    >
      {children}
    </button>
  );
}

function PencilIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden {...props}>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

function TrashIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden {...props}>
      <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m2 0v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6" />
    </svg>
  );
}
