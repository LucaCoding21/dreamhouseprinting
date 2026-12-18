import React from "react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import IntentLink from "@/components/IntentLink";
import {
  getCategories,
  getMajorCategories,
  getActiveProducts,
  getCategoryBySlug,
  getStockedCategoryIds,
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
import { byShopPrice, SHOP_REFERENCE_QTY } from "@/lib/pricing/quote";
import { cn } from "@/lib/cn";
import { pageMetadata } from "@/lib/seo";

/** Price sorts compare the cards at their default quantity (ShopQuantity). */
const SORT_QTY = SHOP_REFERENCE_QTY;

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

const SHOP_DESCRIPTION =
  "Custom shirts, hoodies, hats and totes, printed and embroidered in Vancouver. Pick a blank, add your art, see your price and approve a free proof.";

/**
 * Each category is its own canonical page (it's what people search for:
 * "custom hoodies Vancouver"). Search results and sorts point back at their
 * category or /shop, and search pages stay out of the index.
 */
export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<ShopSearchParams>;
}): Promise<Metadata> {
  const { category, search } = await searchParams;
  const cat = category ? await getCategoryBySlug(category) : null;
  const meta = cat
    ? pageMetadata({
        title: `Custom ${cat.name} | Dreamhouse Printing`,
        description: `Custom ${cat.name.toLowerCase()}, printed and embroidered in Vancouver. Pick a blank, add your art, see your price and approve a free proof.`,
        path: `/shop?category=${encodeURIComponent(cat.slug)}`,
      })
    : pageMetadata({ title: "Shop Custom Apparel | Dreamhouse Printing", description: SHOP_DESCRIPTION, path: "/shop" });
  return search ? { ...meta, robots: { index: false, follow: true } } : meta;
}

