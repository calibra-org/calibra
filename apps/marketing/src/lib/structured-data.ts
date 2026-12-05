import { brandFiles, brandLatinName } from "#/content/brand";
import { schemaOrg } from "#/lib/site";

interface SiteGraphInput {
    /** The site's origin (`siteUrl`); every `@id` and `url` is absolute on it. */
    base: URL;
    /** «رایتی». */
    name: string;
}

/**
 * The home page's structured data (PLAN P6.3, analysis 09 §6.4): one JSON-LD `@graph` with the
 * `Organization`, the `WebSite` it publishes and the `SoftwareApplication` it makes, linked by `@id`.
 *
 * - No `offers` on the application: there is no price to state (C17), and `price: 0` would be an
 *   unbacked "free" claim while signup is closed.
 * - No `logo` until the owner's `logo-512.png` exists (`content/brand.ts`), no `sameAs` until the
 *   brand has public profiles, no `aggregateRating` (no reviews) and no `SearchAction` (retired).
 * - `inLanguage` is `fa`, like `<html lang>` (C3); the region lives in `og:locale` only.
 * - No `description`: the meta description already says it, and every copy of it costs the home
 *   page's HTML twice (markup and RSC payload).
 *
 * The FAQ's `FAQPage` block is rendered by the FAQ itself, from the questions it shows.
 */
export function siteGraph({ base, name }: SiteGraphInput) {
    const url = new URL("/", base).href;
    const id = (fragment: string) => `${url}#${fragment}`;
    const logo = brandFiles.logo512 ? { logo: new URL(brandFiles.logo512, base).href } : {};

    return {
        "@context": schemaOrg,
        "@graph": [
            {
                "@type": "Organization",
                "@id": id("org"),
                name,
                alternateName: brandLatinName,
                url,
                ...logo,
            },
            {
                "@type": "WebSite",
                "@id": id("site"),
                url,
                name,
                inLanguage: "fa",
                publisher: { "@id": id("org") },
            },
            {
                "@type": "SoftwareApplication",
                "@id": id("app"),
                name,
                url,
                applicationCategory: "BusinessApplication",
                operatingSystem: "Web",
                inLanguage: "fa",
                publisher: { "@id": id("org") },
            },
        ],
    };
}
