import "server-only";
import { bearerApiServer } from "./api";
import type { ImpersonationCookie } from "./session-cookies";

/**
 * Ends a console impersonation on the API: `POST /api/v1/staff/auth/impersonation/stop` with the
 * impersonation token and its pinned shop, so the API deletes the token and stamps `ended_at` on the
 * audit event. Every path that drops the impersonation cookie on purpose (exit, sign-out, the
 * invite's "use another account") calls this first: a cookie cleared without the revoke leaves a
 * token that the `/api/impersonate?token=…` entry in the browser history can bring back for the rest
 * of its 30 minutes. Best effort: the caller clears the cookie either way.
 */
export async function revokeImpersonation(impersonation: ImpersonationCookie | null): Promise<void> {
    if (impersonation === null) return;
    try {
        const api = bearerApiServer({ token: impersonation.token, shop: impersonation.shop });
        await api.admin.POST("/api/v1/staff/auth/impersonation/stop", {});
    } catch {
        /** Best effort: an expired or already-revoked token answers 401, which is the goal anyway. */
    }
}
