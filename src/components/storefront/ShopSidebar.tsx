import React from "react";
import IntentLink from "@/components/IntentLink";
import { cn } from "@/lib/cn";
import type { CategoryRow } from "@/lib/db/rows";

/**
 * Shop All sidebar (PRD §3.3.1): major categories, each able to show its child
 * subcategories indented beneath it (Shirts → Short Sleeve, Long Sleeve, …). The
 * active category (from the URL) is highlighted. Links prefetch on hover
 * (IntentLink), not all at once when the page loads.
 *
 * Sits straight on the page ground (no panel): the photo tiles above already
 * carry the weight, so this is a quiet list for narrowing down.
 */
export function ShopSidebar({
  categories,
  activeSlug,
  bestSellersActive = false,
  className,
}: {
  categories: CategoryRow[];
  activeSlug?: string;
  /** True on /shop?collection=best-sellers. */
  bestSellersActive?: boolean;
  className?: string;
}) {
  const majors = categories
    .filter((c) => c.is_major && !c.parent_id)
    .sort((a, b) => a.display_order - b.display_order);

  const childrenOf = (parentId: string) =>
    categories
      .filter((c) => c.parent_id === parentId)
      .sort((a, b) => a.display_order - b.display_order);

  return (
    <nav aria-label="Catalog categories" className={cn("text-[15px]", className)}>
      <ul className="space-y-0.5">
        <li>
          <MajorLink href="/shop" active={!activeSlug && !bestSellersActive}>
            All Products
          </MajorLink>
        </li>
        {/* Not a real category: the products Julian marks "Best seller" in Admin. */}
        <li>
          <MajorLink href="/shop?collection=best-sellers" active={bestSellersActive}>
            Best Sellers
          </MajorLink>
        </li>
        {majors.map((cat) => {
          const subs = childrenOf(cat.id);
          return (
            <li key={cat.id}>
              <MajorLink href={`/shop?category=${cat.slug}`} active={activeSlug === cat.slug}>
                {cat.name}
              </MajorLink>
              {subs.length > 0 && (
                // The rail is the tree line; each link pulls left over it so
                // the selected one can paint its own stretch of rail purple.
                <ul className="mb-2 ml-4 mt-0.5 border-l-2 border-dream-line">
                  {subs.map((sub) => {
                    const active = activeSlug === sub.slug;
                    return (
                      <li key={sub.id}>
                        <IntentLink
                          scroll={false}
                          href={`/shop?category=${sub.slug}`}
                          aria-current={active ? "page" : undefined}
                          className={cn(
                            "-ml-0.5 block border-l-2 py-1.5 pl-4 text-[14px] transition-colors",
                            active
                              ? "border-dream-purple font-semibold text-dream-purple-selected"
                              : "border-transparent text-dream-muted hover:border-dream-line-strong hover:text-dream-ink",
                          )}
                        >
                          {sub.name}
                        </IntentLink>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function MajorLink({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <IntentLink
      scroll={false}
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "block rounded-full px-4 py-2 font-display font-semibold transition-colors",
        active
          ? "bg-white text-dream-purple-selected shadow-[0_2px_0_0_var(--color-dream-line)]"
          : "text-dream-ink hover:bg-white/70",
      )}
    >
      {children}
    </IntentLink>
  );
}
