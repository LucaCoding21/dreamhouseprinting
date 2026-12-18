import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import FAQAccordion from "@/components/FAQAccordion";
import HowToOrderSteps from "@/components/HowToOrderSteps";
import Reveal from "@/components/Reveal";
import SiteFooter from "@/components/SiteFooter";
import SiteNav from "@/components/SiteNav";
import { getShopFacts, type ShopFacts } from "@/lib/shopFacts";
import { fmtDaysRange } from "@/lib/orders/turnaround";
import { hasMinimum } from "@/lib/orders/minimum";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "How to Order | Dreamhouse Printing",
  description:
    "Ordering custom apparel from Dreamhouse Printing is easy. Design online or request a quick quote, approve your proof, pay, and we print and ship it to you in Vancouver.",
  path: "/how-to-order",
  image: "/custom-crewnecks-vancouver-studio.jpeg",
  imageAlt: "Stacks of custom-printed crewnecks in the Dreamhouse Printing studio in Vancouver",
});

// ────────────────────────────────────────────────────────────────────────────
// Data
// ────────────────────────────────────────────────────────────────────────────

type StartOption = {
  title: string;
  body: string;
  href: string;
  cta: string;
  /** Doodle dog art (transparent), sitting above the title. */
  art: { src: string; width: number; height: number; className?: string };
  /** The filled CTA; the other one is an outline, same as the hero pair. */
  primary: boolean;
};

const START_OPTIONS: StartOption[] = [
  {
    title: "Design it online",
    body: "Pick a product and colour, drop your art onto it, and watch the price and mockup update as you go.",
    href: "/shop",
    cta: "Start designing",
    art: { src: "/how-it-works/1ordercreateddog.png", width: 460, height: 460 },
    primary: true,
  },
  {
    title: "Get a quick quote",
    body: "Tell us the product, quantity and print for an instant estimate. Send your art now or later.",
    href: "/#quick-quote",
    cta: "Get a quote",
    // This file has more empty canvas around the dog, so it is scaled up to
    // sit at the same size as the other column's dog.
    art: {
      src: "/how-it-works/step-1-upload-design.webp",
      width: 1344,
      height: 828,
      className: "origin-bottom scale-[1.1]",
    },
    primary: false,
  },
];

type GoodToKnow = {
  title: string;
  body: string;
};

function goodToKnow({ minQty, ready }: ShopFacts): GoodToKnow[] {
  const min = hasMinimum(minQty) ? minQty : null;
  return [
    {
      title: "Bring your own art",
      body: "Vector files are best, but high-res PNGs and JPEGs work great too. No design yet? We can point you to designers we love, or you can start in Canva.",
    },
    {
      title: min ? `Order ${min} or more` : "Any quantity",
      body: `${min ? `Our minimum is ${min} pieces per design. ` : ""}Pricing is quantity-based, so bigger runs cost less per piece.`,
    },
    {
      title: "Know your timeline",
      body: `Orders are ready ${fmtDaysRange(ready)} after you approve your proof and pay. In a rush? Add rush in your cart, or reach out and we'll see what we can do.`,
    },
  ];
}

function faqs({ minQty }: ShopFacts) {
  const min = hasMinimum(minQty) ? minQty : null;
  return [
    {
      q: "How do I place an order?",
      a: "Two ways: design it yourself in the online designer, or send us a quick quote request. Either way, we review everything, send you a proof to approve, and once you pay we get printing.",
    },
    {
      q: "What's your minimum order?",
      a: min
        ? `${min} pieces per design, across all sizes and colours. That applies however you reach us: the online designer, a quick quote, or email.`
        : "There's no minimum. Pricing is quantity-based, so bigger runs cost less per piece.",
    },
    {
      q: "Do I pay before or after the proof?",
      a: "After. You'll always see and approve a proof first. Once it looks good, you pay by card or e-transfer, and only then does printing begin.",
    },
    {
      q: "Can I change my order after I submit it?",
      a: "Yes. Before you approve the proof, let us know if you need different sizes, quantities, colours, or products and we'll adjust it. Just reply to your order email or contact us.",
    },
    {
      q: "How will I know where my order is?",
      a: "Every order gets its own tracker page, from received to proof to printing to delivered. We'll email you at each step too.",
    },
  ];
}

