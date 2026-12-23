import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";
import { Resolver } from "node:dns/promises";
import tls from "node:tls";

import { shopHostFor } from "#services/platform/domain_suffixes";

export type DnsStatus = "unknown" | "ok" | "mismatch" | "nxdomain" | "error";
export type TlsStatus = "pending" | "active" | "failed";

/** The DNS lookups the probe needs — `node:dns/promises` in production, a stub in tests. */
export interface DnsAdapter {
    resolveCname(host: string): Promise<string[]>;
    resolve4(host: string): Promise<string[]>;
}

/** What a TLS handshake against `host:443` revealed about the served certificate. */
export interface TlsHandshake {
    authorized: boolean;
    authorizationError: string | null;
    validTo: Date | null;
    issuer: string | null;
}

/** Performs the TLS handshake — `node:tls` in production, a stub in tests. Rejects on connect failure. */
export type TlsAdapter = (host: string, timeoutMs: number) => Promise<TlsHandshake>;

export interface ProbeAdapters {
    dns: DnsAdapter;
    tls: TlsAdapter;
}

/** Thrown when a probe overruns its hard budget; the recheck endpoint maps it to 504. */
export class ProbeTimeoutError extends Error {
    readonly code = "E_PROBE_TIMEOUT";
    constructor(ms: number) {
        super(`Domain probe exceeded ${ms}ms`);
    }
}

const DNS_TIMEOUT_MS = 2500;
const TLS_TIMEOUT_MS = 5000;
/** Hard budget for one synchronous recheck (spec §3.4). Mutable so specs can shrink it. */
export const probeLimits = { hardTimeoutMs: 8000 };
/** A freshly attached domain gets this long before a failing check stops reading as "pending". */
const PENDING_GRACE_HOURS = 48;
/** Concurrency for the fleet-wide recheck job. */
const JOB_CONCURRENCY = 4;

/** How long a domain that never worked is still checked every few minutes; after that, once a day. */
const WAITING_DAYS = 14;

function nodeDnsAdapter(): DnsAdapter {
    const resolver = new Resolver({ timeout: DNS_TIMEOUT_MS, tries: 2 });
    return {
        resolveCname: (host) => resolver.resolveCname(host),
        resolve4: (host) => resolver.resolve4(host),
    };
}

const nodeTlsAdapter: TlsAdapter = (host, timeoutMs) =>
    new Promise((resolve, reject) => {
        const socket = tls.connect({ host, port: 443, servername: host, timeout: timeoutMs, rejectUnauthorized: false });
        const fail = (error: Error) => {
            socket.destroy();
            reject(error);
        };
        socket.once("secureConnect", () => {
            const cert = socket.getPeerCertificate();
            const issuer = cert?.issuer
                ? ((cert.issuer as Record<string, string>).O ?? (cert.issuer as Record<string, string>).CN ?? null)
                : null;
            const validTo = cert?.valid_to ? new Date(cert.valid_to) : null;
            const authError = socket.authorizationError;
            resolve({
                authorized: socket.authorized,
                authorizationError: authError ? String(authError) : null,
                validTo: validTo && !Number.isNaN(validTo.getTime()) ? validTo : null,
                issuer,
            });
            socket.end();
        });
        socket.once("timeout", () => fail(new Error(`TLS handshake timed out after ${timeoutMs}ms`)));
        socket.once("error", fail);
    });

const defaultAdapters = (): ProbeAdapters => ({ dns: nodeDnsAdapter(), tls: nodeTlsAdapter });

let activeAdapters: ProbeAdapters | null = null;

/**
 * Swap the network adapters process-wide. The test bootstrap installs an offline stub for the whole
 * run (Japa never touches the network); probe specs install scripted ones. Pass `null` to restore
 * the real `node:dns` / `node:tls` adapters.
 */
export function setDomainProbeAdapters(adapters: ProbeAdapters | null): void {
    activeAdapters = adapters;
}

function currentAdapters(): ProbeAdapters {
    activeAdapters ??= defaultAdapters();
    return activeAdapters;
}

function normalizeHost(host: string): string {
    return host.trim().toLowerCase().replace(/\.$/, "");
}

function errorCode(error: unknown): string | null {
    return typeof error === "object" && error !== null && "code" in error ? String((error as { code: unknown }).code) : null;
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

const NOT_FOUND = new Set(["ENOTFOUND", "ENODATA", "NXDOMAIN"]);

export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ProbeTimeoutError(ms)), ms);
    });
    return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