export default async function ShopPage({
  searchParams,
}: {
  searchParams: Promise<ShopSearchParams>;
}) {
  const { category, search, brand, sort, collection } = await searchParams;
  const bestSellers = collection === BEST_SELLERS;
  const filtered = Boolean(category || search || brand || bestSellers);

  const [allCategories, majors, stocked] = await Promise.all([
    getCategories(),
    getMajorCategories(),
    getStockedCategoryIds(),
  ]);
  // Subcategories with nothing live in them stay hidden (unless it's the one
  // being viewed), so the sidebar and chips don't advertise empty shelves.
  const categories = allCategories.filter(
    (c) => !c.parent_id || stocked.has(c.id) || c.slug === category,
  );

  // The major category in play: either selected directly, or the parent of a
  // selected subcategory. Its tile/chip stays lit while a child is picked, and
  // phones offer its children as a second chip row.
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
      {/* ---- Hero: title + search on lavender, photo tiles on the seam ----
          From lg the band stops 4.5rem above the section's bottom edge, so the
          category tiles sit half on lavender and half on the page ground
          whatever height they end up. Phones get no band at all: the hero
          sits on the same ground as the catalog so products start higher. */}
      <section
        className={cn(
          "relative bg-dream-paper sm:bg-dream-lavender-soft",
          "lg:bg-[linear-gradient(to_bottom,var(--color-dream-lavender-soft)_calc(100%_-_4.5rem),var(--color-dream-paper)_calc(100%_-_4.5rem))]",
        )}
      >
        <div className="mx-auto max-w-[96rem] px-4 pb-4 pt-8 sm:px-6 sm:pb-10 sm:pt-12 lg:pb-0 lg:pt-10">
          <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-10">
            <div>
              <h1 className="relative inline-block font-display text-[24px] font-extrabold leading-[0.95] tracking-tight text-dream-ink sm:text-4xl xl:text-5xl">
                Shop Custom Apparel
                <Image
                  src="/sticker-sparkles.png"
                  alt=""
                  aria-hidden
                  width={500}
                  height={500}
                  className="pointer-events-none absolute -right-16 -top-7 hidden h-auto w-16 rotate-12 select-none sm:block"
                />
              </h1>
              {/* Phones skip the subtitle: two lines of the fold for copy the
                  shopper does not need before browsing. */}
              <p className="mt-3 hidden max-w-md text-[15px] leading-relaxed text-dream-ink-soft sm:block">
                Pick a blank, customize it in our designer, and get a free proof before we print.
              </p>
            </div>
            <div className="flex w-full items-center gap-1.5 lg:w-auto lg:gap-2.5">
              <ShopSearch />
              <SortSelect value={sort ?? "featured"} />
            </div>
          </header>

          {/* Desktop category nav. Below lg it is the chip row in the body. */}
          <div className="mt-8 hidden lg:block">
            <CategoryTiles
              majors={majors}
              activeSlug={category}
              activeMajorSlug={activeMajorSlug}
              bestSellersActive={bestSellers}
            />
          </div>
        </div>
      </section>

      {/* ---- Body: sidebar + grid ---- */}
      <div className="mx-auto mt-2 max-w-[96rem] px-4 sm:mt-6 sm:px-6 lg:mt-10">
        <div className="flex flex-col gap-6 lg:flex-row lg:gap-12">
          {/* The full category tree is a desktop pattern. On a phone it dumped
              ~800px of links above the first product, so below lg it gives way
              to the chip row inside the grid column. */}
          <aside className="hidden lg:block lg:w-56 lg:shrink-0">
            <div className="lg:sticky lg:top-6">
              <ShopSidebar categories={categories} activeSlug={category} bestSellersActive={bestSellers} />
            </div>
          </aside>

          <section className="min-w-0 flex-1">
            <CategoryChips
              majors={majors}
              subs={subs}
              activeSlug={category}
              activeMajorSlug={activeMajorSlug}
              bestSellersActive={bestSellers}
            />

            <div className="mt-6 lg:mt-0">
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
  const products =
    sort === "price-asc"
      ? [...fetched].sort(byShopPrice("asc", SORT_QTY))
      : sort === "price-desc"
        ? [...fetched].sort(byShopPrice("desc", SORT_QTY))
        : fetched;

  return (
    <div>
      <ResultsHeader heading="All products" count={products.length} />
      {products.length === 0 ? (
        <ShopEmpty
          title="No products here yet"
          body="You can still order. Send a quick quote for tees, hoodies, hats or bags and we'll get back to you with a price."
        />
      ) : (
        <ProductGrid>
          {products.map((p) => (
            <ProductCard key={p.id} product={p} featured={p.is_featured} />
          ))}
        </ProductGrid>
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
      <ResultsHeader heading={heading} count={products.length} />

      {products.length > 0 ? (
        <ProductGrid>
          {products.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </ProductGrid>
      ) : search ? (
        <ShopEmpty
          title={`No matches for “${search}”`}
          body="Try a broader word, like tee or hoodie. Or send a quick quote with what you need and we'll get back to you with a price."
          showBrowseAll
        />
      ) : (
        <ShopEmpty
          title={`Nothing in ${cat?.name ?? (bestSellers ? "Best Sellers" : "this category")} yet`}
          body="You can still order them. Send a quick quote with what you need and we'll get back to you with a price."
          showBrowseAll
        />
      )}
    </div>
  );
}

/* --------------------------- Grid building blocks ------------------------ */

function ResultsHeader({ heading, count }: { heading: string; count: number }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="flex min-w-0 items-baseline gap-2.5">
        <h2 className="truncate font-display text-[20px] font-bold text-dream-ink sm:text-2xl">
          {heading}
        </h2>
        <span className="shrink-0 text-[14px] text-dream-muted">
          {count} {count === 1 ? "product" : "products"}
        </span>
      </div>
      {/* Repricing an empty grid does nothing, so the control waits for cards. */}
      {count > 0 && <ShopQtyControl />}
    </div>
  );
}

function ProductGrid({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4 xl:gap-5">
      {children}
    </div>
  );
}

/* An empty shelf still has a way forward: anything in the catalog (and plenty
   that isn't) can be priced through the home page quick quote. */
function ShopEmpty({
  title,
  body,
  showBrowseAll,
}: {
  title: string;
  body: string;
  /** Offer the way back to the full catalog (filtered views only). */
  showBrowseAll?: boolean;
}) {
  return (
    <div className="flex flex-col items-center gap-6 rounded-3xl bg-white px-6 py-10 text-center sm:flex-row sm:gap-10 sm:px-10 sm:py-12 sm:text-left lg:px-14">
      <div className="flex h-32 w-32 shrink-0 items-center justify-center rounded-full bg-dream-lavender-mist sm:h-40 sm:w-40">
        <Image
          src="/how-it-works/3dog.png"
          alt=""
          aria-hidden
          width={456}
          height={456}
          className="h-auto w-24 sm:w-32"
        />
      </div>
      <div className="max-w-lg">
        <h3 className="font-display text-[20px] font-bold leading-tight text-dream-ink sm:text-2xl">
          {title}
        </h3>
        <p className="mt-2 text-[14px] leading-relaxed text-dream-ink-soft sm:text-[15px]">
          {body}
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-3 sm:justify-start">
          <Link
            href="/#quick-quote"
            className="rough-pill rough-pill-filled inline-flex items-center justify-center whitespace-nowrap px-6 py-3 font-display text-[15px] font-bold text-white hover:-translate-y-0.5"
          >
            Get a quick quote
          </Link>
          {showBrowseAll && (
            <Link
              href="/shop"
              className="font-display text-[14px] font-semibold text-dream-purple underline-offset-4 hover:underline sm:text-[15px]"
            >
              Browse all products
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------------------------- Category chips ----------------------------- */

/* Mobile category nav. Replaces the sidebar tree + tile row, which together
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
  /** Slug of the major in play, whether it or one of its children is selected. */
  activeMajorSlug?: string;
  bestSellersActive: boolean;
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
    <IntentLink
      scroll={false}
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
    </IntentLink>
  );
}

/* ----------------------------- Category tiles ---------------------------- */
/* The same photo cards as the home page's "Ready to print" section (rough    */
/* white card, photo, Darumadrop label, yellow scribble), so the shop reads   */
/* as the next step from the home page rather than a separate app. The        */
/* selected tile turns purple.                                                */

function CategoryTiles({
  majors,
  activeSlug,
  activeMajorSlug,
  bestSellersActive,
}: {
  majors: CategoryRow[];
  activeSlug?: string;
  activeMajorSlug?: string;
  bestSellersActive: boolean;
}) {
  const all = !activeSlug && !bestSellersActive;
  return (
    <nav aria-label="Shop by category" className="flex flex-wrap gap-3 xl:gap-4">
      <Tile href="/shop" label="All Products" slug="all" active={all} current={all} />
      {majors.map((cat) => (
        <Tile
          key={cat.id}
          href={`/shop?category=${cat.slug}`}
          label={cat.name}
          slug={cat.slug}
          active={activeMajorSlug === cat.slug}
          current={activeSlug === cat.slug}
        />
      ))}
    </nav>
  );
}

function Tile({
  href,
  label,
  slug,
  active,
  current,
}: {
  href: string;
  label: string;
  slug: string;
  /** Lit: this category or one of its subcategories is selected. */
  active: boolean;
  /** Exactly this category is the page being shown. */
  current: boolean;
}) {
  // "All Products" is a word, not a picture: same size as the photo tiles,
  // with the label centred in the full height.
  const bare = slug === "all";
  return (
    <IntentLink
      scroll={false}
      href={href}
      aria-current={current ? "page" : undefined}
      className={cn(
        "group rough-card flex flex-col gap-1.5 p-1.5 pb-2 transition-transform duration-200 hover:-translate-y-1",
        "min-w-[10.5rem] flex-1",
        bare && "justify-center",
        active && "rough-card-active",
      )}
    >
      {!bare && (
        <span className="relative block aspect-[16/9] w-full overflow-hidden rounded-xl bg-white">
          <TileArt slug={slug} active={active} />
        </span>
      )}
      <span className="flex flex-col items-center">
        <span
          className={cn(
            "font-daruma leading-tight",
            bare ? "text-[24px]" : "text-[22px]",
            active ? "text-white" : "text-dream-ink",
          )}
        >
          {label}
        </span>
        <TileScribble active={active} />
      </span>
    </IntentLink>
  );
}

/* Category photos (the home page's set), keyed by category slug. A category
   without one falls back to its outline icon on lavender. */
const CATEGORY_PHOTOS: Record<string, { src: string; position?: string }> = {
  shirts: { src: "/shopbycategories/custom-printed-t-shirts-vancouver.jpg" },
  hoodies: { src: "/shopbycategories/custom-printed-hoodies-vancouver.jpeg", position: "50% 30%" },
  "hats-toques": { src: "/shopbycategories/custom-embroidered-dad-caps-vancouver-v2.webp" },
  totes: { src: "/shopbycategories/custom-tote-bags-vancouver.webp", position: "50% 62%" },
};

/* Icon fallback assets in public/shop-icons, keyed by category slug. */
const CATEGORY_ICON_FILES: Record<string, string> = {
  all: "all",
  shirts: "shirts",
  hoodies: "hoodie",
  "hats-toques": "hat",
  totes: "bag",
};

const TILE_SIZES = "(min-width: 1536px) 290px, 20vw";

function TileArt({ slug, active }: { slug: string; active: boolean }) {
  const photo = CATEGORY_PHOTOS[slug];
  if (photo) {
    return (
      <Image
        src={photo.src}
        alt=""
        fill
        sizes={TILE_SIZES}
        className="object-cover transition-transform duration-300 ease-out group-hover:scale-105"
        style={{ objectPosition: photo.position }}
      />
    );
  }

  const icon = CATEGORY_ICON_FILES[slug] ?? CATEGORY_ICON_FILES.all;
  return (
    <span className="flex h-full w-full items-center justify-center bg-dream-lavender-mist">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`/shop-icons/${icon}-${active ? "active" : "inactive"}.svg`}
        alt=""
        aria-hidden
        className="h-12 w-12 object-contain"
      />
    </span>
  );
}

/* Yellow hand-drawn underline. Boils through three frames on hover (the home
   page cards do the same, via .scribble-frame in globals.css); the selected
   tile holds the first frame still. */
const SCRIBBLE_PATHS = [
  "M1 4 C 10 1, 20 5, 30 3 S 50 1, 59 4",
  "M1 3 C 12 5, 22 1, 32 4 S 48 2, 59 3",
  "M1 4 C 9 2, 22 4, 30 2 S 52 5, 59 4",
];

function TileScribble({ active }: { active: boolean }) {
  return (
    <span aria-hidden className="relative mt-0.5 block h-[6px] w-14">
      {active ? (
        <ScribblePath d={SCRIBBLE_PATHS[0]} className="absolute inset-0 h-full w-full" />
      ) : (
        SCRIBBLE_PATHS.map((d, i) => (
          <ScribblePath
            key={i}
            d={d}
            className={`scribble-frame scribble-frame-${i + 1} absolute inset-0 h-full w-full`}
          />
        ))
      )}
    </span>
  );
}

function ScribblePath({ d, className }: { d: string; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 60 6" fill="none">
      <path d={d} stroke="var(--color-dream-sun)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
