import type { HttpContext } from "@adonisjs/core/http";

import { mcpResource } from "#services/ai/mcp_config";
import { recordOauthToken } from "#services/ai/mcp_metrics";
import { formField } from "#services/oauth/form";
import { OAuthError, OAuthErrors } from "#services/oauth/oauth_error";
import { exchangeCode, refreshTokens } from "#services/oauth/token_service";

/**
 * The token endpoint (`docs/mcp.md` §4.1.3): `authorization_code` (atomic code consume, PKCE `S256`)
 * and `refresh_token` (rotation, 30-second grace, reuse detection). Public clients: no client
 * authentication, `client_id` in the body. Every answer is `Cache-Control: no-store`.
 */
export default class OAuthTokenController {
    /**
     * `POST /api/v1/oauth/token`. Every answer counts once in `raayti_oauth_token_total{grant_type,result}`
     * (`docs/mcp.md` §4.9.6): `result` is `ok` or the RFC error code.
     */
    async store(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "no-store");
        ctx.response.header("Pragma", "no-cache");
        const body = ctx.request.body() as Record<string, unknown>;
        const grantType = formField(body, "grant_type");
        const label = grantType === "authorization_code" || grantType === "refresh_token" ? grantType : "other";
        try {
            const pair = await this.issue(ctx, body, grantType);
            recordOauthToken(label, "ok");
            return pair;
        } catch (error) {
            recordOauthToken(label, error instanceof OAuthError ? error.error : "server_error");
            throw error;
        }
    }

    /** Validates the form for its grant type and runs the exchange. */
    private async issue({ request }: HttpContext, body: Record<string, unknown>, grantType: string | null) {
        const resource = mcpResource();
        if (resource === null) throw OAuthErrors.unavailable();
        const caller = { ip: request.ip(), userAgent: request.header("user-agent") ?? null };
        const requestedResource = body.resource === undefined ? null : (formField(body, "resource") ?? "");
        if (requestedResource !== null && requestedResource !== resource) throw OAuthErrors.invalidTarget();

        if (grantType === "authorization_code") {
            const code = formField(body, "code");
            const redirectUri = formField(body, "redirect_uri");
            const clientId = formField(body, "client_id");
            const codeVerifier = formField(body, "code_verifier");
            if (!code || !redirectUri || !clientId || !codeVerifier) {
                throw OAuthErrors.invalidRequest("code, redirect_uri, client_id and code_verifier are required.");
            }
            return exchangeCode({ code, redirectUri, clientId, codeVerifier, resource: requestedResource }, caller);
        }
        if (grantType === "refresh_token") {
            const refreshToken = formField(body, "refresh_token");
            const clientId = formField(body, "client_id");
            if (!refreshToken || !clientId) throw OAuthErrors.invalidRequest("refresh_token and client_id are required.");
            return refreshTokens({ refreshToken, clientId, resource: requestedResource }, caller, resource);
        }
        if (grantType === null) throw OAuthErrors.invalidRequest("grant_type is required.");
        throw OAuthErrors.unsupportedGrantType();
    }
}
