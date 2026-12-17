import React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  getCategories,
  getMajorCategories,
  getActiveProducts,
  getCategoryBySlug,
} from "@/lib/db/catalog";
import type { CategoryRow } from "@/lib/db/rows";
import { ShopSidebar } from "@/components/storefront/ShopSidebar";
import { ProductCard } from "@/components/storefront/ProductCard";
import { SortSelect } from "@/components/storefront/SortSelect";
import { ShopSearch } from "@/components/storefront/ShopSearch";
import {
  ShopQtyProvider,
  ShopQtyControl,
} from "@/components/storefront/ShopQuantity";
import { EmptyState } from "@/components/ui";
import { byShopPrice } from "@/lib/pricing/quote";
import { cn } from "@/lib/cn";

/** Price sorts compare the cards at their default quantity (ShopQuantity). */
const SORT_QTY = 25;

interface ShopSearchParams {
  category?: string;
  search?: string;
  brand?: string;
  sort?: string;
  /** "best-sellers" narrows the grid to the products marked best seller. */
  collection?: string;
}

/** The nav's Best Sellers link. */
const BEST_SELLERS = "best-sellers";

export default async function ShopPage({
  searchParams,
}: {
  searchParams: Promise<ShopSearchParams>;
}) {
  const { category, search, brand, sort, collection } = await searchParams;
  const bestSellers = collection === BEST_SELLERS;
  const filtered = Boolean(category || search || brand || bestSellers);

  const [categories, majors] = await Promise.all([
    getCategories(),
    getMajorCategories(),
  ]);

  // Subcategories to offer on mobile: the children of whichever major is in
  // play (either selected directly, or the parent of a selected child).
  const activeCat = category ? categories.find((c) => c.slug === category) : undefined;
  const activeMajorId = activeCat ? activeCat.parent_id ?? activeCat.id : undefined;
  const subs = activeMajorId
    ? categories
        .filter((c) => c.parent_id === activeMajorId)
        .sort((a, b) => a.display_order - b.display_order)
    : [];
  const activeMajorSlug = activeMajorId
    ? categories.find((c) => c.id === activeMajorId)?.slug
    : undefined;

  return (
    <main className="pb-6 sm:pb-8">
      {/* ---- Hero band: flat lavender, title + sparkle, search on the right ---- */}
      {/* Phones get no lavender band: the hero sits on the same cream as the
          catalog, so the page reads as one surface and the products start
          higher. From lg the band runs deep enough that the category tiles
          (pulled up below) straddle its bottom edge. */}
      <section className="relative bg-[#f8f7fd] sm:bg-dream-lavender-soft">
        <div className="relative z-10 mx-auto max-w-[96rem] px-4 pb-4 pt-10 sm:px-6 sm:pb-10 sm:pt-12 lg:pb-[174px]">
          <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-7">
            <div className="relative">
              <h1 className="relative inline-block font-display font-extrabold text-[24px] leading-[0.95] tracking-tight text-dream-ink sm:text-4xl lg:text-5xl">
                Shop Custom Apparel
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/sticker-sparkles.png"
                  alt=""
                  aria-hidden
                  className="pointer-events-none absolute -right-14 -top-4 hidden h-auto w-12 sm:block"
                />
              </h1>
              {/* Subtitle is desktop-only: on a phone it cost two lines of the
                  fold for copy the shopper does not need before browsing. */}
              <p className="mt-4 hidden max-w-md text-[14px] leading-relaxed text-dream-ink-soft sm:block sm:text-[15px]">
                Pick a blank, customize it in our designer, and get a free proof before we print.
              </p>
            </div>
            <div className="flex w-full items-center gap-1.5 lg:w-auto lg:gap-2.5">
              <ShopSearch />
              <SortSelect value={sort ?? "featured"} />
            </div>
          </header>
        </div>
      </section>

      {/* ---- Body: category tiles + sidebar + grid, on cream ---- */}
      <div className="relative mx-auto mt-4 max-w-[96rem] px-4 sm:mt-6 sm:px-6">
      {/* Desktop: photo tiles across the full width, pulled up so they sit
          half on the lavender band and half on the cream. */}
      <div className="relative z-10 mb-10 hidden lg:-mt-[150px] lg:block">
        <CategoryTiles majors={majors} activeSlug={category} allActive={!category && !bestSellers} />
      </div>
      <div className="flex flex-col gap-8 lg:flex-row lg:gap-12">
        {/* The full category tree is a desktop pattern. On a phone it dumped
            ~800px of links (every subcategory, always expanded) above the
            first product, so it is hidden below lg in favour of the chip row
            inside the grid column. */}
        <aside className="hidden lg:block lg:w-56 lg:shrink-0">
          <div className="lg:sticky lg:top-32">
            <ShopSidebar categories={categories} activeSlug={category} bestSellersActive={bestSellers} />
          </div>
        </aside>

        <section className="min-w-0 flex-1">
          {/* Mobile: one scrolling chip row (+ subcategories once a major is
              picked). Desktop: the icon tiles, alongside the sidebar. */}
          <CategoryChips
            majors={majors}
            subs={subs}
            activeSlug={category}
            activeMajorSlug={activeMajorSlug}
            bestSellersActive={bestSellers}
          />
          <div className="mt-8 lg:mt-0">
            <ShopQtyProvider>
              {filtered ? (
                <FilteredView
                  category={category}
                  search={search}
                  brand={brand}
                  sort={sort}
                  bestSellers={bestSellers}
                />
              ) : (
                <DefaultView sort={sort} />
              )}
            </ShopQtyProvider>
          </div>
        </section>
      </div>
      </div>
    </main>
  );
}

