import { formatInches } from "@/lib/design/printArea";
import type { DecorationSpot } from "../actions";

/**
 * One print spot as a single readable clause: "Front center, Screen print,
 * 12″ × 10″, 2 col". Empty parts drop out, so a spot that is only half filled
 * in still reads cleanly instead of showing a row of orphan separators.
 * Plain module (no "use client") so the printable artwork sheet can use it too.
 */
export function spotLabel(sp: Partial<DecorationSpot>): string {
  const w = parseFloat(sp.widthIn ?? "");
  const h = parseFloat(sp.heightIn ?? "");
  const size = w > 0 && h > 0 ? formatInches(w, h) : "";
  const colours = (sp.colours ?? "").trim();
  return [(sp.location ?? "").trim() || "Print", (sp.type ?? "").trim(), size, colours ? `${colours} col` : ""]
    .filter(Boolean)
    .join(", ");
}
