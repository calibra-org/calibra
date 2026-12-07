import db from "@adonisjs/lucid/services/db";

import { recordSecurityEvent } from "#services/ai/security_events";
import { looksLikeHandle, mintHandle } from "#services/ai/tokens";
import { parseSafeUrl, safeFetch, SafeFetchError } from "#services/net/safe_fetch";
import { isVerifiedClient, knownClientDocument } from "#services/oauth/known_clients";
import { isAllowedRedirectUri } from "#services/oauth/redirect_rule";

/**
 * The OAuth clients of the MCP authorization server (`docs/mcp.md` §3.4 `oauth_clients`, §4.1.4,
 * §4.1.6): CIMD documents fetched through `safe_fetch` and cached, and DCR registrations. Global
 * table, `postgres_admin` only.
 */

export interface OAuthClientRow {
    id: number;
    clientId: string;
    kind: "cimd" | "dcr";
    clientName: string;
    clientUri: string | null;
    logoUri: string | null;
    redirectUris: string[];
    applicationType: "native" | "web";
    verified: boolean;
    blockedAt: Date | null;
    createdAt: Date;
}

export type ClientResolution =
    | { ok: true; client: OAuthClientRow }
    | { ok: false; error: "invalid_client" | "client_blocked" | "temporarily_unavailable" };

/** CIMD bounds (§4.1.6). */
export const CIMD_LIMITS = {
    maxBytes: 16 * 1024,
    maxConcurrent: 8,
    failureCacheMs: 5 * 60 * 1000,
    minCacheSeconds: 5 * 60,
    maxCacheSeconds: 24 * 60 * 60,
    maxUrlLength: 2048,
    /** How long a known client's reviewed copy stands in before the live document is tried again. */
    knownCopyCacheSeconds: 60 * 60,
} as const;

interface ClientDbRow {
    id: number | string;
    client_id: string;
    kind: string;
    client_name: string;
    client_uri: string | null;
    logo_uri: string | null;
    redirect_uris: unknown;
    application_type: string;
    verified: boolean;
    blocked_at: Date | null;
    created_at: Date;
    metadata_expires_at: Date | null;
    fetch_failed_until: Date | null;
}

function admin() {
    return db.connection("postgres_admin");
}

