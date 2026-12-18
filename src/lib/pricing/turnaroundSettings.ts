/**
 * How long an order takes and what rushing it costs. Edited on Admin, Pricing,
 * Rush. Stored under "decoration_pricing", a key that outlived the surcharge
 * tables it was named for (prices now live in lib/pricing/recipe). Pure module.
 */
import { roundCents } from "@/lib/money";

/** A "just make it sooner" rush option: N business days for +pct% of the job. */
export interface RushTier {
  id: string;
  /** Production turnaround in business days. */
  days: number;
  /** Surcharge as a whole percent of the pre-tax job (subtotal + setup). */
  pct: number;
}

export interface TurnaroundSettings {
  /**
   * Standard turnaround window in business days, counted from the moment the
   * order is approved AND paid (lib/orders/turnaround.ts). standardDays is the
   * far end of the window (the name predates the range), standardMinDays the
   * near end. Shown next to the rush options and on every order page.
   */
  standardMinDays: number;
  standardDays: number;
  /** "I just want it sooner" options, fastest last. Empty = feature hidden. */
  rushTiers: RushTier[];
}

export const TURNAROUND_SETTINGS_KEY = "decoration_pricing";

export const DEFAULT_TURNAROUND_SETTINGS: TurnaroundSettings = {
  standardMinDays: 8,
  standardDays: 12,
  rushTiers: [
    { id: "rush-8", days: 8, pct: 10 },
    { id: "rush-5", days: 5, pct: 15 },
    { id: "rush-3", days: 3, pct: 30 },
  ],
};

function num(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function mergeRushTiers(raw: unknown, fallback: RushTier[]): RushTier[] {
  if (!Array.isArray(raw)) return fallback;
  return raw
    .map((r, i) => {
      const t = r as Partial<RushTier>;
      return {
        id: typeof t.id === "string" && t.id ? t.id : `rush-${i}`,
        days: Math.round(num(t.days, NaN)),
        pct: num(t.pct, NaN),
      };
    })
    .filter((t) => Number.isFinite(t.days) && t.days > 0 && Number.isFinite(t.pct) && t.pct > 0)
    .sort((a, b) => b.days - a.days);
}

/** The standard window, repaired so min <= max and both are whole days >= 1. */
function standardWindow(rawMin: unknown, rawMax: unknown): { standardMinDays: number; standardDays: number } {
  const d = DEFAULT_TURNAROUND_SETTINGS;
  const max = Math.round(num(rawMax, d.standardDays)) || d.standardDays;
  const min = Math.round(num(rawMin, Math.min(d.standardMinDays, max))) || Math.min(d.standardMinDays, max);
  return { standardMinDays: Math.min(min, max), standardDays: max };
}

/** Merge a stored settings blob over the defaults (defaults win for missing keys). */
export function mergeTurnaroundSettings(raw: unknown): TurnaroundSettings {
  const v = (raw ?? {}) as Partial<TurnaroundSettings>;
  return {
    ...standardWindow(v.standardMinDays, v.standardDays),
    rushTiers: mergeRushTiers(v.rushTiers, DEFAULT_TURNAROUND_SETTINGS.rushTiers),
  };
}

/** What a picked in-hand date costs. */
export interface DateRush {
  /** The tier needed to make the date, or null when standard time covers it (or no tiers are set up). */
  tier: RushTier | null;
  /** Sooner than the fastest tier: priced at the fastest tier, and the shop confirms it can make it. */
  tooSoon: boolean;
}

/**
 * The rush tier a picked date falls into, given the business days between
 * today and that date. A date the standard window's far end can't promise
 * needs the slowest (cheapest) tier that still makes it; one sooner than
 * every tier takes the fastest. Same rule on the cart and in placeOrderAction,
 * so picking a date can never cost less than picking the tier it needs.
 */
export function rushTierForDays(
  businessDays: number,
  settings: Pick<TurnaroundSettings, "standardDays" | "rushTiers">,
): DateRush {
  if (settings.rushTiers.length === 0 || businessDays >= settings.standardDays) {
    return { tier: null, tooSoon: false };
  }
  const slowestFirst = [...settings.rushTiers].sort((a, b) => b.days - a.days);
  const fits = slowestFirst.find((t) => t.days <= businessDays);
  if (fits) return { tier: fits, tooSoon: false };
  return { tier: slowestFirst[slowestFirst.length - 1], tooSoon: true };
}

/** Flat rush surcharge for a tier: pct% of the pre-tax job, whole cents. */
export function rushTierFee(subtotal: number, setup: number, pct: number): number {
  return roundCents((subtotal + setup) * (pct / 100));
}
