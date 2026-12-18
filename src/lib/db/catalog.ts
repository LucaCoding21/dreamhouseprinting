import "server-only";

import { cache } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { correctSearchTokens, searchStem, searchTokens } from "@/lib/searchTypos";
import { getProfile, isStaff } from "@/lib/auth";
import { withPricing } from "@/lib/pricing/recipeServer";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import type { CategoryRow, ProductRow, PricedProductRow, DecorationMethodRow } from "./rows";

/**
 * Catalog read layer for the storefront + designer. Reads through the anon/auth
 * server client, so RLS guarantees only ACTIVE products/categories surface to
 * the public, deactivating in Admin hides everything with no code change (§10.4).
 */

export interface ProductFilter {
  categorySlug?: string;
  search?: string;
  /** Substring matched against the stored S&S brand name (e.g. "Gildan"). */
  brand?: string;
  decorationMethodId?: string;
  /** Only products Julian marked as best sellers (the `is_featured` flag). */
  bestSellersOnly?: boolean;
  sort?: "newest" | "name" | "featured";
  limit?: number;
}

const LIST_COLUMNS =
  "id, name, brand, photos, colours, sizes, " +
  "lead_time_days, stock_status, is_featured, category_id, subcategory_id, allowed_decoration_method_ids";

/** Everything a visitor may read about a product (migration 0019). */
const PUBLIC_COLUMNS =
  "id, ss_style_id, ss_part_number, ss_style_name, ss_last_synced_at, brand, name, description, photos, " +
  "colours, sizes, category_id, subcategory_id, allowed_decoration_method_ids, lead_time_days, stock_status, " +
  "is_active, is_featured, created_at, updated_at";

/**
 * Work out customer prices. What Julian pays for a blank can't be read with a
 * visitor's key, so it is fetched here with the service role, used, and never
 * leaves the server: these rows are handed to client components.
 */
async function priced(rows: ProductRow[]): Promise<PricedProductRow[]> {
  if (rows.length === 0) return [];
  const service = createSupabaseServiceClient();
  const { data: costs } = service
    ? await service.from("products").select("id, wholesale_cost, pricing_rules").in("id", rows.map((r) => r.id))
    : { data: null };
  const byId = new Map((costs ?? []).map((c) => [c.id, c]));
  const withCosts = rows.map((r) => ({
    ...r,
    wholesale_cost: byId.get(r.id)?.wholesale_cost ?? null,
    pricing_rules: byId.get(r.id)?.pricing_rules ?? {},
  }));
  return (await withPricing(withCosts)).map((r) => ({ ...r, wholesale_cost: null, pricing_rules: {} }));
}

/** Cached per request: one page can ask several times (tiles, sidebar, search). */
export const getCategories = cache(async (): Promise<CategoryRow[]> => {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("categories")
    .select("*")
    .order("display_order", { ascending: true });
  return data ?? [];
});

/**
 * Ids of categories that have at least one live product, as its category or
 * subcategory. The shop sidebar, chips and nav menu hide subcategories that
 * aren't in here, so the catalog doesn't advertise empty shelves.
 */
export const getStockedCategoryIds = cache(async (): Promise<Set<string>> => {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("products").select("category_id, subcategory_id").eq("is_active", true);
  const ids = new Set<string>();
  for (const p of data ?? []) {
    if (p.category_id) ids.add(p.category_id);
    if (p.subcategory_id) ids.add(p.subcategory_id);
  }
  return ids;
});

/** Major categories (tiles + sidebar headers), in display order. */
export async function getMajorCategories(): Promise<CategoryRow[]> {
  const cats = await getCategories();
  return cats.filter((c) => c.is_major && !c.parent_id);
}

/**
 * What customers call things versus what the catalogue calls them. Keyed by the
 * STEMMED word, values are stemmed on use. Bidirectional by convention: if you
 * add a -> b, add b -> a, or searching one way will quietly stop working.
 */
const SEARCH_SYNONYMS: Record<string, string[]> = {
  bag: ["tote"],
  tote: ["bag"],
  hat: ["cap", "toque", "beanie", "headwear", "snapback", "trucker"],
  cap: ["hat", "headwear"],
  toque: ["hat", "beanie"],
  beanie: ["hat", "toque"],
  headwear: ["hat", "cap"],
  shirt: ["tee", "t-shirt"],
  tee: ["shirt", "t-shirt"],
  hoodie: ["hooded", "sweatshirt", "fleece", "pullover"],
  sweatshirt: ["hoodie", "crewneck", "fleece"],
  crewneck: ["sweatshirt", "crew"],
  jumper: ["sweatshirt", "hoodie"],
  sweater: ["sweatshirt", "crewneck"],
};

