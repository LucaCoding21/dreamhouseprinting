"use client";

import React, { useEffect, useRef, useState } from "react";
import Image from "next/image";
import IntentLink from "./IntentLink";
import ScribbleButton from "./ScribbleButton";
import type { NavMenuCategory } from "@/app/api/nav-products/route";

/**
 * The desktop nav's "Products" item: clicking it goes to /shop, hovering (or
 * tabbing into it) drops a full-width band: each major category as a heading
 * with its subcategories as quiet links and a closing "View all", a divider,
 * then four photo cards (best sellers, all products, quick quote, how to order). Categories come from the same tree as the /shop sidebar.
 *
 * Groups flow into CSS columns, so a long group (Shirts) sits beside the short
 * ones instead of making the panel one tall list. Open state is JS rather than
 * CSS hover so a hover bridge + tiny close delay forgive a wobbly pointer.
 */

// One fetch per page load (on the first open), shared by every mount (client
// navigations reuse it).
let menuPromise: Promise<NavMenuCategory[]> | null = null;
function loadMenu(): Promise<NavMenuCategory[]> {
  menuPromise ??= fetch("/api/nav-products")
    .then((r) => r.json() as Promise<{ categories?: NavMenuCategory[] }>)
    .then((d) => d.categories ?? [])
    .catch(() => {
      menuPromise = null; // let the next mount retry
      return [];
    });
  return menuPromise;
}

// Short, just enough to forgive a diagonal hop off the bridge below. The
// bridge (not this delay) carries the straight trip down to the band.
const CLOSE_DELAY_MS = 70;

const SUB_LINK = "text-sm text-dream-ink/60 transition-colors hover:text-dream-purple";
const HEADING = "font-display text-[15px] font-semibold text-dream-ink transition-colors hover:text-dream-purple";

/** The photo cards beside the categories, 2x2. Real Dreamhouse work photos. */
const CARDS = [
  { label: "Best sellers", href: "/shop?collection=best-sellers", src: "/embroidered-hoodies-stack-vancouver.webp" },
  { label: "All products", href: "/shop", src: "/custom-crewnecks-vancouver-studio.jpeg" },
  { label: "Get a quick quote", href: "/#quick-quote", src: "/custom-printed-tshirts-vancouver.jpeg" },
  { label: "How to order", href: "/how-to-order", src: "/custom-printed-brand-merch-vancouver.webp" },
];

export default function NavProductsMenu({ rotate }: { rotate: number }) {
  const [open, setOpen] = useState(false);
  // The band (four photos, ~20 links) mounts on the first open, not with the
  // page: it sits invisible in the viewport, so every desktop page load used
  // to download its photos and prefetch every category route behind it.
  const [armed, setArmed] = useState(false);
  const [menu, setMenu] = useState<NavMenuCategory[] | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!armed) return;
    let alive = true;
    loadMenu().then((m) => alive && setMenu(m));
    return () => {
      alive = false;
    };
  }, [armed]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  function show() {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    setArmed(true);
    setOpen(true);
  }
  function hideSoon() {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setOpen(false), CLOSE_DELAY_MS);
  }
  const close = () => setOpen(false);

  /** Heading + its subcategories + "View all", one column. */
  const group = (cat: NavMenuCategory) => (
    <div key={cat.slug}>
      <IntentLink href={`/shop?category=${cat.slug}`} onClick={close} className={HEADING}>
        {cat.name}
      </IntentLink>
      <ul className="mt-1.5 flex flex-col gap-2.5">
        {cat.subs.map((sub) => (
          <li key={sub.slug} className="whitespace-nowrap">
            <IntentLink href={`/shop?category=${sub.slug}`} onClick={close} className={SUB_LINK}>
              {sub.name}
            </IntentLink>
          </li>
        ))}
        <li className="whitespace-nowrap">
          <IntentLink href={`/shop?category=${cat.slug}`} onClick={close} className={SUB_LINK}>
            View all {cat.name.toLowerCase()}
          </IntentLink>
        </li>
      </ul>
    </div>
  );

  // The first category (Shirts, the long list) gets its own column; the rest
  // stack in the next one so the band stays short.
  const [first, ...rest] = menu ?? [];

  return (
    <div
      ref={wrapRef}
      onPointerEnter={(e) => e.pointerType === "mouse" && show()}
      onPointerLeave={(e) => e.pointerType === "mouse" && hideSoon()}
      onFocus={show}
      onBlur={(e) => {
        if (!wrapRef.current?.contains(e.relatedTarget as Node | null)) close();
      }}
    >
      {/* The wrapper stays unpositioned (the band anchors to the nav bar), so
          the trigger gets its own relative box to hang a hover bridge from:
          an invisible strip spanning the gap between the button and the band,
          so the pointer never "leaves" on the way down. */}
      <div className="relative">
        <ScribbleButton href="/shop" rotate={rotate}>
          <span className="inline-flex items-center gap-1.5">
            Products
            <ChevronDownIcon className={`h-3 w-3 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
          </span>
        </ScribbleButton>
        {open && <span aria-hidden className="absolute inset-x-0 top-full h-8" />}
      </div>

      {/* Full-width band flush under the nav (the Nike shape). This item is not
          positioned, so top-full is the bottom of the nav's centred container;
          left-1/2 + w-screen then bleeds the band to both viewport edges. The
          header is fixed, so the band can never widen the page's scroll area.
          The hover bridge on the trigger covers the hop down to it. */}
      <div
        className={`absolute left-1/2 top-full z-50 w-screen -translate-x-1/2 border-y border-dream-ink/10 bg-white shadow-[0_8px_14px_-14px_rgba(27,20,88,0.18)] transition-[opacity,visibility] ${
          // Fade in, but vanish at once on close so it never lingers.
          open ? "visible opacity-100 duration-150" : "invisible opacity-0 duration-0"
        }`}
      >
        {armed && (
        <div className="mx-auto flex w-fit gap-12 px-9 py-8">
          {menu === null ? (
            <div className="flex gap-14">
              {[0, 1].map((i) => (
                <div key={i} className="w-40 animate-pulse space-y-3">
                  <div className="h-4 w-24 rounded bg-dream-lavender-mist" />
                  <div className="h-3.5 w-28 rounded bg-dream-lavender-mist" />
                  <div className="h-3.5 w-20 rounded bg-dream-lavender-mist" />
                </div>
              ))}
            </div>
          ) : (
            <div className="flex gap-14">
              {first && group(first)}
              {rest.length > 0 && <div className="flex flex-col gap-6">{rest.map(group)}</div>}
            </div>
          )}

          <div className="w-px shrink-0 self-stretch bg-dream-ink/10" aria-hidden />

          <ul className="grid grid-cols-2 gap-x-4 gap-y-3">
            {CARDS.map((c) => (
              <li key={c.label}>
                <IntentLink href={c.href} onClick={close} className="group block w-[180px]">
                  <span className="block aspect-[4/3] overflow-hidden rounded-md bg-dream-lavender-mist">
                    <Image
                      src={c.src}
                      alt=""
                      width={360}
                      height={270}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  </span>
                  <span className="mt-2 block font-display text-sm font-semibold text-dream-ink transition-colors group-hover:text-dream-purple">
                    {c.label}
                  </span>
                </IntentLink>
              </li>
            ))}
          </ul>
        </div>
        )}
      </div>
    </div>
  );
}

/** Hand-drawn chevron, a single wobbly down-stroke, matching the sketched nav. */
function ChevronDownIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <path d="M5 8.5c2.6 2.7 4.8 5 7 7.2 2.2-2.2 4.5-4.6 7-7.4" />
    </svg>
  );
}
