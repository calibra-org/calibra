import type { ApiClient } from "@japa/api-client";
import { randomUUID } from "node:crypto";

import type User from "#models/user";
import { type AssertionPayload, assertionPayload, MCP_HEADERS, signAssertion } from "#services/ai/assertion";
import type { GrantAccess, GrantTokenKind } from "#services/ai/grant_types";
import { flushMcpWrites } from "#services/ai/request_log";
import { resetSecurityEventThrottle } from "#services/ai/security_events";
import { hashToken, mintMcpSecret, mintPersonalToken, personalTokenLastFour } from "#services/ai/tokens";
import env from "#start/env";
import { admin, resetTeam } from "#tests/helpers/team";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/** The MCP tables a spec writes outside the memberships (grants and tokens go with their accounts). */
const MCP_TABLES = [
    "mcp_request_log",
    "mcp_feedback",
    "ai_budget_usage",
    "ai_price_baselines",
    "ai_policies",
    "admin_idempotency_keys",
    "mcp_plans",
    "oauth_security_events",
    "oauth_grants",
    "oauth_clients",
];

/** Clean MCP state: the team (memberships, accounts and their grants) and every MCP table. */
export async function resetMcp(): Promise<void> {
    await flushMcpWrites();
    resetSecurityEventThrottle();
    await resetTeam();
    for (const table of MCP_TABLES) await admin().from(table).delete();
}

export interface TestGrant {
    id: number;
    tenantId: number;
    accountId: number;
    userId: number;
    clientId: number | null;
    tokenKind: GrantTokenKind;
    tokenId: number;
    /** The raw bearer `apps/mcp` would hold (`mat_…` or `raayti_mpt_…`). */
    token: string;
}

export interface GrantOptions {
    access?: GrantAccess;
    /** `access` = an OAuth grant with a `mat_` token and a verified client; `personal` = a personal token. */
    tokenKind?: GrantTokenKind;
    tenantId?: number;
    /** Token expiry; default one hour ahead for `mat_`, none for a personal token. */
    expiresAt?: Date | null;
}

/** A live grant for `member` with one token, inserted past RLS. */
export async function createGrant(member: User, options: GrantOptions = {}): Promise<TestGrant> {
    const tenantId = options.tenantId ?? TEST_TENANT_ID;
    const tokenKind = options.tokenKind ?? "access";
    let clientId: number | null = null;
    if (tokenKind === "access") {
        const [client] = await admin()
            .table("oauth_clients")
            .insert({
                client_id: `https://claude.ai/oauth/mcp-client-metadata-${randomUUID()}`,
                kind: "cimd",
                client_name: "Claude",
                redirect_uris: JSON.stringify(["https://claude.ai/api/mcp/auth_callback"]),
                verified: true,
            })
            .returning("id");
        clientId = Number((client as { id: number | string }).id);
    }
    const [grant] = await admin()
        .table("oauth_grants")
        .insert({
            tenant_id: tenantId,
            account_id: Number(member.accountId),
            user_id: Number(member.id),
            kind: tokenKind === "access" ? "oauth" : "personal",
            client_id: clientId,
            access: options.access ?? "read_write",
            name: tokenKind === "access" ? "Claude" : "spec token",
        })
        .returning("id");
    const grantId = Number((grant as { id: number | string }).id);
    const token = tokenKind === "access" ? mintMcpSecret("mat_") : mintPersonalToken();
    const expiresAt =
        options.expiresAt !== undefined ? options.expiresAt : tokenKind === "access" ? new Date(Date.now() + 3_600_000) : null;
    const [row] =
        tokenKind === "access"
            ? await admin()
                  .table("oauth_access_tokens")
                  .insert({ tenant_id: tenantId, grant_id: grantId, token_hash: hashToken(token), expires_at: expiresAt })
                  .returning("id")
            : await admin()
                  .table("mcp_personal_tokens")
                  .insert({
                      tenant_id: tenantId,
                      grant_id: grantId,
                      token_hash: hashToken(token),
                      last_four: personalTokenLastFour(token),
                      expires_at: expiresAt,
                  })
                  .returning("id");
    return {
        id: grantId,
        tenantId,
        accountId: Number(member.accountId),
        userId: Number(member.id),
        clientId,
        tokenKind,
        tokenId: Number((row as { id: number | string }).id),
        token,
    };
}

/** A signed assertion for `grant` bound to `rid`; `override` replaces claims (wrong tenant, expired, …). */
export function assertionFor(grant: TestGrant, rid: string, override: Partial<AssertionPayload> = {}, key?: string): string {
    const payload = {
        ...assertionPayload({
            gid: grant.id,
            tid: grant.tenantId,
            aid: grant.accountId,
            uid: grant.userId,
            cid: grant.clientId,
            tk: grant.tokenKind,
            tok: grant.tokenId,
            rid,
        }),
        ...override,
    };
    return signAssertion(key ?? env.get("MCP_ASSERTION_KEY")!, payload);
}

export interface GrantCall {
    rid?: string;
    tool?: string;
    assertion?: string;
    service?: string;
    plan?: { publicId: string; op: number };
    idempotencyKey?: string;
    override?: Partial<AssertionPayload>;
}

type Method = "get" | "post" | "patch" | "put" | "delete";

/** A grant request as `apps/mcp` sends it (§4.9.1); chain `.json()` / `.qs()` on the result. */
export function grantRequest(client: ApiClient, method: Method, url: string, grant: TestGrant, call: GrantCall = {}) {
    const rid = call.rid ?? randomUUID();
    const headers: Record<string, string> = {
        authorization: `Bearer ${call.assertion ?? assertionFor(grant, rid, call.override)}`,
        [MCP_HEADERS.service]: call.service ?? env.get("MCP_SERVICE_SECRET")!,
        "X-Raayti-Tenant": String(grant.tenantId),
        [MCP_HEADERS.tool]: call.tool ?? "spec_tool",
        [MCP_HEADERS.request]: rid,
        "Accept-Language": "fa",
    };
    if (call.plan) {
        headers[MCP_HEADERS.plan] = call.plan.publicId;
        headers[MCP_HEADERS.op] = String(call.plan.op);
    }
    if (call.idempotencyKey) headers[MCP_HEADERS.idempotencyKey] = call.idempotencyKey;
    return client[method](url).headers(headers);
}

/** The request-log rows of a grant, oldest first (after the background writes settle). */
export async function requestLog(grantId: number): Promise<Array<Record<string, unknown>>> {
    await flushMcpWrites();
    return admin().from("mcp_request_log").where("grant_id", grantId).orderBy("id", "asc");
}

/** Security events of one kind (after the background writes settle). */
export async function securityEvents(event: string): Promise<Array<Record<string, unknown>>> {
    await flushMcpWrites();
    return admin().from("oauth_security_events").where("event", event).orderBy("id", "asc");
}
