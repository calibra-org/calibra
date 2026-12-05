import vine from "@vinejs/vine";

import { LEAD_STATUSES } from "#models/platform_lead";

/**
 * `PATCH /api/v1/platform/leads/:id`: the status select and the note. At least one is expected; an
 * empty body (or the values the row already holds) is a no-op that writes no audit row.
 */
export const updateLeadValidator = vine.compile(
    vine.object({
        status: vine.enum(LEAD_STATUSES).optional(),
        note: vine.string().trim().maxLength(2000).optional().nullable(),
    }),
);