/* ----------------------------- Default view ----------------------------- */
/* One calm "all products" grid. Category filtering lives in the tiles +      */
/* sidebar, so the body stays a single browse surface (no redundant tabs).    */

async function DefaultView({ sort }: { sort?: string }) {
  const dbSort = sort === "name" ? "name" : sort === "newest" ? "newest" : "featured";
  const fetched = await getActiveProducts({ sort: dbSort, limit: 48 });
  const allProducts =
    sort === "price-asc"
      ? [...fetched].sort(byShopPrice("asc", SORT_QTY))
      : sort === "price-desc"
        ? [...fetched].sort(byShopPrice("desc", SORT_QTY))
        : fetched;
  const empty = allProducts.length === 0;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="font-display text-xl font-bold text-dream-ink">All products</h2>
          <span className="text-sm text-dream-muted">
            {allProducts.length} {allProducts.length === 1 ? "product" : "products"}
          </span>
        </div>
        <ShopQtyControl />
      </div>
      {empty ? (
        <EmptyState
          className="rounded-2xl border border-dashed border-dream-line bg-white"
          title="No products yet, check back soon"
        />
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {allProducts.map((p) => (
            <ProductCard key={p.id} product={p} featured={p.is_featured} />
          ))}
        </div>
      )}
    </div>
  );
}

/* ----------------------------- Filtered view ----------------------------- */
/* A specific category and/or a search term, server-rendered grid, no tabs.  */

async function FilteredView({
  category,
  search,
  brand,
  sort,
  bestSellers,
}: {
  category?: string;
  search?: string;
  brand?: string;
  sort?: string;
  bestSellers?: boolean;
}) {
  const dbSort = sort === "name" ? "name" : sort === "newest" ? "newest" : "featured";
  const [cat, fetched] = await Promise.all([
    category ? getCategoryBySlug(category) : Promise.resolve(null),
    getActiveProducts({ categorySlug: category, search, brand, sort: dbSort, bestSellersOnly: bestSellers }),
  ]);

  // Price sorts run on the computed "from" price (not a stored column).
  const products =
    sort === "price-asc"
      ? [...fetched].sort(byShopPrice("asc", SORT_QTY))
      : sort === "price-desc"
        ? [...fetched].sort(byShopPrice("desc", SORT_QTY))
        : fetched;

  const heading = search
    ? `Results for “${search}”`
    : brand
      ? `${brand} products`
      : cat?.name ?? (bestSellers ? "Best Sellers" : "Products");

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="font-display text-xl font-bold text-dream-ink">{heading}</h2>
          <span className="text-sm text-dream-muted">
            {products.length} {products.length === 1 ? "product" : "products"}
          </span>
        </div>
        <ShopQtyControl />
      </div>

      {products.length > 0 ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {products.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      ) : (
        <EmptyState
          className="rounded-xl border border-dashed border-dream-line bg-dream-surface"
          title={search ? "No matches" : "Nothing here yet"}
          description={
            search
              ? "Try a different search, or browse all products."
              : "No products in this category right now, check back soon."
          }
          action={
            <Link
              href="/shop"
              className="font-display text-sm font-bold text-dream-purple transition-colors hover:text-dream-purple-dark"
            >
              Browse all products
            </Link>
          }
        />
      )}
    </div>
  );
}

/* ----------------------------- Category tiles ---------------------------- */

/* Mobile category nav. Replaces the sidebar tree + tile grid, which together
   pushed the first product roughly 1200px down a phone screen and showed the
   same five categories twice. One horizontal chip row keeps the categories a
   thumb-flick away and lets products start near the top; the subcategories
   still exist, they just cost nothing until a major is selected. */