const faqLd = (items: { q: string; a: string }[]) => ({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: items.map((item) => ({
    "@type": "Question",
    name: item.q,
    acceptedAnswer: { "@type": "Answer", text: item.a },
  })),
});

// ────────────────────────────────────────────────────────────────────────────
// Page
// ────────────────────────────────────────────────────────────────────────────

export default async function HowToOrderPage() {
  const facts = await getShopFacts();
  const items = faqs(facts);
  return (
    <main className="min-h-screen bg-dream-cream">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqLd(items)) }}
      />
      <div className="bg-dream-lavender-soft">
        <SiteNav />
      </div>

      <Link
        href="/contact#coastal-reign"
        className="hidden bg-[#c6ff3d] text-[#8f55e5] transition hover:brightness-95 sm:block"
      >
        <p className="mx-auto max-w-[1400px] whitespace-nowrap px-4 py-2 text-center text-[14px] font-bold sm:whitespace-normal sm:px-6 sm:text-[15px]">
          We price match Coastal Reign and Get Bold! Submit a request and we&apos;ll{" "}
          <span className="font-display font-extrabold uppercase tracking-wide">
            beat it by 5%
          </span>
        </p>
      </Link>

      <Hero />
      <StartOptions />
      <HowToOrderSteps />
      <GoodToKnowSection items={goodToKnow(facts)} />

      {/* The FAQ sits above the sticky CTA (higher z, opaque background) so that
          as you scroll it lifts up and reveals the CTA pinned behind it. */}
      <div className="relative">
        <div className="relative z-10">
          <FAQ items={items} />
        </div>
        <CTA />
      </div>

      {/* Footer sits flush against the sticky CTA reveal, drop the shared
          footer's top margin so the cream page bg doesn't show as a gap. */}
      <div className="[&>footer]:!mt-0">
        <SiteFooter />
      </div>
    </main>
  );
}

// ────────────────────────────────────────────────────────────────────────────
// Hero
// ────────────────────────────────────────────────────────────────────────────

function Hero() {
  return (
    <section className="relative isolate overflow-hidden bg-dream-lavender-soft text-dream-ink">
      <div className="relative mx-auto grid w-full max-w-[1450px] items-center gap-12 px-6 pb-24 pt-12 md:px-8 md:pb-28 md:pt-16 lg:grid-cols-[minmax(0,1fr)_minmax(420px,600px)] lg:gap-16 lg:px-10 lg:pb-32 lg:pt-20">
        <div>
          <span className="font-display text-[14px] font-bold uppercase tracking-[0.06em] text-dream-purple">
            How to order
          </span>
          <h1 className="mt-4 max-w-[820px] font-display text-[44px] font-bold leading-[1.0] tracking-tight text-dream-ink sm:text-[58px] md:text-[74px] lg:text-[86px]">
            Ordering custom gear is easy.
          </h1>
          <p className="mt-6 max-w-[560px] text-[14px] leading-relaxed text-dream-ink-soft sm:text-[16px]">
            From first idea to doorstep, here&apos;s exactly how it works. Design
            online or ask for a quick quote, approve a proof, pay, and we print
            it in house right here in Vancouver.
          </p>

          {/* Both CTAs share one row on a phone (flex-1 + tighter padding);
              from sm they size to their labels as before. */}
          <div className="mt-8 flex items-center gap-3 sm:flex-wrap sm:gap-4">
            <Link
              href="/shop"
              className="rough-pill rough-pill-filled inline-flex flex-1 items-center justify-center whitespace-nowrap px-5 py-3.5 font-display text-[14px] font-bold text-white transition-transform hover:-translate-y-0.5 sm:flex-none sm:px-8 sm:py-4 sm:text-base"
            >
              Start designing
            </Link>
            <Link
              href="/#quick-quote"
              className="inline-flex flex-1 items-center justify-center whitespace-nowrap rounded-full border-2 border-dream-ink px-5 py-3.5 font-display text-[14px] font-bold text-dream-ink transition-transform hover:-translate-y-0.5 hover:bg-dream-ink hover:text-white sm:flex-none sm:px-8 sm:py-4 sm:text-base"
            >
              Get a quote
            </Link>
          </div>
        </div>

        <div className="relative mx-auto w-full max-w-[560px]">
          <div className="overflow-hidden rounded-[28px] bg-white p-2.5 shadow-[10px_10px_0_0_rgba(27,20,88,0.95)] ring-1 ring-dream-ink/10 rotate-[1.5deg]">
            {/* next/image serves a resized WebP/AVIF instead of the 207 KB
                original. Eager (it's the desktop hero) but not preloaded. */}
            <Image
              src="/custom-crewnecks-vancouver-studio.jpeg"
              alt="Stacks of custom-printed crewnecks folded on the worktable in the Dreamhouse Printing studio in Vancouver"
              width={1448}
              height={1086}
              loading="eager"
              sizes="(min-width: 1024px) 540px, (min-width: 640px) 560px, 92vw"
              className="h-auto w-full rounded-[20px]"
            />
          </div>
          <span className="absolute -bottom-4 -left-4 rotate-[-4deg] rounded-full bg-dream-sun px-5 py-2 font-display text-[14px] font-extrabold text-dream-ink shadow-[4px_4px_0_0_rgba(27,20,88,0.9)] sm:text-sm">
            Printed in house
          </span>
        </div>
      </div>

      {/* Squiggle divider, cream body waves up into the lavender hero. Same
          technique as the shop hero wave, but a repeating multi-hump squiggle
          rather than one big swell. */}
      <svg
        aria-hidden="true"
        preserveAspectRatio="none"
        viewBox="0 0 1440 56"
        className="pointer-events-none absolute inset-x-0 bottom-[-1px] z-10 block h-11 w-full text-dream-cream sm:h-14"
      >
        <path
          d="M0 28Q60 10 120 28 180 46 240 28 300 10 360 28 420 46 480 28 540 10 600 28 660 46 720 28 780 10 840 28 900 46 960 28 1020 10 1080 28 1140 46 1200 28 1260 10 1320 28 1380 46 1440 28L1440 56 0 56Z"
          fill="currentColor"
        />
      </svg>
    </section>
  );
}

