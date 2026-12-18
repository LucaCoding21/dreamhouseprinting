import type { Metadata } from "next";
import Script from "next/script";
import "./globals.css";
import { CartProvider } from "@/lib/cart/CartContext";
import { MinimumOrderProvider } from "@/lib/orders/MinimumOrderContext";
import { getMinimumOrderQty } from "@/lib/orders/minimumServer";
import { archivo, darumadrop, inter, lilitaOne } from "@/lib/fonts";

const GA_MEASUREMENT_ID = "G-1X4CV46YY4";

// Site-wide defaults only. The home page sets its own title, description,
// canonical and share card (app/page.tsx); a canonical here would be inherited
// by every page that doesn't set one and tell Google they all duplicate "/".
const siteName = "Dreamhouse Printing";
const defaultImage = "/dreamhouse-printing-vancouver.webp";

export const metadata: Metadata = {
  metadataBase: new URL("https://www.dreamhouseprinting.com"),
  title: siteName,
  description:
    "Custom screen printing and embroidery in Vancouver for t-shirts, hoodies, hats and totes.",
  verification: {
    other: {
      "msvalidate.01": "27A83B2C9B2565EDD432463C6D609049",
    },
  },
  openGraph: {
    siteName,
    type: "website",
    locale: "en_CA",
    images: [{ url: defaultImage, width: 1200, height: 657, alt: "Dreamhouse Printing, custom apparel printed in Vancouver" }],
  },
  twitter: {
    card: "summary_large_image",
    images: [defaultImage],
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${archivo.variable} ${darumadrop.variable} ${inter.variable} ${lilitaOne.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-dream-lavender text-dream-ink font-sans">
        <svg
          aria-hidden
          className="pointer-events-none fixed h-0 w-0 overflow-hidden"
        >
          <defs>
            {/* Static "doodled" pill edge. Per Julian (2026-08-28) the old
                per-pixel noise (baseFrequency 0.025) read as low-res rather
                than hand-drawn once the button sat still. A much longer
                wavelength gives a gentle pen wobble instead of jitter, and the
                blur + alpha-curve pair re-crisps the displaced edge so it
                stays anti-aliased. The hover "alive" filter below is untouched. */}
            {/* Static edge: the hover wobble's noise (slightly calmer), frozen.
                The old near-flat noise gave straight runs with sudden steps and
                a steep alpha re-crisp that stripped anti-aliasing, so it read
                as low-res. sRGB keeps the displacement centred (linearRGB
                skews it, shifting the shape). */}
            <filter
              id="rough-edges"
              x="-5%"
              y="-15%"
              width="110%"
              height="130%"
              colorInterpolationFilters="sRGB"
            >
              <feTurbulence
                type="fractalNoise"
                baseFrequency="0.025"
                numOctaves="2"
                seed="4"
                stitchTiles="stitch"
                result="noise"
              />
              <feDisplacementMap in="SourceGraphic" in2="noise" scale="4" result="warped" />
              <feGaussianBlur in="warped" stdDeviation="0.6" result="soft" />
              <feComponentTransfer in="soft">
                <feFuncA type="linear" slope="1.7" intercept="-0.35" />
              </feComponentTransfer>
            </filter>
            <filter id="rough-edges-alive">
              <feTurbulence
                type="fractalNoise"
                baseFrequency="0.03"
                numOctaves="2"
                seed="4"
                stitchTiles="stitch"
                result="noise"
              >
                <animate
                  attributeName="seed"
                  values="4;9;14;19;24"
                  dur="0.75s"
                  repeatCount="indefinite"
                  calcMode="discrete"
                />
              </feTurbulence>
              <feDisplacementMap in="SourceGraphic" in2="noise" scale="4.5" />
            </filter>
            <filter
              id="rough-card-edges"
              x="-3%"
              y="-3%"
              width="106%"
              height="106%"
            >
              <feTurbulence
                type="fractalNoise"
                baseFrequency="0.022"
                numOctaves="1"
                seed="7"
                result="noise"
              />
              <feDisplacementMap in="SourceGraphic" in2="noise" scale="3.5" />
            </filter>
            {/* Subtle hand-drawn wobble for thin strokes, single low-amplitude
                turbulence pass, just enough to keep edges from looking CAD. */}
            <filter
              id="stroke-rough"
              x="-25%"
              y="-25%"
              width="150%"
              height="150%"
            >
              <feTurbulence
                type="fractalNoise"
                baseFrequency="0.09"
                numOctaves="2"
                seed="3"
                stitchTiles="stitch"
                result="noise"
              />
              <feDisplacementMap in="SourceGraphic" in2="noise" scale="1.4" />
            </filter>
          </defs>
        </svg>
        <MinimumOrderProvider value={await getMinimumOrderQty()}>
          <CartProvider>{children}</CartProvider>
        </MinimumOrderProvider>
        <Script
          src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
          strategy="afterInteractive"
        />
        <Script id="google-analytics" strategy="afterInteractive">
          {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', '${GA_MEASUREMENT_ID}');
          `}
        </Script>
      </body>
    </html>
  );
}
