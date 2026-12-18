import type { Metadata } from "next";

/**
 * One page's title, description, canonical and share card. Next replaces a
 * parent's openGraph/twitter objects wholesale rather than merging them, so a
 * page that sets its own title must also set these or the share card keeps
 * the parent's title. Paths are relative to metadataBase (root layout).
 */
export function pageMetadata({
  title,
  description,
  path,
  image = "/dreamhouse-printing-vancouver.webp",
  imageAlt = "Dreamhouse Printing, custom apparel printed in Vancouver",
}: {
  title: string;
  description: string;
  /** Canonical path, e.g. "/shop". */
  path: string;
  image?: string;
  imageAlt?: string;
}): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      title,
      description,
      url: path,
      siteName: "Dreamhouse Printing",
      type: "website",
      locale: "en_CA",
      images: [{ url: image, alt: imageAlt }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image],
    },
  };
}
