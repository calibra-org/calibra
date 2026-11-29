import vine from "@vinejs/vine";

import { RETURN_REASONS, RETURN_STATUS_VALUES } from "#enums/return_status";
import { accountReturnsView } from "#table_views/account/returns";
import { adminReturnsView } from "#table_views/admin/returns";

/** Most photos one return request may carry. */
export const MAX_RETURN_PHOTOS = 4;

/** Object keys handed out by `POST /account/returns/photos` — anything else is refused. */
const PHOTO_KEY_RE = /^tenants\/\d+\/returns\/c\d+\/[a-f0-9]{32}\.webp$/;

/** `POST /api/v1/account/orders/:id/returns`. */
export const createReturnValidator = vine.compile(
    vine.object({
        items: vine
            .array(
                vine.object({
                    order_line_item_id: vine.number().withoutDecimals().positive(),
                    quantity: vine.number().withoutDecimals().min(1).max(1000),
                }),
            )
            .minLength(1)
            .maxLength(100),
        reason: vine.enum(RETURN_REASONS),
        description: vine.string().trim().maxLength(2000).optional().nullable(),
        photos: vine.array(vine.string().trim().regex(PHOTO_KEY_RE)).maxLength(MAX_RETURN_PHOTOS).optional(),
    }),
);

export const accountReturnListValidator = accountReturnsView.compileStrict();

/** Status tabs on the admin list (`all` = no status filter). */
export const ADMIN_RETURN_TABS = ["all", ...RETURN_STATUS_VALUES] as const;

export const adminReturnListValidator = vine.compile(
    vine.object({
        ...adminReturnsView.schema.getProperties(),
        tab: vine.enum(ADMIN_RETURN_TABS).optional(),
        q: vine.string().trim().minLength(1).maxLength(120).optional(),
    }),
);

export const approveReturnValidator = vine.compile(
    vine.object({ note: vine.string().trim().maxLength(1000).optional().nullable() }),
);

export const rejectReturnValidator = vine.compile(vine.object({ note: vine.string().trim().minLength(3).maxLength(1000) }));

export const receiveReturnValidator = vine.compile(
    vine.object({ note: vine.string().trim().maxLength(1000).optional().nullable() }),
);

export const refundReturnValidator = vine.compile(vine.object({ restock: vine.boolean().optional() }));