/** The stored row fields the probe reads. */
export interface ProbeTarget {
    domain: string;
    cnameTarget: string;
    createdAt: Date;
    tlsStatus: TlsStatus;
    verifiedAt: Date | null;
}

/** Everything a probe writes back to `tenant_domains`. */
export interface ProbeResult {
    dnsStatus: DnsStatus;
    tlsStatus: TlsStatus;
    certExpiresAt: Date | null;
    certIssuer: string | null;
    lastCheckError: string | null;
    verifiedAt: Date | null;
    checkedAt: Date;
}

/**
 * Real custom-domain verification (spec §3.4): DNS against the tenant's CNAME target, then a TLS
 * handshake for the certificate's validity, expiry and issuer. All network I/O goes through
 * injectable {@link ProbeAdapters} with per-step timeouts, so request handlers only ever await a
 * bounded probe (recheck) and the fleet sweep runs in the worker (`DomainsRecheckJob`).
 *
 *  1. DNS — a CNAME equal to the target is `ok`; a different CNAME is `mismatch`. Without a CNAME
 *     the A records are compared with the target's: overlap is `ok`, none is `mismatch`.
 *     `ENOTFOUND` / `ENODATA` read as `nxdomain`, anything else as `error`.
 *  2. TLS (only when DNS is ok) — authorized and unexpired → `active` (and `verified_at` stamped
 *     once); an unauthorized / expired certificate or a failed handshake → `failed`.
 *  3. A failing domain attached under 48h ago stays `pending`; a never-verified domain whose DNS
 *     isn't pointed yet also stays `pending` (the health score's "pending > 48h" rule catches it),
 *     while a previously working domain whose DNS broke turns `failed`.
 */
export class DomainProbeService {
    constructor(private readonly adapters?: ProbeAdapters) {}

    private get io(): ProbeAdapters {
        return this.adapters ?? currentAdapters();
    }

    async checkDns(domain: string, target: string): Promise<{ status: DnsStatus; error: string | null }> {
        const host = normalizeHost(domain);
        const wanted = normalizeHost(target);
        try {
            const cnames = (await this.io.dns.resolveCname(host)).map(normalizeHost);
            if (cnames.includes(wanted)) return { status: "ok", error: null };
            if (cnames.length > 0) return { status: "mismatch", error: `CNAME points to ${cnames[0]}, expected ${wanted}` };
        } catch (error) {
            const code = errorCode(error);
            if (code === "ENOTFOUND" || code === "NXDOMAIN") return { status: "nxdomain", error: `${host} does not resolve` };
            if (code !== "ENODATA") return { status: "error", error: errorMessage(error) };
        }
        try {
            const mine = await this.io.dns.resolve4(host);
            let theirs: string[];
            try {
                theirs = await this.io.dns.resolve4(wanted);
            } catch (error) {
                return { status: "error", error: `CNAME target ${wanted} does not resolve: ${errorMessage(error)}` };
            }
            if (mine.some((ip) => theirs.includes(ip))) return { status: "ok", error: null };
            return { status: "mismatch", error: `A records (${mine.join(", ")}) don't match ${wanted}` };
        } catch (error) {
            if (NOT_FOUND.has(errorCode(error) ?? "")) return { status: "nxdomain", error: `${host} has no CNAME or A record` };
            return { status: "error", error: errorMessage(error) };
        }
    }

    /** Probe one domain without persisting. Never throws for network failures — they become statuses. */
    async probe(target: ProbeTarget, now: Date = new Date()): Promise<ProbeResult> {
        const young = now.getTime() - target.createdAt.getTime() < PENDING_GRACE_HOURS * 3_600_000;
        const dns = await this.checkDns(target.domain, target.cnameTarget);
        const base = { dnsStatus: dns.status, checkedAt: now, verifiedAt: target.verifiedAt };

        if (dns.status !== "ok") {
            const neverVerified = target.verifiedAt === null && target.tlsStatus !== "active";
            return {
                ...base,
                tlsStatus: young || neverVerified ? "pending" : "failed",
                certExpiresAt: null,
                certIssuer: null,
                lastCheckError: dns.error,
            };
        }

        let handshake: TlsHandshake;
        try {
            handshake = await this.io.tls(normalizeHost(target.domain), TLS_TIMEOUT_MS);
        } catch (error) {
            return {
                ...base,
                tlsStatus: young ? "pending" : "failed",
                certExpiresAt: null,
                certIssuer: null,
                lastCheckError: `TLS: ${errorMessage(error)}`,
            };
        }
        const expired = handshake.validTo !== null && handshake.validTo.getTime() <= now.getTime();
        const cert = { certExpiresAt: handshake.validTo, certIssuer: handshake.issuer };
        if (handshake.authorized && !expired) {
            return { ...base, ...cert, tlsStatus: "active", lastCheckError: null, verifiedAt: target.verifiedAt ?? now };
        }
        const reason = expired ? "certificate expired" : (handshake.authorizationError ?? "certificate not trusted");
        return { ...base, ...cert, tlsStatus: young ? "pending" : "failed", lastCheckError: `TLS: ${reason}` };
    }

