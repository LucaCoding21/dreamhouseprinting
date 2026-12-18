// Plain module (no "use client") so server pages like the artwork sheet can sort sizes too.
export const SIZE_ORDER = ["XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL", "5XL"];

/** Sort key for a size label in the standard run; anything else sorts last. */
export function sizeRank(s: string): number {
  const i = SIZE_ORDER.indexOf(s.toUpperCase());
  return i === -1 ? 99 : i;
}
