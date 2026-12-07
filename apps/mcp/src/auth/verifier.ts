import { type AuthInfo, OAuthError, OAuthErrorCode, type OAuthTokenVerifier } from "@modelcontextprotocol/server";

import type { Logger } from "../telemetry/log";
import { METRIC, type Metrics } from "../telemetry/metrics";

import type { AuthExtra } from "./grant";
import { type Introspect, IntrospectionUnavailable } from "./introspect";

/**
 * The `OAuthTokenVerifier` behind `requireBearerAuth` (`docs/mcp.md` §2.2 step 4). One verifier per
 * MCP HTTP request: it carries that request's id (the assertion is bound to it) and caller IP. It
 * accepts `mat_` and `raayti_mpt_` tokens only, refusing anything else before any network call, and
 * introspects every time (no cache, so a revocation is effective on the next request).
 */

/** Personal tokens are re-introspected at least every 5 minutes by clients that cache `expiresAt`. */
const PERSONAL_TOKEN_WINDOW_S = 300;

const ACCESS_TOKEN = /^mat_[A-Za-z0-9_-]{43}$/;
const PERSONAL_TOKEN = /^raayti_mpt_[A-Za-z0-9]{46}$/;

/** Whether `token` has the shape of a client token this server accepts. */
export function acceptsTokenShape(token: string): boolean {
    return ACCESS_TOKEN.test(token) || PERSONAL_TOKEN.test(token);
}

export interface VerifierOptions {
    introspect: Introspect;
    requestId: string;
    clientIp: string | null;
    logger: Logger;
    metrics: Metrics;
    now?: () => number;
}

/** The verifier for one MCP HTTP request. */
export function createVerifier(options: VerifierOptions): OAuthTokenVerifier {
    const now = options.now ?? Date.now;
    return {
        async verifyAccessToken(token: string): Promise<AuthInfo> {
            if (!acceptsTokenShape(token)) {
                options.metrics.inc(METRIC.introspection, "Introspection outcomes", { result: "refused_shape" });
                throw new OAuthError(OAuthErrorCode.InvalidToken, "Unknown token");
            }
            let answer;
            try {
                answer = await options.introspect(token, options.requestId);
            } catch (error) {
                options.metrics.inc(METRIC.introspection, "Introspection outcomes", { result: "error" });
                const status = error instanceof IntrospectionUnavailable ? error.status : null;
                options.logger.error("introspection unavailable", { request_id: options.requestId, status, error });
                throw new OAuthError(OAuthErrorCode.ServerError, "Authorization is temporarily unavailable");
            }
            if (!answer.active) {
                options.metrics.inc(METRIC.introspection, "Introspection outcomes", { result: "inactive" });
                throw new OAuthError(OAuthErrorCode.InvalidToken, "The token is not active");
            }
            options.metrics.inc(METRIC.introspection, "Introspection outcomes", { result: "active" });

            const nowS = Math.floor(now() / 1000);
            const tokenExpiry = answer.expires_at === null ? null : Math.floor(Date.parse(answer.expires_at) / 1000);
            const expiresAt =
                answer.token_kind === "access" && tokenExpiry !== null
                    ? tokenExpiry
                    : Math.min(nowS + PERSONAL_TOKEN_WINDOW_S, tokenExpiry ?? Number.POSITIVE_INFINITY);

            const scopes =
                answer.grant.access === "read" ? answer.scopes.filter((scope) => scope !== "shop:write") : [...answer.scopes];
            const extra: AuthExtra = {
                grant: answer.grant,
                policy: answer.policy,
                assertion: answer.assertion,
                assertionExpiresAt: answer.assertion_expires_at,
                tokenKind: answer.token_kind,
                requestId: options.requestId,
                clientIp: options.clientIp,
            };
            return {
                token,
                clientId: answer.grant.client === null ? `personal:${answer.grant.id}` : String(answer.grant.client.id),
                scopes,
                expiresAt,
                resource: new URL(answer.resource),
                extra,
            };
        },
    };
}
