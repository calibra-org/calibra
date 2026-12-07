import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { createHash, randomBytes } from "node:crypto";

import { flushMcpWrites } from "#services/ai/request_log";
import { resetSecurityEventThrottle } from "#services/ai/security_events";
import { setSafeFetchResolver, setSafeFetchTransport, type SafeFetchTransportInput } from "#services/net/safe_fetch";
import { resetCimdState } from "#services/oauth/client_registry";
import { resetTeam } from "#tests/helpers/team";

/** The authorization server under test (`.env.test`). */
export const ISSUER = "https://mcp.raayti.test";
export const RESOURCE = `${ISSUER}/mcp`;
export const ADMIN_ORIGIN = "https://admin.raayti.test";
export const LOOPBACK = "http://127.0.0.1/callback";

export function admin() {
    return db.connection("postgres_admin");
}

/** Clean OAuth state: every grant, request, client and security event, plus the team tables. */
export async function resetOAuth(): Promise<void> {
    await flushMcpWrites();
    resetSecurityEventThrottle();
    await admin().rawQuery(
        `TRUNCATE TABLE oauth_access_tokens, oauth_refresh_tokens, oauth_authorization_codes, mcp_personal_tokens,
            oauth_grants, oauth_authorization_requests, oauth_clients, oauth_security_events, ai_policies, ai_budget_usage
         RESTART IDENTITY CASCADE`,
    );
    await resetTeam();
    resetCimdState();
    setSafeFetchResolver(null);
    setSafeFetchTransport(null);
}

/** A PKCE verifier and its S256 challenge. */
export function pkce(): { verifier: string; challenge: string } {
    const verifier = randomBytes(32).toString("base64url");
    return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

export interface SeededClient {
    id: number;
    clientId: string;
}

/** A registered client row (DCR shape, so no fetch happens). */
export async function seedClient(
    opts: {
        name?: string;
        redirectUris?: string[];
        verified?: boolean;
        kind?: "dcr" | "cimd";
        clientId?: string;
        blocked?: boolean;
        createdAt?: Date;
    } = {},
): Promise<SeededClient> {
    const clientId = opts.clientId ?? `mcl_${randomBytes(16).toString("base64url")}`;
    const kind = opts.kind ?? "dcr";
    const [row] = (await admin()
        .table("oauth_clients")
        .insert({
            client_id: clientId,
            kind,
            client_name: opts.name ?? "Spec App",
            redirect_uris: JSON.stringify(opts.redirectUris ?? [LOOPBACK]),
            application_type: "native",
            verified: opts.verified ?? false,
            metadata: JSON.stringify({}),
            metadata_expires_at: kind === "cimd" ? new Date(Date.now() + 3600_000) : null,
            blocked_at: opts.blocked ? new Date() : null,
            created_at: opts.createdAt ?? new Date(),
        })
        .returning("id")) as Array<{ id: number | string }>;
    return { id: Number(row!.id), clientId };
}

/** Starts an authorization; answers the raw response (redirects not followed). */
export async function authorizeRaw(client: ApiClient, query: Record<string, string | undefined>) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (value !== undefined) params.set(key, value);
    return client.get(`/api/v1/oauth/authorize?${params.toString()}`).redirects(0);
}

/** A pending `mar_` request for `client` (asserts the consent-page redirect). */
export async function startAuthorization(
    client: ApiClient,
    app: SeededClient,
    opts: { challenge: string; scope?: string; redirectUri?: string; state?: string },
): Promise<string> {
    const res = await authorizeRaw(client, {
        response_type: "code",
        client_id: app.clientId,
        redirect_uri: opts.redirectUri ?? LOOPBACK,
        code_challenge: opts.challenge,
        code_challenge_method: "S256",
        state: opts.state ?? "st-1",
        resource: RESOURCE,
        scope: opts.scope ?? "shop:read shop:write",
    });
    res.assertStatus(302);
    const location = String(res.header("location"));
    const match = /[?&]request=(mar_[A-Za-z0-9_-]+)/.exec(location);
    if (!match) throw new Error(`no consent redirect: ${location}`);
    return match[1]!;
}

