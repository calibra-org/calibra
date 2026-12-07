import "server-only";
import { BackendError } from "@raayti/sdk";

import { bearerApiServer } from "#/lib/api";
import { redirectToSignInAgain } from "#/lib/auth";

import { type ConsentRequest, type ConsentState, lookupFailure } from "./consent-model";

/**
 * `GET /staff/oauth/requests/:public_id` with the person's own session (`docs/mcp.md` §4.2), read on
 * the server so the request never round-trips through the browser. A 401 signs the browser in
 * again (and back to this page); 404 / 410 / 409 become the page's not-found, expired and used
 * states; anything else throws to the error boundary.
 */
export async function loadConsentRequest(token: string, requestId: string, locale: string): Promise<ConsentState> {
    try {
        const api = bearerApiServer({ token, locale });
        const body = await api.http.get<{ data?: ConsentRequest }>(`/staff/oauth/requests/${encodeURIComponent(requestId)}`);
        return body.data ? { kind: "live", request: body.data } : { kind: "notFound" };
    } catch (err) {
        if (err instanceof BackendError) {
            if (err.status === 401) return redirectToSignInAgain(locale);
            const state = lookupFailure(err.status);
            if (state !== null) return state;
        }
        throw err;
    }
}
