import "server-only";
import { isLocale, type Locale } from "@calibra/shared/i18n";
import { type NextRequest, NextResponse } from "next/server";

import { fail } from "#/actions/result";
import type { ErrorContext } from "#/lib/error-messages";

/**
 * Shared plumbing for the storefront's GET route handlers (`app/api/*`), the client's read path.
 * They sit outside the proxy, so the shopper's locale arrives as `?locale=` and the shop comes from
 * the Host (`apiServer({ tenantFromHost: true })`).
 */

/** Personal reads (cart, slots, the shopper's history): never stored by a browser, proxy or CDN. */
export const PRIVATE_NO_STORE = { "cache-control": "private, no-store" } as const;

/** The `?locale=` of a client read, falling back to the default storefront locale. */
export function requestLocale(request: NextRequest): Locale {
    const requested = request.nextUrl.searchParams.get("locale") ?? "fa";
    return isLocale(requested) ? requested : "fa";
}

/**
 * A failed read as the client's `ActionFailure` shape (translated message, code, retryable), with
 * the API's status when it had one (else 502), so a hook shows the same text an action would.
 */
export async function failure(error: unknown, context: ErrorContext, locale: Locale): Promise<NextResponse> {
    const body = await fail(error, context, locale);
    const status = (error as { status?: unknown } | null)?.status;
    const code = typeof status === "number" && status >= 400 && status < 600 ? status : 502;
    return NextResponse.json(body, { status: code, headers: PRIVATE_NO_STORE });
}
