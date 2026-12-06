import { BackendError } from "@raayti/sdk";
import { isLocale } from "@raayti/shared/i18n";
import { type NextRequest, NextResponse } from "next/server";

import { bearerApiServer } from "#/lib/api";
import { getImpersonation, getSession } from "#/lib/auth";
import { getPathname } from "#/lib/i18n/navigation";
import { sanitizeNext } from "#/lib/next-param";
import { publicOrigin } from "#/lib/public-origin";
import { accountRoutes } from "#/lib/routes";
import { clearImpersonation, clearOwnSession, clearSession } from "#/lib/session-cookies";

/**
 * Where a server guard sends the browser when the API answered 401 (`redirectToSignInAgain` in
 * `#/lib/auth`). A server component cannot write cookies, so without this hop the stale cookie
 * survives, the sign-in page sees it and bounces back to `next`, and the guard sends the browser to
 * sign-in again, forever (a password change elsewhere, a reset, a deactivation, a revoked
 * impersonation).
 *
 * The route asks `GET /staff/me` with each token the browser holds and clears only the ones the API
 * refuses: a dead session goes (its CSRF value too, unless a live impersonation still needs it), a
 * dead impersonation goes and the person's own session stays. A token the API still accepts is never
 * cleared, so a cross-site link to this route cannot sign anyone out.
 *
 * - Something was cleared and the session survives → back to `next` (the guard decides again with
 *   the session).
 * - The session was cleared → `/login?next=…`, which now renders the form.
 * - Nothing was refused (the 401 was not about these tokens, or the API is down) →
 *   `/login?next=…&expired=1`, which renders the form without bouncing, so a loop is impossible.
 */
export async function GET(request: NextRequest) {
    const origin = publicOrigin(request);
    const rawLocale = request.nextUrl.searchParams.get("locale");
    const locale = rawLocale !== null && isLocale(rawLocale) ? rawLocale : "fa";
    const next = sanitizeNext(request.nextUrl.searchParams.get("next"));

    const [session, impersonation] = await Promise.all([getSession(), getImpersonation()]);
    const [sessionRefused, impersonationRefused] = await Promise.all([
        session === null ? false : refused(session.token),
        impersonation === null ? false : refused(impersonation.token),
    ]);
    const impersonationLives = impersonation !== null && !impersonationRefused;
    const sessionLives = session !== null && !sessionRefused;

    const login = (expired: boolean) =>
        new URL(
            getPathname({
                href: accountRoutes.login.generate(undefined, {
                    ...(next === "/" ? {} : { next }),
                    ...(expired ? { expired: "1" } : {}),
                }),
                locale,
                shop: null,
            }),
            origin,
        );

    let target: URL;
    if (!sessionRefused && !impersonationRefused) target = login(true);
    else if (sessionLives) {
        target = new URL(next === "/" ? getPathname({ href: accountRoutes.root.generate(), locale, shop: null }) : next, origin);
    } else target = login(false);

    const response = NextResponse.redirect(target, 303);
    response.headers.set("cache-control", "no-store");
    if (sessionRefused && impersonationLives) clearOwnSession(response.cookies, true);
    else if (sessionRefused) clearSession(response.cookies);
    if (impersonationRefused) clearImpersonation(response.cookies);
    return response;
}

/** Whether the API refuses `token` (401). An outage or any other answer is not a refusal. */
async function refused(token: string): Promise<boolean> {
    try {
        await bearerApiServer({ token }).admin.GET("/api/v1/staff/me", {});
        return false;
    } catch (err) {
        return err instanceof BackendError && err.status === 401;
    }
}
