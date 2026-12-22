/**
 * The site's public origin, read once. The canonical URL, `metadataBase`, the sitemap and the OG
 * tags all build on it, and it is the only place in `src/` an absolute `http(s)://` URL may appear
 * (`messages/fa.test.ts` greps for strays).
 */
export const siteUrl = new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3003");

/** The production origin: the one deployment search engines may index. */
export const productionOrigin = "https://raayti.com";

/**
 * Whether this build may be indexed (PLAN P6.1: "index in production only"). Only a build whose
 * `NEXT_PUBLIC_SITE_URL` is the production origin says `index` and serves an allowing `robots.txt`;
 * a laptop, a spin or a staging build says `noindex` and disallows everything.
 *
 * This, `siteUrl` and everything built on it (canonicals, `og:image`, the sitemap URL in
 * `robots.txt`) are fixed at build time, because `NEXT_PUBLIC_*` is inlined. So the marketing image
 * is built once per origin and never promoted: a staging-built image on production would serve
 * `noindex, nofollow`, a disallow-all `robots.txt` and staging canonicals, and the site would
 * silently drop out of search. Production's image is built with
 * `NEXT_PUBLIC_SITE_URL=https://raayti.com` (P7). Staging's Caddy `X-Robots-Tag: noindex` is a
 * second guard for staging only, not a fix for a promoted image.
 */
export const indexable = siteUrl.origin === productionOrigin;

/** Whether self-serve signup is open (P9): every «شروع رایگان» then links to `/signup`, not `#start`. */
export const signupOpen = process.env.NEXT_PUBLIC_SIGNUP_OPEN === "true";

/**
 * The shop admins' URL template when `ADMIN_URL_TEMPLATE` is unset: one admin host, the shop in the
 * path (`https://dashboard.<site host>/<slug>`), the layout production and staging share
 * (`dashboard.<RAAYTI_DOMAIN>`, deploy/compose.yaml). The signup flow builds and checks admin links with
 * it (`#/lib/signup/flow`).
 */
export const adminUrlTemplateFor = (host: string) => `https://dashboard.${host}/{slug}`;

/**
 * The dashboard's origin, where every «ورود» goes. Build-time, because the pages that carry the link
 * are static; `NEXT_PUBLIC_ADMIN_ORIGIN` is only for a spin or a local admin, whose host differs.
 */
export const dashboardOrigin = (process.env.NEXT_PUBLIC_ADMIN_ORIGIN || `https://dashboard.${siteUrl.host}`).replace(/\/+$/, "");

/**
 * The messengers' public link bases for the support channels (`src/content/support.ts`), kept here
 * because this is the one file that may spell an absolute URL. Links to them are plain navigations
 * the visitor chooses; the page itself never requests either origin.
 */
export const messengerBase = {
    bale: "https://ble.ir/",
    telegram: "https://t.me/",
} as const;

/** The JSON-LD vocabulary (`@context`): an identifier, never fetched. */
export const schemaOrg = "https://schema.org";