function stringArray(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function toRow(row: ClientDbRow): OAuthClientRow {
    return {
        id: Number(row.id),
        clientId: row.client_id,
        kind: row.kind === "dcr" ? "dcr" : "cimd",
        clientName: row.client_name,
        clientUri: row.client_uri,
        logoUri: row.logo_uri,
        redirectUris: stringArray(row.redirect_uris),
        applicationType: row.application_type === "web" ? "web" : "native",
        verified: row.verified === true,
        blockedAt: row.blocked_at,
        createdAt: row.created_at,
    };
}

async function findRow(clientId: string): Promise<ClientDbRow | null> {
    return ((await admin().from("oauth_clients").where("client_id", clientId).first()) as ClientDbRow | null) ?? null;
}

/** A client by its row id, or `null`. */
export async function findClientById(id: number): Promise<OAuthClientRow | null> {
    const row = (await admin().from("oauth_clients").where("id", id).first()) as ClientDbRow | null;
    return row ? toRow(row) : null;
}

/** Whether `raw` has the shape of a CIMD client id: an `https` URL on 443 with a path, no fragment. */
export function isCimdClientId(raw: unknown): raw is string {
    if (typeof raw !== "string" || raw.length > CIMD_LIMITS.maxUrlLength || raw.includes("#")) return false;
    try {
        const url = parseSafeUrl(raw);
        return url.pathname !== "" && url.pathname !== "/";
    } catch {
        return false;
    }
}

/** Failed fetches of URLs that have no row yet (a row carries `fetch_failed_until` instead). */
const failedUrls = new Map<string, number>();
const FAILED_URLS_MAX = 1000;
let inFlight = 0;

function rememberFailure(url: string): void {
    if (failedUrls.size >= FAILED_URLS_MAX) {
        const oldest = failedUrls.keys().next().value;
        if (oldest !== undefined) failedUrls.delete(oldest);
    }
    failedUrls.set(url, Date.now() + CIMD_LIMITS.failureCacheMs);
}

/** Test seam: forgets the in-process negative cache. */
export function resetCimdState(): void {
    failedUrls.clear();
    inFlight = 0;
}

/** Seconds the fetched document may be cached for (HTTP `Cache-Control` max-age, clamped). */
export function cacheSeconds(cacheControl: string | undefined): number {
    const match = /(?:^|,)\s*max-age\s*=\s*(\d+)/i.exec(cacheControl ?? "");
    const wanted = match ? Number(match[1]) : 0;
    return Math.min(CIMD_LIMITS.maxCacheSeconds, Math.max(CIMD_LIMITS.minCacheSeconds, wanted));
}

interface CimdDocument {
    clientName: string;
    clientUri: string | null;
    logoUri: string | null;
    redirectUris: string[];
    applicationType: "native" | "web";
}

function optionalHttpsUrl(value: unknown): string | null {
    if (typeof value !== "string" || value.length > CIMD_LIMITS.maxUrlLength) return null;
    try {
        return new URL(value).protocol === "https:" ? value : null;
    } catch {
        return null;
    }
}

/** Validates a fetched CIMD document against its URL (§4.1.6), or `null` when it is not acceptable. */
export function validateCimdDocument(url: string, doc: unknown): CimdDocument | null {
    if (typeof doc !== "object" || doc === null || Array.isArray(doc)) return null;
    const value = doc as Record<string, unknown>;
    if (value.client_id !== url) return null;
    const redirects = value.redirect_uris;
    if (!Array.isArray(redirects) || redirects.length === 0 || redirects.length > 20) return null;
    if (!redirects.every((uri) => isAllowedRedirectUri(uri))) return null;
    if (value.token_endpoint_auth_method !== undefined && value.token_endpoint_auth_method !== "none") return null;
    const name = typeof value.client_name === "string" ? value.client_name.trim() : "";
    if (name.length === 0 || name.length > 200) return null;
    return {
        clientName: name,
        clientUri: optionalHttpsUrl(value.client_uri),
        logoUri: optionalHttpsUrl(value.logo_uri),
        redirectUris: redirects as string[],
        applicationType: value.application_type === "web" ? "web" : "native",
    };
}

async function markFailed(url: string, existing: ClientDbRow | null, reason: string, ip: string | null): Promise<void> {
    if (existing) {
        await admin()
            .from("oauth_clients")
            .where("id", existing.id)
            .update({ fetch_failed_until: new Date(Date.now() + CIMD_LIMITS.failureCacheMs), updated_at: new Date() });
    } else {
        rememberFailure(url);
    }
    recordSecurityEvent({
        event: "client_fetch_failed",
        reason,
        clientId: existing ? Number(existing.id) : null,
        ip,
        detail: { client_id: url },
    });
}

/** Fetches and validates the CIMD document at `url`; the reason string on failure. */
async function fetchDocument(url: string): Promise<{ doc: CimdDocument; raw: unknown; maxAge: number } | { failure: string }> {
    let response;
    try {
        response = await safeFetch(url, { maxBytes: CIMD_LIMITS.maxBytes, accept: "application/json" });
    } catch (error) {
        return { failure: error instanceof SafeFetchError ? error.reason : "network" };
    }
    if (response.status !== 200) return { failure: `status_${response.status}` };
    const type = (response.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
    if (type !== "application/json") return { failure: "content_type" };
    let raw: unknown;
    try {
        raw = JSON.parse(response.body.toString("utf8"));
    } catch {
        return { failure: "json" };
    }
    const doc = validateCimdDocument(url, raw);
    if (doc === null) return { failure: "document" };
    return { doc, raw, maxAge: cacheSeconds(response.headers["cache-control"]) };
}

/** A known client's reviewed document copy (`KNOWN_CLIENT_DOCUMENTS`), validated like a live one. */
function knownCopy(url: string): { doc: CimdDocument; raw: unknown; maxAge: number } | null {
    const raw = knownClientDocument(url);
    if (raw === null) return null;
    const doc = validateCimdDocument(url, raw);
    return doc === null ? null : { doc, raw, maxAge: CIMD_LIMITS.knownCopyCacheSeconds };
}

/**
 * The CIMD client behind `url` (§4.1.6): the cached row while its document is fresh, else a fetch
 * (no redirects, `application/json`, 16 KB, at most 8 at once), validated and upserted. A failed
 * fetch answers `invalid_client` and is not retried for five minutes, except for a known client
 * (`KNOWN_CLIENT_DOCUMENTS`): its reviewed copy stands in for an hour and the fetch is retried after.
 */
export async function resolveCimdClient(url: string, ip: string | null = null): Promise<ClientResolution> {
    const existing = await findRow(url);
    if (existing && existing.kind !== "cimd") return { ok: false, error: "invalid_client" };
    if (existing?.blocked_at) return { ok: false, error: "client_blocked" };
    const now = Date.now();
    if (existing?.metadata_expires_at && existing.metadata_expires_at.getTime() > now) {
        return { ok: true, client: toRow(existing) };
    }
    const known = knownClientDocument(url) !== null;
    if (!known && existing?.fetch_failed_until && existing.fetch_failed_until.getTime() > now) {
        return { ok: false, error: "invalid_client" };
    }
    const failedUntil = failedUrls.get(url);
    if (!known && !existing && failedUntil !== undefined) {
        if (failedUntil > now) return { ok: false, error: "invalid_client" };
        failedUrls.delete(url);
    }
    if (inFlight >= CIMD_LIMITS.maxConcurrent) return { ok: false, error: "temporarily_unavailable" };

    inFlight += 1;
    let fetched: Awaited<ReturnType<typeof fetchDocument>>;
    try {
        fetched = await fetchDocument(url);
    } finally {
        inFlight -= 1;
    }
    if ("failure" in fetched) {
        const copy = knownCopy(url);
        if (copy === null) {
            await markFailed(url, existing, fetched.failure, ip);
            return { ok: false, error: "invalid_client" };
        }
        recordSecurityEvent({
            event: "client_fetch_failed",
            reason: fetched.failure,
            clientId: existing ? Number(existing.id) : null,
            ip,
            detail: { client_id: url, used: "known_copy" },
        });
        fetched = copy;
    }

    const { doc, raw, maxAge } = fetched;
    const result = await admin().rawQuery(
        `INSERT INTO oauth_clients
            (client_id, kind, client_name, client_uri, logo_uri, redirect_uris, application_type, verified,
             metadata, metadata_expires_at, fetch_failed_until)
         VALUES (?, 'cimd', ?, NULLIF(?, ''), NULLIF(?, ''), ?::jsonb, ?, ?, ?::jsonb, now() + make_interval(secs => ?), NULL)
         ON CONFLICT (client_id) DO UPDATE SET
            client_name = EXCLUDED.client_name, client_uri = EXCLUDED.client_uri, logo_uri = EXCLUDED.logo_uri,
            redirect_uris = EXCLUDED.redirect_uris, application_type = EXCLUDED.application_type,
            verified = EXCLUDED.verified, metadata = EXCLUDED.metadata,
            metadata_expires_at = EXCLUDED.metadata_expires_at, fetch_failed_until = NULL, updated_at = now()
         WHERE oauth_clients.kind = 'cimd'
         RETURNING *`,
        [
            url,
            doc.clientName,
            doc.clientUri ?? "",
            doc.logoUri ?? "",
            JSON.stringify(doc.redirectUris),
            doc.applicationType,
            isVerifiedClient(url, doc.redirectUris),
            JSON.stringify(raw),
            maxAge,
        ],
    );
    const row = (result.rows as ClientDbRow[])[0];
    if (!row) return { ok: false, error: "invalid_client" };
    if (row.blocked_at) return { ok: false, error: "client_blocked" };
    return { ok: true, client: toRow(row) };
}

/** The DCR client `mcl_…`, or an error. */
export async function resolveDcrClient(clientId: string): Promise<ClientResolution> {
    if (!looksLikeHandle(clientId, "mcl_")) return { ok: false, error: "invalid_client" };
    const row = await findRow(clientId);
    if (!row || row.kind !== "dcr") return { ok: false, error: "invalid_client" };
    if (row.blocked_at) return { ok: false, error: "client_blocked" };
    return { ok: true, client: toRow(row) };
}

/** Resolves any `client_id` the authorize endpoint receives (CIMD URL or `mcl_` handle). */
export async function resolveClient(clientId: unknown, ip: string | null = null): Promise<ClientResolution> {
    if (typeof clientId !== "string") return { ok: false, error: "invalid_client" };
    if (clientId.startsWith("mcl_")) return resolveDcrClient(clientId);
    if (isCimdClientId(clientId)) return resolveCimdClient(clientId, ip);
    return { ok: false, error: "invalid_client" };
}

/** A client already registered (token, revoke): by its `client_id` string, without fetching. */
export async function findClientByClientId(clientId: unknown): Promise<OAuthClientRow | null> {
    if (typeof clientId !== "string" || clientId.length === 0 || clientId.length > CIMD_LIMITS.maxUrlLength) return null;
    const row = await findRow(clientId);
    return row ? toRow(row) : null;
}

export interface DcrRegistration {
    clientName: string;
    redirectUris: string[];
    applicationType: "native" | "web";
    grantTypes: string[];
    clientUri: string | null;
    logoUri: string | null;
    softwareId: string | null;
    softwareVersion: string | null;
}

/** Stores a DCR client (§4.1.4) and answers its row; never verified. */
export async function registerDcrClient(input: DcrRegistration, ip: string | null): Promise<OAuthClientRow> {
    const clientId = mintHandle("mcl_");
    const metadata = {
        client_name: input.clientName,
        redirect_uris: input.redirectUris,
        application_type: input.applicationType,
        grant_types: input.grantTypes,
        client_uri: input.clientUri,
        logo_uri: input.logoUri,
        software_id: input.softwareId,
        software_version: input.softwareVersion,
    };
    const [row] = (await admin()
        .table("oauth_clients")
        .insert({
            client_id: clientId,
            kind: "dcr",
            client_name: input.clientName,
            client_uri: input.clientUri,
            logo_uri: input.logoUri,
            redirect_uris: JSON.stringify(input.redirectUris),
            application_type: input.applicationType,
            verified: false,
            metadata: JSON.stringify(metadata),
            registered_ip: ip && /^[0-9a-fA-F:.]+$/.test(ip) ? ip : null,
        })
        .returning("*")) as ClientDbRow[];
    const client = toRow(row!);
    recordSecurityEvent({ event: "dcr_registered", clientId: client.id, ip, detail: { client_name: input.clientName } });
    return client;
}
