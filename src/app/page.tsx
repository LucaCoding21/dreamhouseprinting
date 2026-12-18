import Link from "next/link";
import BehindTheScenes from "@/components/BehindTheScenes";
import BrandStrip from "@/components/BrandStrip";
import HeroImage from "@/components/HeroImage";
import HowItWorks from "@/components/HowItWorks";
import QuoteCard from "@/components/QuoteCard";
import ShopByCategories from "@/components/ShopByCategories";
import SiteFooter from "@/components/SiteFooter";
import SiteNav from "@/components/SiteNav";
import PriceMatchBanner from "@/components/PriceMatchBanner";
import SlowScrollLink from "@/components/SlowScrollLink";
import Testimonials from "@/components/Testimonials";
import type { Metadata } from "next";
import { getQuickQuotePricing, getShopCategoryFacts } from "@/lib/pricing/recipeServer";
import { pageMetadata } from "@/lib/seo";

const SITE_URL = "https://www.dreamhouseprinting.com";

export const metadata: Metadata = pageMetadata({
  title: "Custom Screen Printing & Embroidery in Vancouver | Dreamhouse",
  description:
    "Vancouver screen printing and embroidery for custom t-shirts, hoodies, hats and team apparel. See your price instantly and approve a free proof before we print.",
  path: "/",
  image: "/dreamhouse-printing-vancouver.webp",
  imageAlt: "Dreamhouse Printing home page showing custom screen printed t-shirt, hat, sweatshirt, and tote bag",
});

const LOCAL_BUSINESS_LD = {
  "@context": "https://schema.org",
  "@type": "LocalBusiness",
  "@id": `${SITE_URL}/#business`,
  name: "Dreamhouse Printing",
  url: SITE_URL,
  image: `${SITE_URL}/dreamhouse-logo-full.png`,
  logo: `${SITE_URL}/dreamhouse-logo-full.png`,
  email: "admin@dreamhouseprinting.com",
  priceRange: "$$",
  address: {
    "@type": "PostalAddress",
    streetAddress: "323 Alexander St",
    addressLocality: "Vancouver",
    addressRegion: "BC",
    postalCode: "V6A 1C4",
    addressCountry: "CA",
  },
  areaServed: [
    { "@type": "City", name: "Vancouver" },
    { "@type": "City", name: "Burnaby" },
    { "@type": "City", name: "Richmond" },
    { "@type": "City", name: "Surrey" },
    { "@type": "City", name: "North Vancouver" },
  ],
  // Mon–Fri 10am–6pm, closed weekends. Keep in sync with the Google Business
  // Profile, mismatched hours hurt local trust signals.
  openingHoursSpecification: [
    {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
      opens: "10:00",
      closes: "18:00",
    },
  ],
  // No aggregateRating/review markup: self-hosted, self-rated reviews aren't
  // eligible for review rich results and risk a structured-data spam penalty.
  // Testimonials still render on-page (see <Testimonials />) for conversion.
};

