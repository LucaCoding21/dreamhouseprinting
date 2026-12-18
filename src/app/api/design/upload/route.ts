import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireSupabaseServiceClient } from "@/lib/supabase/service";
import { getOrCreateGuestToken } from "@/lib/guest";
import { getProfile, hasPermission } from "@/lib/auth";
import { rateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Mints signed upload URLs so the browser pushes design mockups + source artwork
// straight to Storage (bypassing serverless body limits). Open to logged-in
// customers (scoped under their user id) and guests (scoped under a cookie
// token, minted here so guest checkout can stage uploads before the design is
// saved).

const MAX_FILE_SIZE = 50 * 1024 * 1024;
// Buckets any caller may stage into. `proofs` is staff-only (added below), it
// holds Julian's proof images and guests/customers must never mint into it.
const CUSTOMER_BUCKETS = ["designs", "artwork"];
// Generous per-identity cap so abuse can't churn signed URLs; see rateLimit.ts.
const MINT_LIMIT = 40;
const MINT_WINDOW_MS = 10 * 60 * 1000;

function sanitize(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "file";
}

export async function POST(request: Request) {
  const supa = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supa.auth.getUser();
  // Logged-in customers scope under their user id; guests under their cookie
  // token (created here on first upload, guest checkout uploads before saving).
  const ownerPrefix = user ? user.id : `guest/${await getOrCreateGuestToken()}`;

  if (!rateLimit(`design-upload:${ownerPrefix}`, MINT_LIMIT, MINT_WINDOW_MS)) {
    return NextResponse.json(
      { error: "Too many uploads in a short time. Please wait a few minutes and try again." },
      { status: 429 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Bad JSON" }, { status: 400 });
  }

  const files = (body as { files?: unknown })?.files;
  if (!Array.isArray(files) || files.length === 0 || files.length > 30) {
    return NextResponse.json({ error: "Bad file list" }, { status: 400 });
  }

  // Staff (proofs.manage) may also stage into the proofs bucket; everyone else
  // is limited to designs + artwork. The profile lookup only runs when a proof
  // is actually being staged, so customers saving a design skip it.
  const wantsProofs = files.some((f) => (f as { bucket?: unknown })?.bucket === "proofs");
  const canProofs = user && wantsProofs ? hasPermission(await getProfile(), "proofs.manage") : false;
  const allowedBuckets = new Set(canProofs ? [...CUSTOMER_BUCKETS, "proofs"] : CUSTOMER_BUCKETS);

  const service = requireSupabaseServiceClient();
  const batch = crypto.randomUUID();
  // Check every file first, then mint all the URLs at once: one at a time,
  // a three-file design waited on three Storage round trips in a row.
  const planned: { id: string; bucket: string; path: string }[] = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i] as { id?: string; bucket?: string; name?: string; size?: number; kind?: string };
    const bucket = String(f.bucket ?? "");
    if (!allowedBuckets.has(bucket)) {
      // Distinguish "not permitted" (proofs without staff rights) from a genuinely
      // unknown bucket so the caller gets an accurate status.
      const status = bucket === "proofs" ? 403 : 400;
      return NextResponse.json({ error: `Bad bucket: ${bucket}` }, { status });
    }
    if ((f.size ?? 0) > MAX_FILE_SIZE) {
      return NextResponse.json({ error: `"${f.name}" exceeds the size limit.` }, { status: 413 });
    }
    const kind = sanitize(f.kind ?? "file");
    const path = `${ownerPrefix}/${batch}/${kind}/${i}-${sanitize(f.name ?? "file")}`;
    planned.push({ id: String(f.id ?? i), bucket, path });
  }

  const minted = await Promise.all(
    planned.map(async (p) => {
      const { data, error } = await service.storage.from(p.bucket).createSignedUploadUrl(p.path);
      return error || !data ? null : { ...p, token: data.token };
    })
  );
  if (minted.some((m) => !m)) {
    return NextResponse.json({ error: "Could not prepare upload." }, { status: 500 });
  }
  const uploads = minted as { id: string; bucket: string; path: string; token: string }[];

  return NextResponse.json({ uploads });
}
