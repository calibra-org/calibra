import vine from "@vinejs/vine";

import { REC_EVENT_KIND_KEYS, REC_PAGES, REC_REQUEST_WIDGETS, REC_SOURCE_KEYS, REC_WIDGET_KEYS } from "#services/recs/codes";

const visitorId = () =>
    vine
        .string()
        .trim()
        .regex(/^[A-Za-z0-9_-]{16,64}$/);
const productId = () => vine.number().withoutDecimals().min(1).max(Number.MAX_SAFE_INTEGER);
const variant = () => vine.enum(["treatment", "holdout"] as const);
/** A beacon entry's variant: an arm, or `none` for a public widget (the product page, the cart). */
const beaconVariant = () => vine.enum(["treatment", "holdout", "none"] as const);

/**
 * `POST /api/v1/storefront/recs/personal` — one page's personal widgets, sent by the storefront BFF
 * only (`/api/recs`). The seeds travel in the body, never in a URL (PR-14): the browser's viewed list
 * (at most 30, as the browser keeps it), the cart's product ids, the device's purchase list and its
 * "not interested" list. Each widget's `count` is clamped to its own bounds (`WIDGET_COUNT`);
 * `keep_shopping` / `deals_card` / `price_band` are the offer cards' Composer switches, `category_id`
 * names a category page's category (W19) and `anchor_ids` the products just bought (W13).
 */
export const recsPersonalValidator = vine.compile(
    vine.object({
        visitor_id: visitorId().optional(),
        no_tracking: vine.boolean().optional(),
        page: vine.enum(REC_PAGES),
        widgets: vine
            .array(
                vine.object({
                    key: vine.enum(REC_REQUEST_WIDGETS),
                    count: vine.number().withoutDecimals().min(1).max(24),
                    keep_shopping: vine.boolean().optional(),
                    deals_card: vine.boolean().optional(),
                    price_band: vine.boolean().optional(),
                    category_id: productId().optional(),
                    anchor_ids: vine.array(productId()).maxLength(20).optional(),
                }),
            )
            .minLength(1)
            .maxLength(6),
        viewed: vine
            .array(vine.object({ id: productId(), at: vine.date({ formats: { utc: true } }) }))
            .maxLength(30)
            .optional(),
        cart: vine.array(productId()).maxLength(50).optional(),
        purchased: vine.array(productId()).maxLength(100).optional(),
        not_interested: vine.array(productId()).maxLength(100).optional(),
        shown_recent: vine.number().withoutDecimals().min(0).max(24).optional(),
    }),
);

/**
 * `POST /api/v1/storefront/rec-events` — the page-hide (and click) beacon's recommendation part,
 * forwarded by `/api/visit`: impressions per widget, clicks and adds, the visit's arm and its adds to
 * cart. Closed enums and ids only. Public widgets (the product page's lists, the cart's complements)
 * report the variant `none`: they are the same for everyone and take no part in the experiment.
 */
export const recEventsValidator = vine.compile(
    vine.object({
        visitor_id: visitorId().optional(),
        no_tracking: vine.boolean().optional(),
        /** Only `eligible` is read (a hint); the arm is derived on the server. `variant` / `analyzed` are ignored. */
        arm: vine
            .object({ variant: variant().optional(), eligible: vine.boolean(), analyzed: vine.boolean().optional() })
            .optional(),
        impressions: vine
            .array(
                vine.object({
                    widget: vine.enum(REC_WIDGET_KEYS),
                    source: vine.enum(REC_SOURCE_KEYS),
                    variant: beaconVariant(),
                    viewable: vine.boolean(),
                }),
            )
            .maxLength(20)
            .optional(),
        events: vine
            .array(
                vine.object({
                    kind: vine.enum(REC_EVENT_KIND_KEYS),
                    widget: vine.enum(REC_WIDGET_KEYS),
                    source: vine.enum(REC_SOURCE_KEYS),
                    variant: beaconVariant(),
                    product_id: productId(),
                    position: vine.number().withoutDecimals().min(0).max(100).optional(),
                    request_id: vine.string().uuid().optional(),
                }),
            )
            .maxLength(20)
            .optional(),
        cart_adds: vine.number().withoutDecimals().min(0).max(50).optional(),
    }),
);

/** `GET /api/v1/storefront/search-terms?limit=`: how many chips (1–12, default 8). */
export const searchTermsValidator = vine.compile(
    vine.object({
        limit: vine.number().withoutDecimals().min(1).max(12).optional(),
    }),
);
