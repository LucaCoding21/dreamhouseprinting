import Image from "next/image";
import { fmtReadyDay, shopToday, type ReadyBy } from "@/lib/orders/turnaround";
import type { TrustStats } from "@/lib/businessSettings";
import { cn } from "@/lib/cn";

/** The day the order is promised by: the far end of the window, or the set date. */
function readyDay(ready: ReadyBy | null | undefined): string | null {
  if (!ready) return null;
  const day = ready.state === "date" ? ready.date : ready.state === "running" ? ready.to : ready.projected?.to;
  // A date that has already gone by would undo the point of the strip.
  return day && day >= shopToday() ? day : null;
}

/** 31 -> "30+", 613 -> "600+": a claim that stays true as the count moves. */
function atLeast(n: number): string {
  const step = n >= 100 ? 100 : n >= 10 ? 10 : 1;
  return `${(Math.floor(n / step) * step).toLocaleString("en-CA")}+`;
}

/**
 * Three reasons to go ahead, right under the payment options: the Google
 * rating, how many orders the shop has printed, and when this order will be
 * ready. Each column hides when it has nothing true to say.
 */
export function TrustPills({
  readyBy,
  trust,
  className,
}: {
  readyBy?: ReadyBy | null;
  trust?: TrustStats | null;
  className?: string;
}) {
  const day = readyDay(readyBy);
  const rating = trust?.googleRating || 5;
  const cells = [
    !!trust?.googleReviews && (
      <Cell
        key="google"
        value={
          <>
            <Image src="/trust/google-g.svg" alt="Google" width={18} height={18} unoptimized className="h-[18px] w-[18px]" />
            {rating.toFixed(1)}
          </>
        }
        caption={
          <span className="flex flex-col items-center gap-1">
            <Stars rating={rating} />
            {atLeast(trust.googleReviews)} reviews
          </span>
        }
      />
    ),
    !!trust?.ordersPrinted && <Cell key="orders" value={atLeast(trust.ordersPrinted)} caption="orders printed" />,
    day && <Cell key="ready" value={fmtReadyDay(day, { weekday: false })} caption="ready date" />,
  ].filter(Boolean);

  if (cells.length === 0) return null;
  return (
    <div
      className={cn("grid divide-x divide-dream-line rounded-2xl border border-dream-line bg-white py-3.5", className)}
      style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }}
    >
      {cells}
    </div>
  );
}

function Cell({ value, caption }: { value: React.ReactNode; caption: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-2 text-center">
      <span className="flex h-7 items-center gap-1.5 font-display text-[20px] font-extrabold leading-none tracking-tight text-dream-ink tabular-nums">
        {value}
      </span>
      <span className="mt-1 text-[12px] font-medium leading-tight text-dream-muted">{caption}</span>
    </div>
  );
}

function Stars({ rating }: { rating: number }) {
  const full = Math.round(rating);
  return (
    <span className="flex" aria-label={`${rating} out of 5 stars`}>
      {[0, 1, 2, 3, 4].map((i) => (
        <svg
          key={i}
          viewBox="0 0 24 24"
          aria-hidden
          className={cn("h-3.5 w-3.5", i < full ? "text-dream-star" : "text-dream-line")}
        >
          <path fill="currentColor" d="M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z" />
        </svg>
      ))}
    </span>
  );
}