// ────────────────────────────────────────────────────────────────────────────
// Start options, the two ways to begin an order
// ────────────────────────────────────────────────────────────────────────────

/* Two open columns straight on the page (no cards), split by a dashed line
   with "or" in it. Both routes end the same way, so that line sits under both. */
function StartOptions() {
  const [designIt, quickQuote] = START_OPTIONS;
  return (
    <section className="mx-auto max-w-[1100px] px-6 pb-8 pt-16 sm:pt-24 lg:px-10 lg:pt-28">
      <Reveal variant="up">
        <div className="mx-auto max-w-[640px] text-center">
          <h2 className="font-display text-[30px] font-bold leading-[1.02] tracking-tight text-dream-ink sm:text-[38px] lg:text-[46px]">
            Two ways to start
          </h2>
          <p className="mx-auto mt-4 max-w-[460px] text-[14px] leading-relaxed text-dream-ink-soft sm:text-base">
            Pick whichever fits how you like to work.
          </p>
        </div>
      </Reveal>

      <div className="mt-10 grid gap-10 sm:mt-14 md:grid-cols-[1fr_auto_1fr] md:gap-12 lg:gap-16">
        <Reveal variant="up">
          <StartColumn opt={designIt} />
        </Reveal>
        <OrDivider />
        <Reveal variant="up" delay={120}>
          <StartColumn opt={quickQuote} />
        </Reveal>
      </div>

      <Reveal variant="up" delay={200}>
        <p className="mx-auto mt-14 max-w-[460px] text-center font-display text-[18px] font-bold leading-snug text-dream-ink sm:mt-16 sm:text-[20px]">
          Either way, you get a free proof to approve before anything prints.
        </p>
      </Reveal>
    </section>
  );
}

function StartColumn({ opt }: { opt: StartOption }) {
  return (
    <div className="flex flex-col items-center text-center">
      <div className="flex h-40 items-end justify-center sm:h-48">
        <Image
          src={opt.art.src}
          alt=""
          width={opt.art.width}
          height={opt.art.height}
          sizes="(min-width: 768px) 320px, 70vw"
          className={`h-full w-auto object-contain ${opt.art.className ?? ""}`}
        />
      </div>
      <h3 className="mt-6 font-display text-[24px] font-bold leading-tight text-dream-ink sm:text-[28px]">
        {opt.title}
      </h3>
      <p className="mt-2.5 max-w-[380px] text-[14px] leading-relaxed text-dream-ink-soft sm:text-[15px]">
        {opt.body}
      </p>
      <Link
        href={opt.href}
        className={`mt-6 ${
          opt.primary
            ? "rough-pill rough-pill-filled inline-flex items-center justify-center whitespace-nowrap px-7 py-3.5 font-display text-[15px] font-bold text-white transition-transform hover:-translate-y-0.5"
            : "inline-flex items-center justify-center whitespace-nowrap rounded-full border-2 border-dream-ink px-7 py-3 font-display text-[15px] font-bold text-dream-ink transition-transform hover:-translate-y-0.5 hover:bg-dream-ink hover:text-white"
        }`}
      >
        {opt.cta}
      </Link>
    </div>
  );
}