/** Approves `requestId` in the test shop; answers the response. */
export async function approve(client: ApiClient, bearer: string, body: Record<string, unknown>) {
    return client.post("/api/v1/admin/ai/authorizations").bearerToken(bearer).json(body);
}

/** The `code` from an approval's `redirect_to`. */
export function codeFrom(redirectTo: string): string {
    const code = new URL(redirectTo).searchParams.get("code");
    if (!code) throw new Error(`no code in ${redirectTo}`);
    return code;
}

/** POSTs a form to the token endpoint. */
export async function token(client: ApiClient, form: Record<string, string>, headers: Record<string, string> = {}) {
    let request = client.post("/api/v1/oauth/token").form(form);
    for (const [key, value] of Object.entries(headers)) request = request.header(key, value);
    return request;
}

/** A `rat_` proof bound to `purpose` for the account behind a member (token id unbound in specs: `null`). */
export async function reauthFor(client: ApiClient, bearer: string, purpose: string): Promise<string> {
    const res = await client.post("/api/v1/staff/auth/reauth").bearerToken(bearer).json({ password: "Passw0rd1!", purpose });
    res.assertStatus(200);
    return res.body().data.reauth_token as string;
}

/** Serves CIMD documents from memory: url → response (status, headers, body). */
export function fakeCimd(routes: Record<string, { status?: number; headers?: Record<string, string>; body: unknown }>): {
    hits: SafeFetchTransportInput[];
} {
    const hits: SafeFetchTransportInput[] = [];
    setSafeFetchResolver(async () => ["93.184.216.34"]);
    setSafeFetchTransport(async (input) => {
        hits.push(input);
        const route = routes[input.url.toString()];
        if (!route) return { status: 404, headers: {}, body: Buffer.from("") };
        const body = typeof route.body === "string" ? route.body : JSON.stringify(route.body);
        return {
            status: route.status ?? 200,
            headers: { "content-type": "application/json", ...route.headers },
            body: Buffer.from(body),
        };
    });
    return { hits };
}

/** Rows of `oauth_security_events` named `event` (after flushing pending writes). */
export async function securityEvents(event: string): Promise<Array<Record<string, unknown>>> {
    await flushMcpWrites();
    return (await admin().from("oauth_security_events").where("event", event)) as Array<Record<string, unknown>>;
}

/** One grant row (past RLS). */
export async function grantRow(
    id: number,
): Promise<Record<string, unknown> & { revoked_at: Date | null; revoke_reason: string | null }> {
    return admin().from("oauth_grants").where("id", id).firstOrFail();
}

/** Runs authorize → approve (as `bearer`) → code exchange; answers the code, tokens and grant id. */
export async function connect(
    client: ApiClient,
    bearer: string,
    opts: { verified?: boolean; access?: "read" | "read_write"; scope?: string; reauth?: boolean } = {},
) {
    const app = await seedClient({ verified: opts.verified ?? true, name: "Shop Helper" });
    const { verifier, challenge } = pkce();
    const requestId = await startAuthorization(client, app, { challenge, scope: opts.scope });
    const body: Record<string, unknown> = { request_id: requestId, access: opts.access ?? "read" };
    if (opts.reauth) body.reauth_token = await reauthFor(client, bearer, `ai.consent:${requestId}`);
    const approved = await approve(client, bearer, body);
    approved.assertStatus(200);
    const code = codeFrom(approved.body().data.redirect_to);
    const exchanged = await token(client, {
        grant_type: "authorization_code",
        code,
        redirect_uri: LOOPBACK,
        client_id: app.clientId,
        code_verifier: verifier,
        resource: RESOURCE,
    });
    exchanged.assertStatus(200);
    const grant = await admin().from("oauth_grants").orderBy("id", "desc").firstOrFail();
    return { app, code, verifier, tokens: exchanged.body(), grantId: Number(grant.id), requestId };
}
