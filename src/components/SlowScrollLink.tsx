"use client";

import type { ReactNode } from "react";

/**
 * An in-page anchor that glides to its target instead of jumping. A native
 * `#hash` link teleports, which on the home page's "Scroll to explore" cue felt
 * abrupt. Honours the target's scroll-margin-top and the user's reduced-motion
 * setting (which falls back to the plain jump).
 */
export default function SlowScrollLink({
  href,
  className,
  durationMs = 1100,
  children,
}: {
  href: `#${string}`;
  className?: string;
  durationMs?: number;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      className={className}
      onClick={(e) => {
        const target = document.getElementById(href.slice(1));
        if (!target || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        e.preventDefault();
        const margin = parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
        const from = window.scrollY;
        const to = target.getBoundingClientRect().top + from - margin;
        const start = performance.now();
        // easeInOutCubic: eases out of the hero and settles gently on arrival.
        const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
        const step = (now: number) => {
          const t = Math.min((now - start) / durationMs, 1);
          window.scrollTo(0, from + (to - from) * ease(t));
          if (t < 1) requestAnimationFrame(step);
          else history.replaceState(null, "", href);
        };
        requestAnimationFrame(step);
      }}
    >
      {children}
    </a>
  );
}
