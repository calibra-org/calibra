import vine from "@vinejs/vine";

import { SHOP_KINDS } from "#services/samples/sample_kinds";

/** `POST /api/v1/admin/samples`: whose pack to add. */
export const adminSamplesValidator = vine.create({ kind: vine.enum(SHOP_KINDS) });
