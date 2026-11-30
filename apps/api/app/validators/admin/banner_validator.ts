import vine from "@vinejs/vine";

import { BANNER_LOCALES, PLACEMENT_KEYS } from "#services/merchandising/placements";

/**
 * Banner write payloads. Shape checks live here; the cross-field rules (link syntax, the schedule
 * window, the media belonging to this shop and being an image, the placement's capacity) are
 * checked by `#services/merchandising/banner_service` so they answer with stable `rule` codes.
 */

const translation = vine.object({
    locale: vine.enum(BANNER_LOCALES),
    alt: vine.string().trim().maxLength(200).optional(),
    title: vine.string().trim().maxLength(120).nullable().optional(),
    subtitle: vine.string().trim().maxLength(200).nullable().optional(),
    cta_label: vine.string().trim().maxLength(40).nullable().optional(),
});

const mediaId = () => vine.number().withoutDecimals().min(1);
/** ISO-8601 timestamp (with offset or `Z`); parsed by the service. `null` clears it. */
const timestamp = () => vine.string().trim().maxLength(40).nullable().optional();

const common = {
    is_active: vine.boolean().optional(),
    mobile_media_id: mediaId().nullable().optional(),
    link_url: vine.string().trim().maxLength(2048).nullable().optional(),
    starts_at: timestamp(),
    ends_at: timestamp(),
    translations: vine.array(translation).maxLength(BANNER_LOCALES.length).optional(),
};

/** `POST /api/v1/admin/banners` — a new banner is appended to the end of its placement. */
export const adminBannerCreateValidator = vine.compile(
    vine.object({
        placement: vine.enum(PLACEMENT_KEYS),
        desktop_media_id: mediaId(),
        ...common,
    }),
);

/** `PATCH /api/v1/admin/banners/:id` — partial; the placement is fixed at creation. */
export const adminBannerUpdateValidator = vine.compile(
    vine.object({
        desktop_media_id: mediaId().optional(),
        ...common,
    }),
);

/** `GET /api/v1/admin/banners?placement=…` — one placement's ordered banners. */
export const adminBannerListValidator = vine.compile(vine.object({ placement: vine.enum(PLACEMENT_KEYS) }));

/** `POST /api/v1/admin/banners/reorder` — every banner of one placement, in its new order. */
export const adminBannerReorderValidator = vine.compile(
    vine.object({
        placement: vine.enum(PLACEMENT_KEYS),
        ids: vine.array(vine.number().withoutDecimals().min(1)).minLength(1).maxLength(500).distinct(),
    }),
);
