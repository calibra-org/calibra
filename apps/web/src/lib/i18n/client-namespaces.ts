/**
 * Which message namespaces the bazaar tree sends to the browser, per route segment. The server
 * renders with the whole catalog; a client component can only read what its segment's provider
 * (and the providers above it) shipped. Each layout names its set (`BAZAAR_CLIENT_MESSAGES.<key>`),
 * and `client-namespaces.test.ts` walks every route's client import graph and fails when a
 * `useTranslations("…")` it can reach is not covered — add the namespace to the segment's set
 * (or a parent's when several segments need it).
 *
 * Paths are dotted (`bazaar.home.hero` ships only the hero's copy).
 */
export const BAZAAR_CLIENT_MESSAGES = {
    /** Root layout: what every bazaar page's client parts use (toasts, dialogs, cards, action errors). */
    root: ["bazaar.common", "product", "errors"],
    /**
     * Root layout, the Composer's canvas frame only (an editor session): the frame agent and its
     * in-place rich-text writer speak `composer.*`. Shoppers never get it.
     */
    editorFrame: ["composer"],
    /** `(shop)`: the header, search, deliver-to, account menu, footer, bottom nav; hearts on every card. */
    shop: ["bazaar.shell", "delivery", "accountNav", "wishlist"],
    /** `(focus)`: the minimal checkout / sign-in header; hearts on the order confirmation's suggestion cards. */
    focus: ["bazaar.shell", "accountNav", "wishlist"],
    home: ["bazaar.home.hero"],
    /** Listings: `/products`, `/search`, `/deals`, `/collections/*`, `/brands`. */
    listing: ["bazaar.catalog", "bazaar.home"],
    /** A category: its listing, or its landing (hero banners, promo footer links). */
    category: ["bazaar.catalog", "bazaar.home.hero", "bazaar.shell.footer"],
    product: ["bazaar.pdp", "alerts", "reviews"],
    /** A merchant's content page: its reused home rails and banners. */
    content: ["bazaar.home"],
    cart: ["bazaar.cart", "cart"],
    /** Sign-in, e-mail verification, alert unsubscribe. */
    auth: ["auth", "bazaar.auth", "alerts", "verifyEmail"],
    checkout: [
        "bazaar.checkout",
        "bazaar.cart",
        "bazaar.auth",
        "checkout",
        "cart",
        "addresses",
        "auth",
        "common",
        "delivery",
        "result",
    ],
    /** A sales invoice's payable link: its own copy, the gateway's failure reasons and the address sheet. */
    invoice: ["salesInvoice", "reasons", "addresses", "auth", "common"],
    /** The signed-in account area (orders, returns, reviews, lists, addresses, profile, alerts). */
    account: [
        "bazaar.account",
        "account",
        "addresses",
        "alerts",
        "auth",
        "common",
        "personal",
        "recent",
        "invoice",
        "checkout.errors",
        "orderActions",
        "result",
        "returns",
        "myReviews",
        "reviews",
    ],
} as const satisfies Record<string, readonly string[]>;

export type BazaarClientSegment = keyof typeof BAZAAR_CLIENT_MESSAGES;
