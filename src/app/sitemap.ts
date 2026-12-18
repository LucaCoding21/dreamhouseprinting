import type { MetadataRoute } from "next";
import { createSupabaseServiceClient } from "@/lib/supabase/service";

const SITE_URL = "https://www.dreamhouseprinting.com";

/** Rebuilt hourly so newly live products and categories get listed. */
export const revalidate = 3600;

/** The shop's live category and product pages. Empty when the DB isn't reachable. */
async function shopEntries(now: Date): Promise<MetadataRoute.Sitemap> {
  const service = createSupabaseServiceClient();
  if (!service) return [];
  const [products, categories] = await Promise.all([
    service.from("products").select("id, updated_at, category_id, subcategory_id").eq("is_active", true),
    service.from("categories").select("id, slug"),
  ]);
  const live = products.data ?? [];
  const stocked = new Set(live.flatMap((p) => [p.category_id, p.subcategory_id]).filter(Boolean));
  return [
    ...(categories.data ?? [])
      .filter((c) => stocked.has(c.id))
      .map((c) => ({
        url: `${SITE_URL}/shop?category=${encodeURIComponent(c.slug)}`,
        lastModified: now,
        changeFrequency: "weekly" as const,
        priority: 0.7,
      })),
    ...live.map((p) => ({
      url: `${SITE_URL}/shop/${p.id}`,
      lastModified: new Date(p.updated_at),
      changeFrequency: "weekly" as const,
      priority: 0.6,
    })),
  ];
}

type SitemapEntry = MetadataRoute.Sitemap[number] & {
  images?: string[];
};

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();

  const entries: SitemapEntry[] = [
    {
      url: `${SITE_URL}/`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 1.0,
      images: [`${SITE_URL}/homepage_assets/custom-apparel-vancouver-v3.webp`],
    },
    {
      url: `${SITE_URL}/services`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.9,
      images: [
        `${SITE_URL}/custom-screen-printed-tshirts-vancouver.webp`,
        `${SITE_URL}/screen-printing-vancouver.webp`,
        `${SITE_URL}/custom-embroidery-vancouver.webp`,
        `${SITE_URL}/dtg-printing-vancouver.webp`,
      ],
    },
    {
      url: `${SITE_URL}/about`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.6,
      images: [`${SITE_URL}/dreamhouse-screen-print-shop-vancouver.webp`],
    },
    {
      url: `${SITE_URL}/contact`,
      lastModified: now,
      changeFrequency: "yearly",
      priority: 0.6,
    },
    {
      url: `${SITE_URL}/shop`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${SITE_URL}/how-to-order`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: `${SITE_URL}/brands`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.5,
    },
  ];

  return [...entries, ...(await shopEntries(now))];
}