export default async function Home() {
  const [quickQuotePricing, categoryFacts] = await Promise.all([getQuickQuotePricing(), getShopCategoryFacts()]);
  return (
    <main className="min-h-screen bg-dream-cream">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(LOCAL_BUSINESS_LD) }}
      />
      <div className="bg-dream-lavender-soft">
        <SiteNav banner={<PriceMatchBanner />} />
      </div>

      {/* home-hero-* classes hook the short-viewport fit rules in globals.css:
          they only tighten the vertical rhythm once the window is under ~900px
          tall, so the CTA pair and the "Scroll to explore" cue stay on screen in
          a windowed browser. Tall screens render exactly as authored here. */}
      <section className="home-hero mx-auto max-w-[1500px] px-6 pb-0 pt-0 md:px-8 lg:px-10 lg:pb-8 lg:pt-0">
        <div className="home-hero-grid grid items-center gap-1 lg:grid-cols-[1fr_1.1fr] lg:gap-4">
          <div className="home-hero-copy -mt-[84px] order-2 text-center sm:mt-0 lg:order-none lg:pl-10 lg:pt-12 lg:text-left">
            <h1 className="home-hero-title pt-14 font-display font-extrabold text-[30px] leading-[1.1] tracking-tight text-dream-ink sm:text-[40px] lg:pt-14 lg:text-[60px]">
              We do quality custom Screen printing and Embroidery right here in Vancouver.
            </h1>
            <p className="home-hero-sub mt-4 max-w-xl text-[16px] leading-relaxed text-dream-ink-soft mx-auto lg:mt-8 lg:mx-0 lg:text-[17px]">
              Premium custom apparel for Vancouver businesses, teams, and brands. Upload your design and see your price instantly. Thanks for coming by!
            </p>
            <div className="home-hero-actions mt-10 flex flex-wrap items-center justify-center gap-4 lg:justify-start">
              {/* Mobile/tablet: single primary CTA pointing at the instant
                  quote calculator on this page. Desktop keeps the original
                  two buttons (Start designing → /shop + outline Get a quick quote). */}
              <a
                href="#quick-quote"
                className="rough-pill rough-pill-filled rough-pill-lean inline-flex items-center justify-center px-12 py-5 font-display text-xl font-bold text-white transition-transform hover:-translate-y-0.5 lg:hidden"
              >
                Get a quick quote
              </a>
              {/* Phones: the designer path as a quiet second option, so the
                  shop is one tap away without competing with the quote. */}
              <Link
                href="/shop"
                className="basis-full text-center font-display text-[14px] font-semibold text-dream-purple underline decoration-dream-purple/40 underline-offset-4 lg:hidden"
              >
                or shop and design online
              </Link>
              <Link
                href="/shop"
                className="rough-pill rough-pill-filled rough-pill-lean hidden items-center justify-center px-8 py-4 font-display text-base font-bold text-white transition-transform hover:-translate-y-0.5 lg:inline-flex min-[1273px]:px-12 min-[1273px]:py-6 min-[1273px]:text-xl"
              >
                Start designing
              </Link>
              <a
                href="#quick-quote"
                className="rough-pill rough-pill-outline rough-pill-lean hidden items-center justify-center px-8 py-4 font-display text-base font-bold text-dream-purple transition-transform hover:-translate-y-0.5 lg:inline-flex min-[1273px]:px-12 min-[1273px]:py-6 min-[1273px]:text-xl"
              >
                Get a quick quote
              </a>
            </div>
          </div>

          <div className="home-hero-media relative mx-auto mb-12 mt-3 max-w-[380px] order-1 sm:mb-6 sm:mt-0 sm:max-w-[420px] lg:order-none lg:mx-0 lg:-mt-16 lg:translate-y-[88px] md:mx-auto md:max-w-[520px] lg:w-full lg:max-w-[702px] lg:justify-self-end">
            <HeroImage />
          </div>
        </div>

        <div className="home-hero-scroll mt-12 flex justify-center lg:mt-24">
          <SlowScrollLink
            href="#ready-to-print"
            className="group flex flex-col items-center gap-2 text-dream-purple transition-transform hover:-translate-y-0.5"
          >
            <span className="hidden font-display text-[12px] font-bold uppercase tracking-[0.1em] lg:inline-block">
              Scroll to explore
            </span>
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-6 w-6 overflow-visible group-hover:animate-bounce lg:h-9 lg:w-9"
              style={{ filter: "url(#stroke-rough)" }}
            >
              {/* Hand-drawn chevron, two subtle bezier curves through the
                  apex, warped by the same #stroke-rough filter the hamburger
                  uses so it reads as a pen stroke. */}
              <path d="M 5.4 9.3 C 7.6 11, 10 13, 12 14.9 C 14 13, 16.4 11, 18.6 9.3" />
            </svg>
          </SlowScrollLink>
        </div>
      </section>

      <BrandStrip />
      <ShopByCategories
        prices={{
          shirts: categoryFacts.shirts.tag,
          hoodies: categoryFacts.hoodies.tag,
          hats: categoryFacts.hats.tag,
          bags: categoryFacts.bags.tag,
        }}
      />
      <HowItWorks />
      <QuoteCard pricing={quickQuotePricing} />
      <BehindTheScenes />
      <Testimonials />
      <SiteFooter />
    </main>
  );
}
