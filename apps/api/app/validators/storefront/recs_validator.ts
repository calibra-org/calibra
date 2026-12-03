import vine from "@vinejs/vine";

import { REC_EVENT_KIND_KEYS, REC_SOURCE_KEYS, REC_WIDGET_KEYS } from "#services/recs/codes";

const visitorId = () =>
    vine
        .string()
        .trim()
        .regex(/^[A-Za-z0-9_-]{16,64}$/);
const productId = () => vine.number().withoutDecimals().min(1).max(Number.MAX_SAFE_INTEGER);
const variant = () => vine.enum(["treatment", "holdout"] as const);

/**
 * `POST /api/v1/storefront/recs/personal` — one page's personal widgets, sent by the storefront BFF
 * only (`/api/recs`). The seeds travel in the body, never in a URL (PR-14): the browser's viewed list
 * (at most 30, as the browser keeps it), the cart's product ids and the device's purchase list.
 */
export const recsPersonalValidator = vine.compile(
    vine.object({
        visitor_id: visitorId().optional(),
        no_tracking: vine.boolean().optional(),
        page: vine.enum(["home"] as const),
        widgets: vine
            .array(
                vine.object({
                    key: vine.enum(REC_WIDGET_KEYS),
                    count: vine.number().withoutDecimals().min(4).max(16),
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
        shown_recent: vine.number().withoutDecimals().min(0).max(24).optional(),
    }),
);

/**
 * `POST /api/v1/storefront/rec-events` — the page-hide (and click) beacon's recommendation part,
 * forwarded by `/api/visit`: impressions per widget, clicks and adds, the visit's arm and its adds to
 * cart. Closed enums and ids only.
 */
export const recEventsValidator = vine.compile(
    vine.object({
        visitor_id: visitorId().optional(),
        arm: vine.object({ variant: variant(), eligible: vine.boolean(), analyzed: vine.boolean() }).optional(),
        impressions: vine
            .array(
                vine.object({
                    widget: vine.enum(REC_WIDGET_KEYS),
                    source: vine.enum(REC_SOURCE_KEYS),
                    variant: variant(),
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
                    variant: variant(),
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
