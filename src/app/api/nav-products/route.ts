import { NextResponse } from "next/server";
import { getCategories } from "@/lib/db/catalog";

/**
 * Data for the nav's Products dropdown: the same category tree the /shop
 * sidebar shows (major categories, each with its subcategories, in admin
 * display order), so the two never disagree. Categories added or reordered
 * in Admin show up here with no code change.
 */
export const runtime = "nodejs";

export type NavMenuCategory = {
  name: string;
  slug: string;
  subs: { name: string; slug: string }[];
};

export async function GET() {
  const cats = await getCategories();
  const byOrder = <T extends { display_order: number }>(a: T, b: T) => a.display_order - b.display_order;

  const menu: NavMenuCategory[] = cats
    .filter((c) => c.is_major && !c.parent_id)
    .sort(byOrder)
    .map((main) => ({
      name: main.name,
      slug: main.slug,
      subs: cats
        .filter((c) => c.parent_id === main.id)
        .sort(byOrder)
        .map((s) => ({ name: s.name, slug: s.slug })),
    }));

  return NextResponse.json({ categories: menu });
}
