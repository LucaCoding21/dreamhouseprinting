import { notFound } from "next/navigation";
import Link from "next/link";
import { preload } from "react-dom";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";
import { ssLargeImage } from "@/lib/ss/images";
import { getProductForDesign } from "@/lib/db/catalog";
import { getUser } from "@/lib/auth";
import { getGuestToken } from "@/lib/guest";
import { claimGuestRecords } from "@/lib/claim";
import { requireSupabaseServiceClient } from "@/lib/supabase/service";
import { enabledColours } from "@/lib/productImage";
import { loadStandardWindow } from "@/lib/orders/turnaroundServer";
import { DesignerClient, type InitialDesign } from "./DesignerClient";
import type { ProductColourJson, ProductSizeJson, PrintAreaPositionJson } from "@/lib/db/rows";

export const metadata = { title: "Design | Dreamhouse Printing" };

interface DesignColourway {
  colourName: string;
  sizeQuantities?: Record<string, number>;
}

/**
 * Load a saved design for editing, scoped to its owner (the logged-in customer
 * or the guest browser by cookie). Returns null if it isn't found, isn't owned
 * by this visitor, or belongs to a different product, in those cases the
 * designer just opens fresh rather than leaking someone else's work.
 */
async function loadInitialDesign(
  designId: string,
  productId: string,
  userId: string | null,
): Promise<InitialDesign | null> {
  const service = requireSupabaseServiceClient();
  let q = service
    .from("designs")
    .select(
      "id, product_id, name, lead_email, colour, size_quantities, colorways, decoration_method_id, scene_definition, price_snapshot"
    )
    .eq("id", designId);

  if (userId) {
    q = q.eq("customer_id", userId);
  } else {
    const token = await getGuestToken();
    if (!token) return null;
    q = q.eq("guest_token", token);
  }

  const { data } = await q.maybeSingle();
  if (!data || data.product_id !== productId) return null;

  const colour = (data.colour ?? {}) as { name?: string };
  const colorways = (data.colorways ?? []) as unknown as DesignColourway[];
  // The customer's note lives in the price snapshot, so reopening a saved
  // design brings it back instead of silently dropping it on the next save.
  // Rush is NOT read back here: it is asked for at checkout now.
  const snap = (data.price_snapshot ?? {}) as { customerNote?: string | null };
  return {
    designId: data.id,
    name: data.name ?? null,
    leadEmail: data.lead_email ?? null,
    colourName: colour.name ?? null,
    methodId: data.decoration_method_id ?? null,
    primarySizeQty: (data.size_quantities ?? {}) as Record<string, number>,
    // The first colourway mirrors the primary colour/sizes; the rest are extras.
    extraColorways: colorways.slice(1).map((c) => ({
      colourName: c.colourName,
      sizeQty: c.sizeQuantities ?? {},
    })),
    scenes: (data.scene_definition ?? {}) as Record<string, object>,
    customerNote: typeof snap.customerNote === "string" ? snap.customerNote : null,
  };
}