/* A dashed rule with "or" in the break: vertical between the columns from md,
   horizontal between the stacked columns on phones. */
function OrDivider() {
  const rule = "border-dashed border-dream-ink/25";
  return (
    <div aria-hidden className="flex items-center gap-4 md:flex-col">
      <span className={`h-0 flex-1 border-t-2 md:h-auto md:w-0 md:border-l-2 md:border-t-0 ${rule}`} />
      <span className="font-daruma text-[24px] leading-none text-dream-ink/60">or</span>
      <span className={`h-0 flex-1 border-t-2 md:h-auto md:w-0 md:border-l-2 md:border-t-0 ${rule}`} />
    </div>
  );
}

// ────────────────────────────────────────────────────────────────────────────
// Good to know
// ────────────────────────────────────────────────────────────────────────────

const GOOD_TO_KNOW_ICONS = ["art", "layers", "clock"] as const;
const GOOD_TO_KNOW_CHIPS = [
  "bg-dream-purple text-white",
  "bg-dream-sun text-dream-ink",
  "bg-dream-peach text-dream-ink",
];

function GoodToKnowSection({ items }: { items: GoodToKnow[] }) {
  return (
    <section className="relative z-20 mx-auto max-w-[1400px] px-6 pb-10 pt-10 sm:pt-24 lg:px-10 lg:pb-16 lg:pt-32">
      <Reveal variant="up">
        <div className="mx-auto max-w-[680px] text-center">
          <h2 className="font-display text-[30px] font-bold leading-[1.02] tracking-tight text-dream-ink sm:text-[38px] lg:text-[46px]">
            Good to know before you order
          </h2>
        </div>
      </Reveal>

      {/* One full card, pulled down with a negative margin so it overflows on
          top of the FAQ scallops in the section below. */}
      <Reveal variant="up" delay={120}>
        <div className="relative z-20 mt-8 -mb-20 rounded-[24px] bg-white px-6 py-9 shadow-[12px_12px_0_0_rgba(27,20,88,0.95)] ring-1 ring-dream-ink/10 sm:p-9 lg:-mb-28 lg:p-12">
          <div className="grid divide-y divide-dream-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            {items.map((item, i) => (
              <div
                key={item.title}
                className="py-6 first:pt-0 last:pb-0 sm:py-0 sm:px-8 sm:first:pl-0 sm:last:pr-0"
              >
                {/* Phones keep the text full width (an icon column squeezed the
                    body into ~65% and pushed every paragraph to five lines);
                    the icon is a small marker above the title, and hairlines
                    between items do the separating. */}
                <span
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-xl sm:h-14 sm:w-14 sm:rounded-2xl ${GOOD_TO_KNOW_CHIPS[i]}`}
                >
                  <GoodIcon name={GOOD_TO_KNOW_ICONS[i]} />
                </span>
                <h3 className="mt-3 font-display text-[16px] font-bold leading-tight text-dream-ink sm:mt-5 sm:text-[22px]">
                  {item.title}
                </h3>
                <p className="mt-1.5 text-[14px] sm:text-[14.5px] leading-relaxed text-dream-ink-soft sm:mt-2.5">
                  {item.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </Reveal>
    </section>
  );
}

function GoodIcon({ name }: { name: (typeof GOOD_TO_KNOW_ICONS)[number] }) {
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className: "h-6 w-6",
    "aria-hidden": true,
  };
  if (name === "art") {
    return (
      <svg {...common}>
        <rect x="3" y="3" width="18" height="18" rx="2.5" />
        <circle cx="8.5" cy="8.5" r="1.6" />
        <path d="M21 15l-5-5L5 21" />
      </svg>
    );
  }
  if (name === "layers") {
    return (
      <svg {...common}>
        <path d="M12 3l9 5-9 5-9-5 9-5Z" />
        <path d="M3 13l9 5 9-5" />
        <path d="M3 17l9 5 9-5" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.5 2" />
    </svg>
  );
}

// ────────────────────────────────────────────────────────────────────────────
// FAQ
// ────────────────────────────────────────────────────────────────────────────

function FAQ({ items }: { items: { q: string; a: string }[] }) {
  return (
    <section
      id="faq"
      className="relative bg-dream-lavender-soft pb-20 pt-24 sm:pt-48 lg:pb-24 lg:pt-64"
    >
      <svg
        aria-hidden="true"
        preserveAspectRatio="xMidYMid"
        className="pointer-events-none absolute inset-x-0 top-0 z-10 block h-[28px] w-full"
      >
        <defs>
          <pattern
            id="hto-faq-scallop"
            width="120"
            height="28"
            patternUnits="userSpaceOnUse"
          >
            <ellipse cx="60" cy="-1" rx="60" ry="29" fill="#f4f2ff" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#hto-faq-scallop)" />
      </svg>

      <div className="relative mx-auto grid max-w-[1300px] gap-8 px-6 lg:grid-cols-[1fr_1.3fr] lg:items-start lg:gap-16 lg:px-10">
        <div>
          <Reveal variant="up">
            <h2 className="font-display text-[30px] font-bold leading-[1.02] tracking-tight text-dream-ink sm:text-[38px] md:text-[44px] lg:text-[48px]">
              Ordering questions
            </h2>
          </Reveal>
          <Reveal variant="up" delay={100}>
            <p className="mt-4 max-w-[420px] text-[14px] sm:text-[15px] leading-relaxed text-dream-ink-soft">
              A few quick answers. Have more?{" "}
              <Link
                href="/services#faq"
                className="font-semibold text-dream-purple underline-offset-2 hover:underline"
              >
                See the full FAQ
              </Link>{" "}
              or{" "}
              <Link
                href="/contact"
                className="font-semibold text-dream-purple underline-offset-2 hover:underline"
              >
                contact us
              </Link>
              .
            </p>
          </Reveal>
        </div>

        <FAQAccordion items={items} />
      </div>
    </section>
  );
}

// ────────────────────────────────────────────────────────────────────────────
// CTA
// ────────────────────────────────────────────────────────────────────────────

// Full-bleed CTA. It sticks to the top of the viewport so the footer below
// scrolls up and over it (a reveal effect), see the SiteFooter wrapper.
function CTA() {
  return (
    <section className="sticky bottom-0 z-0 flex min-h-[58vh] items-center justify-center overflow-hidden px-6 py-20">
      <Image
        src="/embroidery-machine-stitching-vancouver.jpeg"
        alt=""
        aria-hidden
        fill
        sizes="100vw"
        className="object-cover"
      />
      <div aria-hidden className="absolute inset-0 bg-dream-ink/70" />

      <Reveal variant="up">
        <div className="relative z-10 mx-auto max-w-[720px] text-center text-white">
          <h2 className="font-display text-[44px] font-bold leading-[1.0] tracking-tight sm:text-6xl lg:text-[76px]">
            Ready when you are!
          </h2>
          <p className="mx-auto mt-5 max-w-[520px] text-[16px] leading-relaxed text-white/85 sm:text-lg">
            Start your design or send a quote request, and we&apos;ll take it
            from there.
          </p>
          <div className="mx-auto mt-9 flex max-w-[320px] flex-col items-stretch justify-center gap-4 sm:max-w-none sm:flex-row sm:items-center">
            <Link
              href="/shop"
              className="rough-pill rough-pill-filled inline-flex w-full items-center justify-center px-9 py-4 font-display text-base font-bold text-white transition-transform hover:-translate-y-0.5 sm:w-auto"
            >
              Start your order
            </Link>
            <Link
              href="/contact"
              className="inline-flex w-full items-center justify-center rounded-full border-2 border-white px-9 py-4 font-display text-base font-bold text-white transition-transform hover:-translate-y-0.5 hover:bg-white hover:text-dream-ink sm:w-auto"
            >
              Contact us
            </Link>
          </div>
        </div>
      </Reveal>
    </section>
  );
}
