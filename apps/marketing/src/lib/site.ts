/**
 * The site's public origin, read once. The canonical URL, `metadataBase`, the sitemap and the OG
 * tags all build on it, and it is the only place in `src/` an absolute `http(s)://` URL may appear
 * (`messages/fa.test.ts` greps for strays).
 */
export const siteUrl = new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3003");

/** Whether self-serve signup is open (P9): every «شروع رایگان» then links to `/signup`, not `#start`. */
export const signupOpen = process.env.NEXT_PUBLIC_SIGNUP_OPEN === "true";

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
