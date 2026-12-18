"use client";

import type { PriceChargeDraft } from "@/lib/orders/priceBreakdown";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/use-toast";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { ProductPricing } from "@/lib/pricing/recipe";
import { SHOP_TIME_ZONE, isIsoDate, type StandardWindow } from "@/lib/orders/turnaround";
import { uploadProofsAction } from "../actions";
import type { DecorationSpot } from "../actions";
import type { LineProductionStatus } from "@/lib/lineProduction";
import type {
  OrderRow,
  LineItemRow,
  DesignRow,
  ProofRow,
  OrderActivityRow,
  ProfileRow,
  OrderStatus,
  ProductColourJson,
} from "@/lib/db/rows";

export interface OrderProduct {
  id: string;
  name: string;
  brand: string | null;
  ss_style_name: string | null;
  ss_style_id: string | null;
  /** Per-colour S&S blank images, for pulling the exact blank garment per line. */
  colours: ProductColourJson[] | null;
  /** Customer prices, the source for line repricing. Null = no price. */
  pricing: ProductPricing | null;
  /** The product's own size run (S&S names), e.g. ["One Size"] for a tote. */
  sizes?: string[];
  /** Print areas with per-garment-size limits, the artist's reference when a
   *  run spans sizes (Youth/XS prints smaller than 3XL). */
  printAreas?: { name: string; sizeLimits: { label: string; maxWidthIn: number; maxHeightIn: number }[] }[];
}

export interface Detail {
  order: OrderRow;
  customer: Pick<ProfileRow, "id" | "name" | "email" | "phone"> | null;
  lineItems: LineItemRow[];
  designs: DesignRow[];
  products: OrderProduct[];
  proofs: ProofRow[];
  activity: OrderActivityRow[];
  /** The shop's standard ready window in business days. */
  standardWindow: StandardWindow;
}

export interface Can {
  edit: boolean;
  pricing: boolean;
  proofs: boolean;
}

export interface Note {
  at: string;
  actor: string;
  text: string;
}

export interface StoredAddress {
  name?: string;
  company?: string | null;
  phone?: string;
  street?: string;
  /** Apt / suite / unit, optional. */
  unit?: string;
  city?: string;
  prov?: string;
  postal?: string;
}

export interface ItemState {
  id: string;
  productName: string;
  sizes: [string, number][];
  unitPrice: string;
  spots: DecorationSpot[];
  bagging: boolean;
  sewnTags: boolean;
  priceConfirmed: boolean;
  productionStatus: LineProductionStatus;
  customerNotes: string;
  productionNotes: string;
  internalNotes: string;
  shippingNotes: string;
  /** Blanks for this line are in hand (ordered and received). */
  fulfilled: boolean;
  /** Where the blanks are coming from; "" until Julian picks one. */
  supplier: string;
  /** Stale-price nudge from a product swap; null once applied or dismissed. */
  priceSuggestion: { unit: number; qty: number } | null;
  /**
   * The unit price on this line was just recomputed from the product's prices
   * after a pricing-relevant edit (sizes, colours, prints). Display-only, so the
   * admin can see the number is suggested; typing over the price clears it.
   */
  autoPrice?: { unit: number; qty: number } | null;
  /** Custom lines: the charges the unit price is built from. Empty = typed by hand. */
  priceCharges: PriceChargeDraft[];
}

export { SIZE_ORDER, sizeRank } from "./sizeRank";

/** Blank suppliers Julian buys from. Stored as the plain label on the line. */
export const SUPPLIER_OPTIONS = ["S&S Activewear", "SanMar", "Alphabroder", "Stormtech", "Other"];

export const PROVINCES = ["AB", "BC", "MB", "NB", "NL", "NS", "NT", "NU", "ON", "PE", "QC", "SK", "YT"];

/** Tiny uppercase field label, matching the wireframe. */
// Sentence case at normal weight. The bold small-caps version made every
// card read as a form (Julian: "i hate how the labels are bolded").
export const LBL = "text-xs font-medium text-dream-muted";

export function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// Shop time, not the device's: the server render and the browser then agree,
// and a phone travelling out of province still reads Vancouver days.
export function fmtWhen(iso: string): string {
  return new Date(iso).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short", timeZone: SHOP_TIME_ZONE });
}

/**
 * A day, from a timestamp or a date-only column (due_date). Date-only strings
 * parse as UTC midnight, which is the evening before in Vancouver, so they are
 * formatted in UTC to keep the calendar date they name.
 */
export function fmtDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA", {
    dateStyle: "medium",
    timeZone: isIsoDate(iso) ? "UTC" : SHOP_TIME_ZONE,
  });
}

export function relativeTime(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  if (days < 7) return `${days}d ago`;
  if (days < 30) return `${Math.round(days / 7)}w ago`;
  return `${Math.round(days / 30)}mo ago`;
}

export const itemQty = (it: ItemState) => it.sizes.reduce((a, [, q]) => a + (q > 0 ? q : 0), 0);

