import type { HttpContext } from "@adonisjs/core/http";

import { mcpEnabled, mcpPublicUrl, mcpResource } from "#services/ai/mcp_config";
import { createAuthorizationRequest, withinOpenRequestCaps } from "#services/oauth/authorization_requests";
import { resolveClient } from "#services/oauth/client_registry";
import { requestedAccessFromScope } from "#services/oauth/consent_policy";
import { containsProtectedName } from "#services/oauth/protected_names";
import { redirectUriMatches, withResponseParams } from "#services/oauth/redirect_rule";
import { adminOrigin } from "#services/platform/admin_url";

/** RFC 7636 code challenge: 43–128 characters of `[A-Za-z0-9-._~]`. */
const CODE_CHALLENGE = /^[A-Za-z0-9\-._~]{43,128}$/;
const MAX_STATE = 1024;

/** Errors shown on the dashboard's consent page instead of redirecting to an unverified URI. */
type ConsentPageError =
    | "invalid_client"
    | "invalid_redirect_uri"
    | "client_blocked"
    | "impersonation_suspected"
    | "temporarily_unavailable";

/**
 * The authorization endpoint (`docs/mcp.md` §4.1.2). In order:
 *
 *  1. resolve the client (CIMD URL or `mcl_` DCR id; blocked → error page);
 *  2. the redirect URI passes the redirect rule and matches a registered one (loopback: any port);
 *  3. failures of 1–2, and an unverified app using a protected name, end on the dashboard's consent
 *     page (`?error=…`), never at the redirect URI;
 *  4. then `response_type`, PKCE `S256` and `resource` errors redirect to the app with `state` + `iss`;
 *  5. the platform switch and the open-request caps answer `temporarily_unavailable`;
 *  6. the `mar_` request is stored (10 minutes) and the browser goes to the consent page.
 */
export default class OAuthAuthorizeController {
    /** `GET /api/v1/oauth/authorize`. */
    async show(ctx: HttpContext) {
        const { request, response } = ctx;
        response.header("Cache-Control", "no-store");
        response.header("Referrer-Policy", "no-referrer");
        const query = request.qs() as Record<string, unknown>;
        const text = (key: string): string | undefined => (typeof query[key] === "string" ? query[key] : undefined);
        const consentPage = (error: ConsentPageError) =>
            response.redirect(`${adminOrigin()}/oauth/consent?error=${encodeURIComponent(error)}`);

        const issuer = mcpPublicUrl();
        const resource = mcpResource();
        if (issuer === null || resource === null) return consentPage("temporarily_unavailable");

        const ip = request.ip();
        const resolution = await resolveClient(text("client_id"), ip);
        if (!resolution.ok) return consentPage(resolution.error);
        const client = resolution.client;
        const redirectUri = text("redirect_uri");
        if (redirectUri === undefined || !redirectUriMatches(client.redirectUris, redirectUri)) {
            return consentPage("invalid_redirect_uri");
        }
        if (!client.verified && containsProtectedName(client.clientName)) return consentPage("impersonation_suspected");

        const rawState = text("state");
        const state = rawState !== undefined && rawState.length <= MAX_STATE ? rawState : undefined;
        const toApp = (error: string, description: string) =>
            response.redirect(withResponseParams(redirectUri, { error, error_description: description, state, iss: issuer }));

        if (text("response_type") !== "code") return toApp("unsupported_response_type", "response_type must be code.");
        if (rawState !== undefined && state === undefined) return toApp("invalid_request", "state is too long.");
        const challenge = text("code_challenge");
        if (challenge === undefined || !CODE_CHALLENGE.test(challenge) || text("code_challenge_method") !== "S256") {
            return toApp("invalid_request", "PKCE with code_challenge_method=S256 is required.");
        }
        const wantedResource = text("resource");
        if (query.resource !== undefined && wantedResource !== resource) {
            return toApp("invalid_target", "resource must be this server's MCP endpoint.");
        }
        if (!mcpEnabled()) return toApp("temporarily_unavailable", "AI connections are switched off.");
        if (!(await withinOpenRequestCaps(ip))) return toApp("temporarily_unavailable", "Too many pending requests.");

        const publicId = await createAuthorizationRequest({
            clientId: client.id,
            redirectUri,
            state: state ?? null,
            codeChallenge: challenge,
            requestedAccess: requestedAccessFromScope(text("scope")),
            resource,
            ip,
        });
        return response.redirect(`${adminOrigin()}/oauth/consent?request=${encodeURIComponent(publicId)}`);
    }
}
