import { Exception } from "@adonisjs/core/exceptions";
import type { HttpContext } from "@adonisjs/core/http";

/** The OAuth error codes the authorization server answers (RFC 6749, 7009, 7591, 8707). */
export type OAuthErrorCode =
    | "invalid_request"
    | "invalid_client"
    | "invalid_grant"
    | "unauthorized_client"
    | "unsupported_grant_type"
    | "invalid_scope"
    | "invalid_target"
    | "invalid_redirect_uri"
    | "invalid_client_metadata"
    | "temporarily_unavailable";

/**
 * An error of the OAuth endpoints (`docs/mcp.md` §4.1): the RFC envelope
 * `{ error, error_description }` with `Cache-Control: no-store`, never the admin envelope. Expected
 * answers, so never reported.
 */
export class OAuthError extends Exception {
    declare status: number;

    constructor(
        readonly error: OAuthErrorCode,
        readonly description: string,
        status = 400,
    ) {
        super(description, { status, code: error });
    }

    async handle(error: this, ctx: HttpContext) {
        ctx.response.header("Cache-Control", "no-store");
        ctx.response.header("Pragma", "no-cache");
        return ctx.response.status(error.status).json({ error: error.error, error_description: error.description });
    }

    report() {}
}

export const OAuthErrors = {
    invalidRequest: (description: string) => new OAuthError("invalid_request", description),
    invalidGrant: (description = "The grant is invalid, expired or was already used.") =>
        new OAuthError("invalid_grant", description),
    invalidClient: (description = "Unknown or mismatched client.") => new OAuthError("invalid_client", description, 401),
    unsupportedGrantType: () =>
        new OAuthError("unsupported_grant_type", "Only authorization_code and refresh_token are supported."),
    invalidTarget: () => new OAuthError("invalid_target", "The resource is not this server's MCP endpoint."),
    invalidRedirectUri: (description = "A redirect URI is not allowed.") => new OAuthError("invalid_redirect_uri", description),
    invalidClientMetadata: (description: string) => new OAuthError("invalid_client_metadata", description),
    unavailable: () => new OAuthError("temporarily_unavailable", "The authorization server is not available.", 503),
};
