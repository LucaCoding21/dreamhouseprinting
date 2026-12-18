"use client";

import React from "react";
import { businessDaysBetween, fmtDaysRange, shopToday } from "@/lib/orders/turnaround";
import { cn } from "@/lib/cn";
import { formatCAD } from "@/lib/money";
import {
  rushTierFee,
  rushTierForDays,
  type DateRush,
  type RushTier,
} from "@/lib/pricing/turnaroundSettings";
import { RushDatePicker } from "@/components/RushDatePicker";

/** Which rush ask the customer made: nothing, a target date, or a priced tier. */
export type RushMode = "none" | "date" | "sooner";

export interface RushRequestValue {
  mode: RushMode;
  /** Requested in-hand date (YYYY-MM-DD), only meaningful when mode is "date". */
  date: string | null;
  /** Chosen tier id, only meaningful when mode is "sooner". */
  tierId: string | null;
}

export const EMPTY_RUSH: RushRequestValue = { mode: "none", date: null, tierId: null };

/** What the picked date costs, or null when no date is picked yet. */
export function rushForDate(
  date: string | null,
  tiers: RushTier[],
  standardDays: number,
): DateRush | null {
  if (!date) return null;
  return rushTierForDays(businessDaysBetween(shopToday(), date), { rushTiers: tiers, standardDays });
}

/**
 * Resolve a rush selection to the tier it is charged at: the picked tier, or
 * for a picked date the tier that date falls into. Null means nothing to
 * charge. placeOrderAction re-resolves both on the server.
 */
export function resolveRushTier(
  value: RushRequestValue,
  tiers: RushTier[],
  standardDays: number,
): RushTier | null {
  if (value.mode === "date") return rushForDate(value.date, tiers, standardDays)?.tier ?? null;
  if (value.mode !== "sooner") return null;
  return tiers.find((t) => t.id === value.tierId) ?? null;
}

/**
 * "Request a rush", ONE box with two mutually exclusive asks: a target date
 * (no automatic fee, we confirm and quote it) or one of the priced "sooner"
 * tiers, whose fee joins the estimate.
 *
 * This lives at checkout, not in the designer: rush is a property of the whole
 * order being placed, not of an individual design, so a customer submitting two
 * designs picks one deadline for the lot.
 */