/**
 * What does this order need from Julian right now? Drives the command header's
 * one big hero action. The component maps each kind to buttons/dialogs.
 */
export type NextActionKind =
  | "mark-received" // draft
  | "upload-proof" // submitted | in_review
  | "awaiting-approval" // proof_ready
  | "upload-new-proof" // changes_requested
  | "verify-etransfer" // customer reported an e-transfer; Julian checks the bank and confirms
  | "approved-invoice" // approved, unpaid, customer self-serves payment; link email is optional
  | "start-production" // approved (already invoiced/paid)
  | "mark-shipped" // in_production | quality_check, ship
  | "ready-for-pickup" // in_production | quality_check, pickup
  | "complete" // shipped | ready_for_pickup
  | "completed" // completed
  | "on-hold" // on_hold
  | "cancelled" // cancelled
  | "none";

export function nextAction(order: OrderRow): NextActionKind {
  switch (order.status as OrderStatus) {
    case "draft":
      return "mark-received";
    case "submitted":
    case "in_review":
      return "upload-proof";
    case "proof_ready":
      return "awaiting-approval";
    case "changes_requested":
      return "upload-new-proof";
    case "approved":
      if (order.etransfer_reported_at && !order.paid_at) return "verify-etransfer";
      return !order.invoice_sent_at && order.payment_status === "unpaid" ? "approved-invoice" : "start-production";
    case "in_production":
    case "quality_check":
      return order.fulfillment_method === "pickup" ? "ready-for-pickup" : "mark-shipped";
    case "shipped":
    case "ready_for_pickup":
      return "complete";
    case "completed":
      return "completed";
    case "on_hold":
      return "on-hold";
    case "cancelled":
      return "cancelled";
    default:
      return "none";
  }
}

/** Does saving a tracking number also mark it shipped? Mirrors shipsOnTracking in ../actions.ts. */
export function shipsOnTracking(order: Pick<OrderRow, "status" | "paid_at" | "fulfillment_method">): boolean {
  if (order.fulfillment_method !== "ship") return false;
  const s = order.status;
  return s === "in_production" || s === "quality_check" || (s === "approved" && !!order.paid_at);
}

type ToastMsg = string | { title: string; description?: string };

/** Shared "run a server action → toast → refresh" helper with its own pending state. */
export function useOrderAction() {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();

  function run<R extends { ok?: boolean; error?: string }>(
    fn: () => Promise<R>,
    okMsg: ToastMsg | ((res: R) => ToastMsg),
    after?: (res: R) => void,
  ) {
    start(async () => {
      const res = await fn();
      if (res.error) toast({ title: "Failed", description: res.error, variant: "error" });
      else {
        const msg = typeof okMsg === "function" ? okMsg(res) : okMsg;
        toast({ ...(typeof msg === "string" ? { title: msg } : msg), variant: "success" });
        after?.(res);
        router.refresh();
      }
    });
  }

  return { pending, run };
}

/** Stage a proof file to the proofs bucket then link it (optionally to one line item). */
export function useProofUpload(orderId: string) {
  const router = useRouter();
  const { toast } = useToast();
  const [uploading, setUploading] = useState(false);

  async function uploadProofs(files: File[], lineItemId?: string): Promise<{ ok?: boolean; error?: string; note?: string }> {
    if (files.length === 0) return { error: "No files selected" };
    setUploading(true);
    try {
      // Mint a signed upload URL per file (front / back / …) in one request.
      const res = await fetch("/api/design/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          files: files.map((f, i) => ({ id: `p${i}`, bucket: "proofs", name: f.name, kind: "proof", size: f.size })),
        }),
      });
      if (!res.ok) throw new Error("Could not prepare upload");
      const { uploads } = (await res.json()) as { uploads: { id: string; bucket: string; path: string; token: string }[] };
      const supabase = createSupabaseBrowserClient();

      // Upload each file to its signed URL (parallel), then persist all paths together.
      const byId = new Map(uploads.map((u) => [u.id, u]));
      await Promise.all(
        files.map(async (f, i) => {
          const u = byId.get(`p${i}`);
          if (!u) throw new Error("Upload URL missing for a file");
          const { error: upErr } = await supabase.storage
            .from(u.bucket)
            .uploadToSignedUrl(u.path, u.token, f, { contentType: f.type || "image/png" });
          if (upErr) throw new Error(upErr.message);
        })
      );

      const paths = files.map((_, i) => byId.get(`p${i}`)!.path);
      const result = await uploadProofsAction(orderId, paths, lineItemId);
      if (result.error) throw new Error(result.error);
      // Uploading only files the proof; sending for approval is its own action.
      toast({
        title: files.length > 1 ? "Proofs saved to order" : "Proof saved to order",
        description: result.note,
        variant: "success",
      });
      router.refresh();
      return { ok: true, note: result.note };
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      toast({ title: "Proof upload failed", description: message, variant: "error" });
      return { error: message || "Upload failed" };
    } finally {
      setUploading(false);
    }
  }

  return { uploading, uploadProofs };
}
