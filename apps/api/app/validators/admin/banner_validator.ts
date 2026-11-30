import vine from "@vinejs/vine";

import { PLACEMENT_KEYS } from "#services/merchandising/placements";

/**
 * Banner reads. The write payloads are gone with the admin Banners tab: banners are edited on their
 * section in the storefront Composer, and the write endpoints answer `410 E_MOVED_TO_COMPOSER`.
 */

/** `GET /api/v1/admin/banners?placement=…` — one placement's ordered banners. */
export const adminBannerListValidator = vine.compile(vine.object({ placement: vine.enum(PLACEMENT_KEYS) }));