/**
 * Words a search is allowed to be corrected to: the garment words above, plus
 * whatever the live categories, product names and brands actually say.
 */
async function getSearchVocabulary(cats: CategoryRow[]): Promise<Set<string>> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("products").select("name, brand").eq("is_active", true);
  const text = [
    ...Object.entries(SEARCH_SYNONYMS).flatMap(([k, v]) => [k, ...v]),
    ...cats.map((c) => c.name),
    ...(data ?? []).flatMap((p) => [p.name ?? "", p.brand ?? ""]),
  ];
  return new Set(text.flatMap(searchTokens));
}

export async function getActiveProducts(filter: ProductFilter = {}): Promise<PricedProductRow[]> {
  const supabase = await createSupabaseServerClient();
  let q = supabase.from("products").select(LIST_COLUMNS).eq("is_active", true);

  if (filter.categorySlug) {
    const cat = await getCategoryBySlug(filter.categorySlug);
    if (cat) {
      // Match the category itself OR any of its child subcategories.
      const cats = await getCategories();
      const childIds = cats.filter((c) => c.parent_id === cat.id).map((c) => c.id);
      const ids = [cat.id, ...childIds];
      q = q.or(ids.map((id) => `category_id.eq.${id},subcategory_id.eq.${id}`).join(","));
    }
  }
  // Kept for the relevance pass below, which needs the same expanded words the
  // query was built from.
  let searchWords: string[] = [];
  let searchTerm = "";

  if (filter.search) {
    // "shirts" / "toques" / "hats" should find the CATEGORY, not just product
    // names, so the nav search behaves the way people type. Tokenize both
    // sides, stem (plural tolerance), expand through the synonym map, and
    // prefix-match; matching category ids join the name ilikes in one OR.
    // Commas/parens are stripped because they would break PostgREST or().
    let term = filter.search.trim().replace(/[,()]/g, " ").replace(/\s+/g, " ").trim();
    if (term) {
      const cats = await getCategories();
      const typed = searchTokens(term);
      const qTokens = correctSearchTokens(typed, await getSearchVocabulary(cats));
      // Only when a typo was fixed, search (and rank) on the corrected phrase.
      if (qTokens.join(" ") !== typed.join(" ")) term = qTokens.join(" ");
      searchTerm = term;
      // Every word the query could reasonably mean: "bags" -> bag, tote.
      const words = new Set<string>();
      for (const t of qTokens) {
        words.add(t);
        for (const syn of SEARCH_SYNONYMS[t] ?? []) words.add(searchStem(syn));
      }
      const catIds = cats
        .filter((c) => {
          const cTokens = c.name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(searchStem);
          return [...words].some((qt) =>
            cTokens.some(
              (ct) =>
                ct === qt ||
                // Two letters minimum, or the "t" of "t-shirt" pulls in toques.
                (qt.length >= 2 && ct.startsWith(qt)) ||
                // "t-shirt" tokenizes to [t, shirt]; let a longer query word
                // match a shorter category word too, but never on stubs.
                (qt.length >= 3 && qt.startsWith(ct) && ct.length >= 3),
            ),
          );
        })
        .map((c) => c.id);
      // Match names on the stemmed/expanded words as well as the raw phrase,
      // otherwise "bags" misses a product literally called "Tote Bag".
      const ors = [`name.ilike.%${term}%`];
      for (const w of words) if (w.length >= 3) ors.push(`name.ilike.%${w}%`);
      // Brands match on what was typed, not on its synonyms.
      for (const t of qTokens) if (t.length >= 3) ors.push(`brand.ilike.%${t}%`);
      for (const id of catIds) ors.push(`category_id.eq.${id}`, `subcategory_id.eq.${id}`);
      q = q.or(ors.join(","));
      searchWords = [...words];
    }
  }
  if (filter.brand) q = q.ilike("brand", `%${filter.brand}%`);
  if (filter.bestSellersOnly) q = q.eq("is_featured", true);
  if (filter.decorationMethodId) q = q.contains("allowed_decoration_method_ids", [filter.decorationMethodId]);

  if (filter.sort === "name") q = q.order("name", { ascending: true });
  else if (filter.sort === "featured") q = q.order("is_featured", { ascending: false }).order("name");
  else q = q.order("created_at", { ascending: false });

  // While searching, take more than asked for: the cut has to happen AFTER the
  // relevance pass, or the best match can be trimmed off by SQL first.
  if (filter.limit) q = q.limit(searchTerm ? Math.max(filter.limit * 6, 40) : filter.limit);

  const { data } = await q;
  const rows = (data ?? []) as unknown as ProductRow[];
  if (!searchTerm) return priced(rows);

  // Rank by how the name matches, not just THAT it matched. Without this a
  // search for "tee" led with hoodies, because ilike %shirt% happily matches
  // "Sweatshirt"; a whole-word hit has to outrank a mid-word one.
  const term = searchTerm.toLowerCase();
  // The top tier is a WORD-boundary hit, not any substring: "shirt" is inside
  // "Sweatshirt", so a plain includes() check handed hoodies the highest score
  // and buried the actual t-shirts.
  const atWordStart = new RegExp(
    `(?:^|[^a-z0-9])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`,
    "i",
  );
  const score = (p: ProductRow) => {
    const name = (p.name ?? "").toLowerCase();
    if (atWordStart.test(name)) return 4;
    const nameWords = name.split(/[^a-z0-9]+/).filter(Boolean).map(searchStem);
    if (searchWords.some((w) => nameWords.includes(w))) return 3;
    if (searchWords.some((w) => nameWords.some((nw) => nw.startsWith(w)))) return 2;
    return 1; // matched on category or brand, or mid-word only
  };
  const ranked = rows
    .map((p, i) => ({ p, s: score(p), i }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((r) => r.p);
  return priced(filter.limit ? ranked.slice(0, filter.limit) : ranked);
}

/** One featured pick per major category (the "Top 5" favourites row, §3.3.1). */
export async function getFeaturedByCategory(): Promise<{ category: CategoryRow; product: PricedProductRow }[]> {
  const supabase = await createSupabaseServerClient();
  const majors = await getMajorCategories();
  const out: { category: CategoryRow; product: PricedProductRow }[] = [];
  for (const cat of majors) {
    const { data } = await supabase
      .from("products")
      .select(LIST_COLUMNS)
      .eq("is_active", true)
      .or(`category_id.eq.${cat.id},subcategory_id.eq.${cat.id}`)
      .order("is_featured", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(1);
    const [product] = await priced((data ?? []) as unknown as ProductRow[]);
    if (product) out.push({ category: cat, product });
  }
  return out;
}

export async function getCategoryBySlug(slug: string): Promise<CategoryRow | null> {
  // From the per-request category list, not another round trip: the shop page
  // asks for it from generateMetadata, the grid and the product filter.
  return (await getCategories()).find((c) => c.slug === slug) ?? null;
}

/** Cached per request: the product page and its generateMetadata both ask. */
export const getProductById = cache(async (id: string): Promise<PricedProductRow | null> => {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("products").select(PUBLIC_COLUMNS).eq("id", id).maybeSingle();
  if (!data) return null;
  const [product] = await priced([data as unknown as ProductRow]);
  return product;
});

export async function getActiveDecorationMethods(): Promise<DecorationMethodRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("decoration_methods")
    .select("*")
    .eq("is_active", true)
    .order("display_order");
  return data ?? [];
}

/** Product + its print areas + the decoration methods it allows, everything the designer needs. */
export async function getProductForDesign(id: string) {
  const supabase = await createSupabaseServerClient();
  const product = await getProductById(id);
  if (!product) return null;
  // Staff may open the designer on an inactive product, so the admin's
  // draft preview ("Preview in shop") can click through the whole flow.
  // RLS already scopes inactive rows (product + print areas) to staff.
  if (!product.is_active && !isStaff(await getProfile())) return null;

  const [{ data: printAreas }, methods] = await Promise.all([
    supabase.from("print_areas").select("*").eq("product_id", id).order("display_order"),
    getActiveDecorationMethods(),
  ]);

  const allowed = (product.allowed_decoration_method_ids ?? []) as string[];
  const allowedMethods = methods.filter((m) => allowed.includes(m.id));

  return { product, printAreas: printAreas ?? [], decorationMethods: allowedMethods };
}
