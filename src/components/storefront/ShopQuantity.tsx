"use client";

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
} from "react";
import { cn } from "@/lib/cn";
import { qtyFloor, quantityPresets } from "@/lib/orders/minimum";
import { useMinimumOrder } from "@/lib/orders/MinimumOrderContext";
import { SHOP_REFERENCE_QTY } from "@/lib/pricing/quote";

/**
 * Universal shop quantity: one number shared by every catalog card, so the
 * grid quotes real per-unit prices ("at 25 units, $12.40") for a minimum
 * print (1 colour, 1 location) instead of the top-volume "as low as" teaser.
 * Lives in React state (remembered in localStorage) so changing it repriced
 * the whole grid instantly, no navigation.
 */

const QTY_MAX = 1000;
export const DEFAULT_SHOP_QTY = SHOP_REFERENCE_QTY; // same as the product page and home tags
// Round-number chips; the live minimum is put in front of them.
const BASE_PRESETS = [10, 25, 50, 100];

// Never price the grid below the self-serve minimum (Admin -> Settings):
// nobody can order that.
function useQtyLimits() {
  const min = useMinimumOrder();
  return { QTY_MIN: qtyFloor(min), PRESETS: quantityPresets(min, BASE_PRESETS) };
}
const STORAGE_KEY = "dh_shop_qty";

const ShopQtyContext = createContext<{
  qty: number;
  setQty: (n: number) => void;
}>({ qty: DEFAULT_SHOP_QTY, setQty: () => {} });

/** Read the shared shop quantity. Outside a provider it's the default (25). */
export function useShopQty() {
  return useContext(ShopQtyContext);
}

export function ShopQtyProvider({ children }: { children: React.ReactNode }) {
  const { QTY_MIN } = useQtyLimits();
  const [storedQty, setQtyState] = useState(DEFAULT_SHOP_QTY);
  // A remembered quantity from before the minimum went up still floors to it.
  const qty = Math.max(storedQty, QTY_MIN);

  // Restore the last-used quantity after mount. Reading localStorage in the
  // useState initializer would render a different number on the client than
  // the server did (hydration mismatch), so this one genuinely needs the
  // post-mount setState.
  useEffect(() => {
    try {
      const n = Number(window.localStorage.getItem(STORAGE_KEY));
      if (Number.isFinite(n) && n >= 1 && n <= QTY_MAX) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setQtyState(Math.round(n));
      }
    } catch {
      // localStorage unavailable (private mode), keep the default
    }
  }, []);

  const setQty = (n: number) => {
    const clamped = Math.min(QTY_MAX, Math.max(QTY_MIN, Math.round(n)));
    setQtyState(clamped);
    try {
      window.localStorage.setItem(STORAGE_KEY, String(clamped));
    } catch {
      // best-effort persistence only
    }
  };

  return (
    <ShopQtyContext.Provider value={{ qty, setQty }}>
      {children}
    </ShopQtyContext.Provider>
  );
}

/** Preset chips + a free-typed field, compact enough for the grid header row. */
export function ShopQtyControl({ className }: { className?: string }) {
  const { QTY_MIN, PRESETS } = useQtyLimits();
  const { qty, setQty } = useShopQty();
  // Keep the raw text separate so partial entries ("5" on the way to "50")
  // don't get clamped mid-keystroke; qty stays the source of truth. Synced
  // during render (not an effect) when qty changes elsewhere (preset chips).
  // A preset chip already shows the active number, so echoing it in the field
  // too just made the same "10" appear twice. The field holds the custom value
  // only, and otherwise shows an example of what to type.
  const [text, setText] = useState(PRESETS.includes(qty) ? "" : String(qty));
  const [lastQty, setLastQty] = useState(qty);
  if (qty !== lastQty) {
    setLastQty(qty);
    setText(PRESETS.includes(qty) ? "" : String(qty));
  }

  const commit = () => {
    if (text.trim() === "") return; // cleared: leave the preset as it is
    const n = Number(text);
    if (Number.isFinite(n) && n >= QTY_MIN) setQty(n);
    else setText(PRESETS.includes(qty) ? "" : String(qty));
  };

  const custom = !PRESETS.includes(qty);

  return (
    // One line at every width. On a phone "Prices for ... units" wrapped its
    // last word onto a second row, so below sm the label is a single leading
    // "Units" and the trailing word is dropped. The chips and the free field
    // share one white track, so they read as one choice, not loose buttons.
    <div className={cn("flex flex-nowrap items-center gap-2", className)}>
      <span className="shrink-0 text-[13px] font-semibold text-dream-ink-soft sm:text-[14px]">
        <span className="sm:hidden">Units</span>
        <span className="hidden sm:inline">Prices for</span>
      </span>
      <div
        role="group"
        aria-label="Units to price the catalog at"
        className="flex items-center rounded-full border border-dream-line bg-white p-0.5 sm:p-1"
      >
        {PRESETS.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={qty === n}
            onClick={() => setQty(n)}
            className={cn(
              "cursor-pointer rounded-full px-2.5 py-1 font-display text-[13px] font-semibold transition-colors sm:px-3 sm:text-[14px]",
              qty === n
                ? "bg-dream-purple text-white"
                : "text-dream-ink hover:bg-dream-lavender-mist",
            )}
          >
            {n}
          </button>
        ))}
        <input
          type="number"
          min={QTY_MIN}
          max={QTY_MAX}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
          placeholder="Other"
          aria-label="Quantity to price the catalog at"
          className={cn(
            "h-[26px] w-[3.5rem] rounded-full bg-transparent text-center font-display text-[13px] font-semibold text-dream-ink outline-none transition-colors placeholder:text-[12px] placeholder:font-medium placeholder:text-dream-ink/50 hover:bg-dream-lavender-mist focus:bg-dream-lavender-mist sm:h-[28px] sm:w-[4.25rem] sm:text-[14px]",
            "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
            custom && "bg-dream-purple text-white hover:bg-dream-purple focus:bg-dream-purple-dark",
          )}
        />
      </div>
      <span className="hidden text-[14px] font-semibold text-dream-ink-soft sm:inline">units</span>
    </div>
  );
}
