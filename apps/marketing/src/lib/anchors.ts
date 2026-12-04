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

/** `#features`, for an `href`. */
export const anchorHref = (anchor: Anchor) => `#${anchors[anchor]}` as const;