export default async function DesignPage({
  params,
  searchParams,
}: {
  params: Promise<{ productId: string }>;
  searchParams: Promise<{ quote?: string; design?: string; colour?: string; step?: string }>;
}) {
  const { productId } = await params;
  const { quote, colour, design, step } = await searchParams;
  const loaded = await getProductForDesign(productId);
  if (!loaded) notFound();

  const { product, printAreas, decorationMethods } = loaded;

  // A product with no print areas can't be designed (nowhere to place art).
  if (printAreas.length === 0) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-dream-bg px-4 text-center">
        <h1 className="font-display text-2xl font-bold text-dream-ink">{product.name} isn’t set up for the designer yet</h1>
        <p className="mt-2 max-w-md text-dream-muted">
          This product is available by quote. Request a quote and we’ll help you lay out your design.
        </p>
        <Link href="/shop" className="mt-6 rounded-lg bg-dream-purple px-5 py-2.5 font-medium text-white">
          Back to shop
        </Link>
      </main>
    );
  }

  // Julian can't buy the blank right now, so don't let anyone spend ten minutes
  // on a design that can't be ordered. checkout refuses it too.
  if (product.stock_status === "out_of_stock") {
    return (
      <div className="flex min-h-dvh flex-col bg-dream-paper text-dream-ink">
        <SiteNav />
        <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center px-4 py-20 text-center">
          <h1 className="font-display text-2xl font-extrabold sm:text-3xl">{product.name} is out of stock</h1>
          <p className="mt-3 max-w-md text-dream-muted">
            Our supplier has run out for now. Pick a similar style, or get a quick quote and we&rsquo;ll find one.
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <Link
              href="/shop"
              className="rough-pill rough-pill-filled inline-flex items-center justify-center px-8 py-3.5 font-display text-base font-bold text-white transition-transform hover:-translate-y-0.5"
            >
              Shop other styles
            </Link>
            <Link
              href="/#quick-quote"
              className="rough-pill rough-pill-outline inline-flex items-center justify-center px-8 py-3.5 font-display text-base font-bold text-dream-purple transition-transform hover:-translate-y-0.5"
            >
              Get a quick quote
            </Link>
          </div>
        </main>
        <SiteFooter />
      </div>
    );
  }

  const user = await getUser();
  const colours = enabledColours(product) as ProductColourJson[];
  const allSizes = (product.sizes ?? []) as unknown as (ProductSizeJson & { enabled?: boolean })[];
  const sizes = allSizes.filter((s) => s.enabled !== false);

  // A guest who saved, then signed in or signed up, lands here with ?design=.
  // Claim this browser's guest drafts first so the owner lookup below finds it
  // (sign-in already claims, but sign-up only does once the email is confirmed).
  // The email match is skipped for an unconfirmed address (hijack guard).
  if (design && user) {
    await claimGuestRecords(user.id, user.email_confirmed_at ? (user.email ?? "") : "");
  }
  const [initialDesign, standardTurnaround] = await Promise.all([
    design ? loadInitialDesign(design, product.id, user?.id ?? null) : null,
    // The shop-wide ready window, so the review screen promises what the order page will.
    loadStandardWindow(requireSupabaseServiceClient()),
  ]);

  // Start the garment photos with the HTML instead of after the designer's
  // script loads (the canvas fetches the same large, CORS-mode URLs, so the
  // browser reuses these). On a phone that was most of the wait.
  const startColour =
    colours.find((c) => c.name === (initialDesign?.colourName ?? colour)) ?? colours[0];
  const views = new Set(printAreas.map((p) => (p.view === "back" ? "back" : /sleeve/.test(p.view) ? null : "front")));
  for (const url of [
    views.has("front") ? startColour?.images?.front : null,
    views.has("back") ? (startColour?.images?.back ?? startColour?.images?.front) : null,
  ]) {
    if (url) preload(ssLargeImage(url), { as: "image", crossOrigin: "anonymous", fetchPriority: "high" });
  }

  return (
    <DesignerClient
      productId={product.id}
      productName={product.name}
      brand={product.brand}
      description={product.description}
      stockStatus={product.stock_status}
      pricing={product.pricing}
      standardTurnaround={standardTurnaround}
      colours={colours}
      sizes={sizes.map((s) => ({ name: s.name, inStock: s.inStock }))}
      printAreas={printAreas.map((p) => ({
        id: p.id,
        name: p.name,
        view: p.view,
        position: p.position as unknown as PrintAreaPositionJson,
        maxWidthIn: p.max_width_in,
        maxHeightIn: p.max_height_in,
      }))}
      methods={decorationMethods.map((m) => ({
        id: m.id,
        name: m.name,
        slug: m.slug,
      }))}
      isLoggedIn={!!user}
      accountEmail={user?.email ?? null}
      startAsQuote={quote === "1"}
      initialColourName={colour && colours.some((c) => c.name === colour) ? colour : undefined}
      initialDesign={initialDesign}
      startAtReview={step === "review" && !!initialDesign}
    />
  );
}
