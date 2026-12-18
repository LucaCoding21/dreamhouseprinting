"use client";

import Link from "next/link";
import { useState, type ComponentProps } from "react";

/**
 * A Link that only prefetches once the visitor shows intent (pointer over it,
 * a touch, or keyboard focus) instead of the moment it scrolls into view.
 *
 * Use it for link-dense chrome (footer, mega-menu, category lists): those
 * render on every page, and viewport prefetching them meant 25-50 background
 * route fetches per page load, the same page several times over, competing
 * with the visitor's real clicks on a phone connection. Primary CTAs keep the
 * plain Link. See the Next prefetching guide, "Hover-triggered prefetch".
 */
export default function IntentLink({
  onMouseEnter,
  onTouchStart,
  onFocus,
  ...props
}: Omit<ComponentProps<typeof Link>, "prefetch">) {
  const [active, setActive] = useState(false);
  return (
    <Link
      {...props}
      prefetch={active ? null : false}
      onMouseEnter={(e) => {
        setActive(true);
        onMouseEnter?.(e);
      }}
      onTouchStart={(e) => {
        setActive(true);
        onTouchStart?.(e);
      }}
      onFocus={(e) => {
        setActive(true);
        onFocus?.(e);
      }}
    />
  );
}
