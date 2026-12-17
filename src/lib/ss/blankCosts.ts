import type { BlankCosts } from "@/lib/pricing/recipe";
import type { SSProduct } from "./types";

/** The value that turns up most; the lowest wins a tie. */
function mostCommon(values: number[]): number {
  const counts = new Map<number, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 0;
}

/** Differences this small are supplier rounding, not a dearer shirt. */
const SAME = 0.05;

/**
 * What each blank really costs. S&S charges more for big sizes and often less
 * for white. Colours with the same costs are grouped, biggest group first: its
 * regular size is the product's normal price. A size a colour doesn't come in
 * costs what it costs in the others, so nothing is ever priced too low.
 */
export function blankCostsFromProducts(
  products: Pick<SSProduct, "colorName" | "sizeName" | "customerPrice">[],
): BlankCosts {
  const byColour = new Map<string, Map<string, number>>();
  const bySize = new Map<string, number[]>();
  for (const { colorName, sizeName, customerPrice } of products) {
    if (!(customerPrice > 0)) continue;
    byColour.set(colorName, (byColour.get(colorName) ?? new Map()).set(sizeName, customerPrice));
    bySize.set(sizeName, [...(bySize.get(sizeName) ?? []), customerPrice]);
  }
  const typical = new Map([...bySize].map(([size, costs]) => [size, mostCommon(costs)]));
  const normal = mostCommon([...typical.values()]);
  const regularSizes = [...typical].filter(([, cost]) => cost === normal).map(([size]) => size);
  const snap = (cost: number, to: number) => (Math.abs(cost - to) < SAME ? to : cost);

  const groups = new Map<string, BlankCosts[number]>();
  for (const [colour, costs] of byColour) {
    const own = regularSizes.flatMap((s) => costs.get(s) ?? []);
    const regular = own.length ? snap(mostCommon(own), normal) : normal;
    const sizes: Record<string, number> = {};
    for (const [size, usual] of typical) {
      const missing = regularSizes.includes(size) ? regular : usual;
      const cost = snap(snap(costs.get(size) ?? missing, usual), regular);
      if (cost !== regular) sizes[size] = cost;
    }
    const key = JSON.stringify([regular, Object.entries(sizes).sort()]);
    const group = groups.get(key);
    if (group) group.colours.push(colour);
    else groups.set(key, { colours: [colour], regular, sizes });
  }
  return [...groups.values()].sort((a, b) => b.colours.length - a.colours.length);
}