export function RushRequest({
  value,
  onChange,
  tiers,
  standardMinDays,
  standardDays,
  subtotal,
  setupTotal,
  className,
}: {
  value: RushRequestValue;
  onChange: (v: RushRequestValue) => void;
  tiers: RushTier[];
  /** Normal turnaround window in business days, shown next to the priced tiers. */
  standardMinDays?: number;
  standardDays: number;
  /** Pre-tax goods subtotal the percentage fees are quoted against. */
  subtotal: number;
  setupTotal: number;
  className?: string;
}) {
  return (
    <div className={cn("border-t border-dream-line pt-5", className)}>
      <h3 className="text-[16px] font-semibold leading-tight text-dream-ink">Request a rush</h3>
      <p className="mt-1 text-sm leading-relaxed text-dream-muted">
        We&apos;ll do our best to accommodate requested rushes.
      </p>
      <div className="mt-4 space-y-2.5">
        <RushChoice
          title="Pick a date"
          selected={value.mode === "date"}
          onSelect={() =>
            onChange(
              value.mode === "date" ? EMPTY_RUSH : { mode: "date", date: value.date, tierId: null },
            )
          }
        >
          <RushDatePicker
            className="mt-3"
            value={value.date}
            onChange={(date) => onChange({ mode: "date", date, tierId: null })}
          />
          <DateRushPrice
            date={value.date}
            tiers={tiers}
            standardDays={standardDays}
            subtotal={subtotal}
            setupTotal={setupTotal}
          />
        </RushChoice>

        {/* Priced options only exist when Julian has rush tiers configured; with
            none, the date request is the whole box. */}
        {tiers.length > 0 && (
          <RushChoice
            title="I just want it sooner"
            selected={value.mode === "sooner"}
            onSelect={() =>
              onChange(
                value.mode === "sooner"
                  ? EMPTY_RUSH
                  : { mode: "sooner", date: null, tierId: value.tierId },
              )
            }
          >
            <>
              <div className="mt-3 space-y-2">
                {tiers.map((t) => {
                  const on = value.tierId === t.id;
                  const fee = rushTierFee(subtotal, setupTotal, t.pct);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() =>
                        onChange({ mode: "sooner", date: null, tierId: on ? null : t.id })
                      }
                      aria-pressed={on}
                      className={cn(
                        "w-full rounded-xl border text-left transition-colors",
                        on
                          ? "border-dream-purple bg-dream-lavender-mist"
                          : "border-dream-line bg-white hover:border-dream-purple/50",
                      )}
                    >
                      <TierRow tier={t} fee={fee} />
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-[14px] leading-relaxed text-dream-muted">
                Standard: {fmtDaysRange({ min: Math.min(standardMinDays ?? standardDays, standardDays), max: standardDays })}.
                Days count from when you approve your proof and pay.
              </p>
            </>
          </RushChoice>
        )}
      </div>
    </div>
  );
}

/** Label with the percentage underneath, fee pill on the right: one row per
 *  tier at any width. Side by side, the 3-day row (longest fee) used to wrap
 *  or truncate while the other two fit, so the rows read differently. */
function TierRow({ tier, fee, label }: { tier: RushTier; fee: number; label?: string }) {
  return (
    <span className="flex w-full items-center justify-between gap-3 px-3 py-2.5 sm:px-3.5">
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="font-display text-sm font-bold text-dream-ink">
          {label ?? `${tier.days} business days`}
        </span>
        <span className="text-[13px] font-semibold text-dream-muted">+{tier.pct}% on your order</span>
      </span>
      <span className="shrink-0 rounded-full bg-dream-sun px-2.5 py-0.5 font-display text-[14px] font-extrabold text-dream-ink">
        +{formatCAD(fee)}
      </span>
    </span>
  );
}

/** The price of the picked date: the rush tier it lands in, or no fee. */
function DateRushPrice({
  date,
  tiers,
  standardDays,
  subtotal,
  setupTotal,
}: {
  date: string | null;
  tiers: RushTier[];
  standardDays: number;
  subtotal: number;
  setupTotal: number;
}) {
  const note = "mt-2 text-[14px] leading-relaxed text-dream-muted";
  // No priced tiers set up: the shop quotes any rush itself.
  if (tiers.length === 0) {
    return <p className={note}>Our team will confirm the timeline and quote any rush fee.</p>;
  }
  const result = rushForDate(date, tiers, standardDays);
  if (!result) return null;
  if (!result.tier) return <p className={note}>No rush fee for this date.</p>;
  return (
    <>
      <div className="mt-3 rounded-xl border border-dream-purple bg-dream-lavender-mist">
        <TierRow
          tier={result.tier}
          fee={rushTierFee(subtotal, setupTotal, result.tier.pct)}
          label={`Rush, ${result.tier.days} business days`}
        />
      </div>
      {result.tooSoon && (
        <p className={note}>That&apos;s faster than our quickest rush. We&apos;ll confirm we can make it.</p>
      )}
    </>
  );
}

/** One of the two mutually exclusive rush asks. Selecting it reveals its own
 *  controls; selecting the other (or clicking it again) closes it. */
function RushChoice({
  title,
  selected,
  onSelect,
  children,
}: {
  title: string;
  selected: boolean;
  onSelect: () => void;
  children: React.ReactNode;
}) {
  return (
    // The WHOLE container toggles the choice, not just the radio row. The
    // header button stays for keyboard users (its Enter/Space click bubbles
    // up to this div's handler, so there is exactly one toggle path).
    <div
      onClick={onSelect}
      className={cn(
        "cursor-pointer rounded-xl border px-4 py-3.5 transition-colors",
        selected
          ? "border-dream-purple bg-dream-lavender-mist/50"
          : "border-dream-line bg-white hover:border-dream-purple/50",
      )}
    >
      <button
        type="button"
        aria-pressed={selected}
        className="flex w-full cursor-pointer items-center gap-3 text-left"
      >
        <span
          aria-hidden
          className={cn(
            "grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 transition-colors",
            selected ? "border-dream-purple" : "border-dream-line-strong",
          )}
        >
          {selected && <span className="h-2.5 w-2.5 rounded-full bg-dream-purple" />}
        </span>
        <span className="font-display text-sm font-bold text-dream-ink">{title}</span>
      </button>
      {selected && (
        // Clicks on the revealed controls (date picker, tier rows) must not
        // bubble up and collapse the box they live in.
        <div className="cursor-default" onClick={(e) => e.stopPropagation()}>
          {children}
        </div>
      )}
    </div>
  );
}
