import { routes } from "./routes";

/**
 * The in-page anchors of the landing, named once: the header and footer link to them and the
 * sections carry them as `id`s, so a renamed id cannot leave a dead link. Anchors are not routes
 * (`raayti/no-raw-internal-path` lets `#…` through); pages come from `#/lib/routes`.
 */
export const anchors = {
    main: "main",
    features: "features",
    paymentShipping: "payment-shipping",
    faq: "faq",
    start: "start",
} as const;

export type Anchor = keyof typeof anchors;

/** `#features`, for an `href` that stays on the current page. */
export const anchorHref = (anchor: Anchor) => `#${anchors[anchor]}` as const;

/**
 * `/#features`: the home page's anchor from anywhere. The header, the footer and every
 * «شروع رایگان» use it, so they work on `/start`, the legal pages and the 404 too; on `/` itself
 * the browser treats it as a same-document jump (only the fragment differs), with no reload.
 */
export const homeAnchorHref = (anchor: Anchor) => `${routes.home.generate()}#${anchors[anchor]}` as const;
