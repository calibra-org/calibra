import { getTranslations } from "next-intl/server";

import { apiError } from "#/lib/errors";

/** What every storefront server action returns: success with an optional payload, or a shopper-facing error. */
export type ActionResult<T = undefined> =
    | { ok: true; data: T }
    | { ok: false; error: string; code: string | null; field: string | null };

/** Wrap a successful payload. */
export function ok<T>(data: T): ActionResult<T> {
    return { ok: true, data };
}

/**
 * Convert any thrown value into an {@link ActionResult} failure. The API's own localized message is
 * preferred; otherwise a generic localized line. Never leaks a stack or a developer message.
 */
export async function fail<T = undefined>(error: unknown): Promise<ActionResult<T>> {
    const info = apiError(error);
    const t = await getTranslations("common");
    return { ok: false, error: info.message ?? t("genericError"), code: info.code, field: info.field };
}