    /**
     * Probe a stored custom domain by id and persist the verdict. Returns `null` for unknown or
     * subdomain rows (wildcard subdomains are covered by the edge certificate and never probed).
     */
    async probeAndPersist(domainId: number, now: Date = new Date()): Promise<ProbeResult | null> {
        const admin = db.connection("postgres_admin");
        const row = await admin.from("tenant_domains").where("id", domainId).first();
        if (!row || row.kind !== "custom") return null;
        const target = await cnameTargetFor(Number(row.tenant_id));
        const result = await this.probe(
            {
                domain: String(row.domain),
                cnameTarget: target,
                createdAt: new Date(row.created_at),
                tlsStatus: row.tls_status,
                verifiedAt: row.verified_at ? new Date(row.verified_at) : null,
            },
            now,
        );
        await admin
            .from("tenant_domains")
            .where("id", domainId)
            .update({
                dns_status: result.dnsStatus,
                dns_checked_at: result.checkedAt,
                tls_status: result.tlsStatus,
                cert_expires_at: result.certExpiresAt,
                cert_issuer: result.certIssuer?.slice(0, 255) ?? null,
                last_check_error: result.lastCheckError,
                last_checked_at: result.checkedAt,
                verified_at: result.verifiedAt,
                updated_at: DateTime.utc().toSQL(),
            });
        return result;
    }

    /**
     * Fleet sweep: probe every custom domain of a non-deleted tenant, {@link JOB_CONCURRENCY} at a time.
     * `waitingOnly` keeps to domains added in the last {@link WAITING_DAYS} days that do not work yet;
     * the handshake is also what makes the edge ask for a certificate once DNS points here.
     */
    async recheckAll(
        now: Date = new Date(),
        options: { waitingOnly?: boolean } = {},
    ): Promise<{ probed: number; failed: number; tenantIds: number[] }> {
        const rows = await db
            .connection("postgres_admin")
            .from("tenant_domains as d")
            .join("tenants as t", "t.id", "d.tenant_id")
            .whereNull("t.deleted_at")
            .where("d.kind", "custom")
            .if(options.waitingOnly === true, (query) =>
                query
                    .whereNot("d.tls_status", "active")
                    .where("d.created_at", ">", new Date(now.getTime() - WAITING_DAYS * 86_400_000)),
            )
            .select("d.id", "d.tenant_id")
            .orderBy("d.id");
        const queue = [...rows];
        let probed = 0;
        let failed = 0;
        const worker = async () => {
            for (let row = queue.shift(); row; row = queue.shift()) {
                try {
                    const result = await this.probeAndPersist(Number(row.id), now);
                    if (result) probed += 1;
                } catch {
                    failed += 1;
                }
            }
        };
        await Promise.all(Array.from({ length: JOB_CONCURRENCY }, worker));
        return { probed, failed, tenantIds: [...new Set(rows.map((r) => Number(r.tenant_id)))] };
    }
}

/** The server's IPv4 address as DNS answers it for `host`, for the A record of a bare domain; `null` when the lookup fails. */
export async function serverAddress(host: string): Promise<string | null> {
    try {
        return (await currentAdapters().dns.resolve4(normalizeHost(host)))[0] ?? null;
    } catch {
        return null;
    }
}

/**
 * The CNAME target a tenant's custom domains must point at: its primary subdomain (falling back to
 * any primary row, then the conventional `<slug>.<SHOP_DOMAIN_SUFFIX>`).
 */
export async function cnameTargetFor(tenantId: number): Promise<string> {
    const admin = db.connection("postgres_admin");
    const primary = await admin
        .from("tenant_domains")
        .where("tenant_id", tenantId)
        .where("is_primary", true)
        .orderByRaw("CASE WHEN kind = 'subdomain' THEN 0 ELSE 1 END")
        .first();
    if (primary) return String(primary.domain);
    const tenant = await admin.from("tenants").where("id", tenantId).select("slug").first();
    return shopHostFor(String(tenant?.slug ?? "unknown"));
}
