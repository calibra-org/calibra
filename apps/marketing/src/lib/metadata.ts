import type { Metadata } from "next";

import { ogImage } from "#/content/og-image";

/** The Persian strings the site metadata is built from (`meta` and `brand` in `messages/fa.json`). */
export interface SiteMetaCopy {
    title: string;
    description: string;
    ogAlt: string;
    siteName: string;
}

/** The longest title a results page shows whole (PLAN P6.1). */
export const TITLE_MAX = 60;

/** The description's window (PLAN P6.1): shorter reads thin, longer is cut in the results page. */
export const DESCRIPTION_RANGE = { min: 120, max: 160 } as const;

/**
 * The share card's URL, versioned by its content hash: Telegram, Bale and WhatsApp cache a preview
 * per URL, and Next serves `public/` with `max-age=0`, so a new card needs a new address.
 */
export const ogImageUrl = `${ogImage.path}?v=${ogImage.version}`;

/**
 * The metadata every page inherits (PLAN P6.1, analysis 09 §6.1): the Persian title and description,
 * the `fa_IR` Open Graph card with the 1200×630 image, the large Twitter card type, and `index` only
 * on the production build. No tag a reader can do without (no `application-name`, no
 * `og:image:type`): every head tag is also copied into the RSC payload, far past gzip's window, and
 * the home page's HTML is the budget closest to its limit (70 KB compressed, owner ruling 2026-12-05).
 *
 * No `alternates` here: a canonical set in the layout would be inherited by every page and mark
 * `/terms` a copy of `/`, so each indexable page names its own (`canonical` below). No hreflang
 * either: the site is Persian only (C24).
 */
export function siteMetadata(copy: SiteMetaCopy, { base, indexable }: { base: URL; indexable: boolean }): Metadata {
    const image = { url: ogImageUrl, width: ogImage.width, height: ogImage.height, alt: copy.ogAlt };
    return {
        metadataBase: base,
        title: copy.title,
        description: copy.description,
        openGraph: {
            type: "website",
            locale: "fa_IR",
            siteName: copy.siteName,
            title: copy.title,
            description: copy.description,
            images: [image],
        },
        /**
         * The large card. Next copies the Open Graph title, description and image into the
         * `twitter:*` tags itself, with or without this field, so only the card type is set.
         */
        twitter: { card: "summary_large_image" },
        robots: indexable ? { index: true, follow: true } : { index: false, follow: false },
        /** iOS would otherwise turn order numbers and prices in the mocks into dial links. */
        formatDetection: { telephone: false },
    };
}

/** A page's canonical link, relative to `metadataBase`. */
export function canonical(path: string): Pick<Metadata, "alternates"> {
    return { alternates: { canonical: path } };
}
