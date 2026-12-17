import Link from "next/link";

/**
 * The green "we price match and beat it by 5%" strip. Rendered through
 * SiteNav's `banner` prop so it sits above the nav row. `hideOnPhones` keeps
 * the services page's old behaviour (no strip below sm).
 */
export default function PriceMatchBanner({ hideOnPhones = false }: { hideOnPhones?: boolean }) {
  return (
    <Link
      href="/contact#coastal-reign"
      className={`${hideOnPhones ? "hidden sm:block" : "block"} bg-[#c6ff3d] text-[#8f55e5] transition hover:brightness-95`}
    >
      <p className="mx-auto max-w-[1400px] whitespace-nowrap px-2 py-2 text-center text-[clamp(10px,2.9vw,13px)] font-bold sm:whitespace-normal sm:px-6 sm:text-[15px]">
        {/* Condensed on mobile AND fluid-sized (2.9vw) so it always sits on
            ONE line down to 320px, both competitor names stay the hook. */}
        <span className="sm:hidden">
          We price match Coastal Reign &amp; Get Bold and{" "}
          <span className="font-display font-extrabold uppercase">beat it by 5%</span>
        </span>
        <span className="hidden sm:inline">
          We price match Coastal Reign and Get Bold! Submit a request and we&apos;ll{" "}
          <span className="font-display font-extrabold uppercase tracking-wide">beat it by 5%</span>
        </span>
      </p>
    </Link>
  );
}
