import { metricsRegistry } from "#services/metrics/registry";

/**
 * Prometheus series of the MCP surface (`docs/mcp.md` §4.9.6), served on the API's `/metrics`. Every
 * label is a closed set: assertion failure reasons, introspection reasons, token grant types and
 * revoke reasons all come from the contract enums, so cardinality stays bounded. The alert rules
 * (WP-5) read these names.
 */

const assertionFailuresTotal = metricsRegistry.counter({
    name: "raayti_mcp_assertion_failures_total",
    help: "Grant requests refused before the grant was resolved (bad peer, secret, MAC, expiry, tenant, request id, token).",
    labelNames: ["reason"],
});

const introspectionTotal = metricsRegistry.counter({
    name: "raayti_mcp_introspection_total",
    help: "Token introspections by result (active, inactive) and inactive reason.",
    labelNames: ["result", "reason"],
});

const oauthTokenTotal = metricsRegistry.counter({
    name: "raayti_oauth_token_total",
    help: "OAuth token endpoint answers by grant type and result.",
    labelNames: ["grant_type", "result"],
});

const piiRowsTotal = metricsRegistry.counter({
    name: "raayti_mcp_pii_rows_total",
    help: "Customer identity rows served to AI connections.",
});

const grantRevocationsTotal = metricsRegistry.counter({
    name: "raayti_mcp_grant_revocations_total",
    help: "AI connections revoked, by reason.",
    labelNames: ["reason"],
});

/** One refused assertion on the staff guard's `mga_` branch. */
export function recordAssertionFailure(reason: string): void {
    assertionFailuresTotal.inc({ reason });
}

/** One introspection answer; `reason` is empty for an active token. */
export function recordIntrospection(result: "active" | "inactive", reason = ""): void {
    introspectionTotal.inc({ result, reason });
}

/** One `/oauth/token` answer (WP-2 calls it). */
export function recordOauthToken(grantType: string, result: string): void {
    oauthTokenTotal.inc({ grant_type: grantType, result });
}

/** Identity rows a PII-counted route served. */
export function recordPiiRows(count: number): void {
    if (count > 0) piiRowsTotal.inc({}, count);
}

/** Grants a revocation ended. */
export function recordGrantRevocations(reason: string, count: number): void {
    if (count > 0) grantRevocationsTotal.inc({ reason }, count);
}