function CategoryChips({
  majors,
  subs,
  activeSlug,
  activeMajorSlug,
  bestSellersActive,
}: {
  majors: CategoryRow[];
  subs: CategoryRow[];
  activeSlug?: string;
  bestSellersActive: boolean;
  /** Slug of the major in play, whether it or one of its children is selected. */
  activeMajorSlug?: string;
}) {
  // -mx/px pair lets the row bleed to the screen edge, so a partially visible
  // chip signals there is more to swipe.
  // The right-edge fade is the scroll cue: with generous pills and gaps the
  // row read as a finished set of four, not a strip that keeps going.
  const row =
    "no-scrollbar -mx-4 flex snap-x gap-1.5 overflow-x-auto scroll-pl-4 px-4 sm:-mx-6 sm:scroll-pl-6 sm:px-6 [mask-image:linear-gradient(to_right,black_calc(100%-2.5rem),transparent)]";
  return (
    <div className="lg:hidden">
      <div className={row}>
        <Chip href="/shop" label="All" active={!activeSlug && !bestSellersActive} />
        <Chip href="/shop?collection=best-sellers" label="Best Sellers" active={bestSellersActive} />
        {majors.map((cat) => (
          <Chip
            key={cat.id}
            href={`/shop?category=${cat.slug}`}
            label={cat.name}
            /* Stays lit while a child is selected, so the row always shows
               where you are in the hierarchy. */
            active={activeMajorSlug === cat.slug}
          />
        ))}
      </div>
      {subs.length > 0 && activeMajorSlug && (
        <div className={cn(row, "mt-5 gap-4")}>
          {/* Leading "All" carries the selected state when the parent (not a
              child) is chosen. Without it nothing in this row is ever marked,
              so it reads as static text rather than a filter. Auto-selecting a
              real subcategory instead would silently narrow the results. */}
          <Chip
            href={`/shop?category=${activeMajorSlug}`}
            label="All"
            active={activeSlug === activeMajorSlug}
            subtle
          />
          {subs.map((cat) => (
            <Chip
              key={cat.id}
              href={`/shop?category=${cat.slug}`}
              label={cat.name}
              active={activeSlug === cat.slug}
              subtle
            />
          ))}
        </div>
      )}
    </div>
  );
}

function Chip({
  href,
  label,
  active,
  subtle,
}: {
  href: string;
  label: string;
  active: boolean;
  subtle?: boolean;
}) {
  return (
    <Link scroll={false}
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "shrink-0 snap-start whitespace-nowrap font-display text-[14px] transition-colors",
        // Subcategory text sits one weight under the major pills.
        subtle ? "font-medium" : "font-semibold",
        subtle
          ? // Subcategories are plain text, not pills. Two stacked pill rows
            // read as two equal levels of navigation and looked heavy. The
            // active one gets a tab-style bar (border-b, offset by the padding)
            // rather than a text underline, so it sits clear of descenders.
            cn(
              "border-b-2 pb-2",
              active
                ? "border-dream-purple text-dream-purple"
                : "border-transparent text-dream-muted hover:text-dream-ink",
            )
          : cn(
              "rounded-full border px-3.5 py-1.5 text-[13px]",
              active
                ? "border-dream-purple bg-dream-purple text-white"
                : "border-dream-line bg-white text-dream-ink hover:border-dream-lavender",
            ),
      )}
    >
      {label}
    </Link>
  );
}

function CategoryTiles({
  majors,
  activeSlug,
  allActive,
}: {
  majors: CategoryRow[];
  activeSlug?: string;
  allActive: boolean;
}) {
  return (
    <div className="grid grid-cols-5 gap-4">
      <Tile href="/shop" label="All Products" slug="all" active={allActive} />
      {majors.map((cat) => (
        <Tile
          key={cat.id}
          href={`/shop?category=${cat.slug}`}
          label={cat.name}
          slug={cat.slug}
          active={activeSlug === cat.slug}
        />
      ))}
    </div>
  );
}

/**
 * Photo tile on the same hand-drawn rough card as the home page's
 * "Ready to print" section. Active = the card fills purple and the label goes
 * white; no scribble underline. "All Products" has no photo, so it is just its
 * label centred in the card.
 */
function Tile({
  href,
  label,
  slug,
  active,
}: {
  href: string;
  label: string;
  slug: string;
  active: boolean;
}) {
  const photo = CATEGORY_PHOTOS[slug];
  return (
    <Link scroll={false}
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group rough-card flex h-[190px] flex-col p-1.5 transition-transform duration-200 hover:-translate-y-1",
        // Fills the rough card's ::before (which draws the card) purple.
        active && "before:!bg-dream-purple",
      )}
    >
      {photo ? (
        <>
          <span className="relative block min-h-0 flex-1 overflow-hidden rounded-xl">
            <Image
              src={photo}
              alt=""
              fill
              sizes="(min-width: 1536px) 280px, 20vw"
              className="object-cover transition-transform duration-300 group-hover:scale-105"
            />
          </span>
          <span
            className={cn(
              "block py-2.5 text-center font-daruma text-[22px] leading-none",
              active ? "text-white" : "text-dream-ink",
            )}
          >
            {label}
          </span>
        </>
      ) : (
        <span
          className={cn(
            "flex flex-1 items-center justify-center text-center font-daruma text-[24px] leading-none",
            active ? "text-white" : "text-dream-ink",
          )}
        >
          {label}
        </span>
      )}
    </Link>
  );
}

/* Category photos (the home page's "Ready to print" set), keyed by slug. A
   category without one (a new one added in Admin) shows its label only. */
const CATEGORY_PHOTOS: Record<string, string> = {
  shirts: "/shopbycategories/custom-printed-t-shirts-vancouver.jpg",
  hoodies: "/shopbycategories/custom-printed-hoodies-vancouver.jpeg",
  "hats-toques": "/shopbycategories/custom-embroidered-dad-caps-vancouver-v2.webp",
  totes: "/shopbycategories/custom-tote-bags-vancouver.webp",
};
