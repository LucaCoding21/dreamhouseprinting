"use client";

import Image from "next/image";
import { useState } from "react";
// Static import so width/height come from the file itself (the box is
// reserved before any bytes arrive, so a cold load can't shift the copy).
import heroPhoto from "../../public/homepage_assets/custom-apparel-vancouver-v3.webp";

// Hero photo with a pop-in once the image bytes finish downloading. Hidden
// (opacity 0) before load so we don't get the "image suddenly snaps in"
// glitch; once `onLoad` fires, .animate-pop runs the existing bouncy
// scale-from-0 keyframe defined in globals.css, and the blur fades out under it.
export default function HeroImage() {
  const [loaded, setLoaded] = useState(false);
  return (
    // Sized by its grid column (see .home-hero-media), never transformed: a
    // scale() upscale here used to overflow the column and get clipped at the
    // right edge on narrower desktop windows. Sticker offsets are % of this box
    // on lg so they track the photo as it shrinks.
    <div className="relative">
      <Image
        src="/sticker-moon.png"
        alt=""
        aria-hidden="true"
        width={400}
        height={400}
        className="pointer-events-none absolute right-2 -bottom-6 z-20 h-auto w-[125px] rotate-[18deg] sm:right-0 sm:-bottom-4 sm:w-[160px] lg:right-[1.5%] lg:-bottom-[1.5%] lg:w-[31%]"
      />
      {/* Flat lavender stand-in roughly tracing the photo's purple blob, sized
          by the real image below (the only in-flow child, so the wrapper is
          exactly the photo's box). A blurred copy of the photo was tried first
          and its edges bled into a purple haze that read as a drop shadow. */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-[7%_3%_5%_3%] rounded-[48%_52%_45%_55%/55%_45%_55%_45%] bg-dream-lavender-soft transition-opacity duration-500 ${
          loaded ? "opacity-0" : "opacity-100"
        }`}
      />
      <Image
        src={heroPhoto}
        alt="Custom printed apparel: hoodies, t-shirt, crewnecks, cap and tote bags on a hand-drawn purple background"
        title="Custom apparel and screen printing in Vancouver"
        priority
        // 90 instead of the default 75: the printed logos and lettering are
        // the point of this photo and soften visibly at 75.
        quality={90}
        onLoad={() => setLoaded(true)}
        sizes="(min-width: 1024px) 702px, (min-width: 768px) 55vw, 100vw"
        className={`relative z-10 h-auto w-full max-h-[760px] object-contain sm:max-h-[780px] md:max-h-[820px] ${
          loaded ? "animate-pop" : "opacity-0"
        }`}
      />
    </div>
  );
}
