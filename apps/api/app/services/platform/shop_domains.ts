import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";
import { domainToASCII } from "node:url";

import { PlatformError } from "#exceptions/platform_error";
import { CacheInvalidation } from "#services/cache_invalidation";
import {
    cnameTargetFor,
    DomainProbeService,
    probeLimits,
    ProbeTimeoutError,
    withTimeout,
} from "#services/platform/domain_probe_service";
import { isPlatformManagedDomain } from "#services/platform/domain_suffixes";
import { HealthScoreService } from "#services/platform/health_score_service";
import { invalidateTenantResolution } from "#services/platform/tenant_cache";

/** The custom domains one shop may hold: an address with and without `www`, and a few spares. */
export const MAX_CUSTOM_DOMAINS = 5;

const HOSTNAME = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+(xn--[a-z0-9-]{2,59}|[a-z]{2,63})$/;

/** Second-level labels registries sell names under (`shop.co.ir`, `shop.com.tr`). */
const REGISTRY_LABELS = new Set(["co", "com", "net", "org", "gov", "ac", "edu", "sch", "id"]);

/** A `tenant_domains` row as the admin connection reads it. */
export interface DomainRow {
    id: number | string;
    tenant_id: number | string;
    domain: string;
    kind: "subdomain" | "custom";
    is_primary: boolean;
    dns_status: string;
    tls_status: string;
    verified_at: Date | string | null;
    last_checked_at: Date | string | null;
}

/** The DNS record a domain needs. `value` is null when the address could not be read just now. */
export interface DomainRecord {
    type: "CNAME" | "A";
    name: string;
    value: string | null;
}

function admin() {
    return db.connection("postgres_admin");
}

/**
 * What a person types or pastes (`https://WWW.Shop.ir/fa`, a Persian domain name) as the bare ASCII
 * host; `null` when no hostname is in it.
 */
export function normalizeDomainInput(raw: string): string | null {
    const host = raw
        .trim()
        .replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
        .replace(/[/?#].*$/, "")
        .replace(/:\d+$/, "")
        .replace(/\.$/, "");
    const ascii = domainToASCII(host).toLowerCase();
    return HOSTNAME.test(ascii) ? ascii : null;
}

/** The part of a host that is registered (`www.shop.co.ir` → `shop.co.ir`). */
export function registeredDomain(host: string): string {
    const labels = host.split(".");
    const country = (labels.at(-1) ?? "").length === 2;
    const take = labels.length > 2 && country && REGISTRY_LABELS.has(labels.at(-2) ?? "") ? 3 : 2;
    return labels.slice(-take).join(".");
}

/** A bare domain cannot carry a CNAME, so it needs an A record to the server; anything below it a CNAME. */
export function recordFor(domain: string, target: string, address: string | null): DomainRecord {
    const root = registeredDomain(domain);
    if (domain === root) return { type: "A", name: "@", value: address };
    return { type: "CNAME", name: domain.slice(0, -(root.length + 1)), value: target };
}

/** Every address the shop answers on, its Raayti address first. */
export async function domainsOf(tenantId: number): Promise<DomainRow[]> {
    return admin().from("tenant_domains").where("tenant_id", tenantId).orderByRaw("(kind = 'subdomain') DESC, id ASC");
}

async function customDomain(tenantId: number, id: unknown): Promise<DomainRow> {
    const numeric = Number(id);
    const row = Number.isSafeInteger(numeric)
        ? await admin().from("tenant_domains").where("id", numeric).where("tenant_id", tenantId).where("kind", "custom").first()
        : null;
    if (!row) throw new PlatformError(404, "E_DOMAIN_NOT_FOUND", "Domain not found");
    return row;
}

/** The shop answers on other hosts now: drop resolution and its storefront pages (canonical links carry the host). */
async function domainsChanged(tenantId: number): Promise<void> {
    await invalidateTenantResolution();
    await CacheInvalidation.tenantChanged(tenantId);
}

const taken = () => new PlatformError(409, "E_DOMAIN_TAKEN", "Domain already attached", { field: "domain" });

/**
 * Whether another shop's claim on a domain may be dropped: it never worked and its DNS still does not
 * point here. Typing someone else's domain therefore never keeps its owner from using it.
 */
async function isIdleClaim(row: DomainRow): Promise<boolean> {
    if (row.kind !== "custom" || row.verified_at !== null || row.tls_status === "active") return false;
    const { status } = await new DomainProbeService().checkDns(row.domain, await cnameTargetFor(Number(row.tenant_id)));
    return status === "nxdomain" || status === "mismatch";
}

/**
 * Connects a custom domain to a shop: the row alone lets the edge serve the host and ask for its
 * certificate once DNS points here. `selfServe` is a shop member's request, which is capped and may
 * replace another shop's idle claim; an operator's is neither.
 */
export async function attachDomain(tenantId: number, domain: string, options: { selfServe?: boolean } = {}): Promise<DomainRow> {
    if (isPlatformManagedDomain(domain)) {
        throw new PlatformError(422, "E_DOMAIN_RESERVED", "Domain belongs to the platform", { field: "domain" });
    }
    const clash: DomainRow | null = await admin().from("tenant_domains").where("domain", domain).first();
    const replace =
        clash !== null && options.selfServe === true && Number(clash.tenant_id) !== tenantId && (await isIdleClaim(clash));
    if (clash !== null && !replace) {
        const own = options.selfServe === true && Number(clash.tenant_id) === tenantId;
        throw own ? new PlatformError(409, "E_DOMAIN_ADDED", "Domain is already on this shop", { field: "domain" }) : taken();
    }
    const now = DateTime.utc().toSQL()!;
    const row = await admin().transaction(async (trx) => {
        if (options.selfServe) {
            await trx.rawQuery("SELECT pg_advisory_xact_lock(hashtext('shop_domains'), ?)", [tenantId]);
            const [held] = await trx.from("tenant_domains").where("tenant_id", tenantId).where("kind", "custom").count("* as n");
            if (Number(held.n) >= MAX_CUSTOM_DOMAINS) {
                throw new PlatformError(422, "E_DOMAIN_LIMIT", "Too many domains", { max: MAX_CUSTOM_DOMAINS, field: "domain" });
            }
        }
        if (replace) await trx.from("tenant_domains").where("id", clash!.id).whereNull("verified_at").delete();
        const rows = await trx
            .table("tenant_domains")
            .insert({
                tenant_id: tenantId,
                domain,
                kind: "custom",
                is_primary: false,
                tls_status: "pending",
                created_at: now,
                updated_at: now,
            })
            .onConflict("domain")
            .ignore()
            .returning("*");
        if (rows.length === 0) throw taken();
        return rows[0] as DomainRow;
    });
    await domainsChanged(tenantId);
    if (replace) await CacheInvalidation.tenantChanged(Number(clash!.tenant_id));
    return row;
}

/** Disconnects a custom domain. The Raayti address is not one, so it always stays. */
export async function detachDomain(tenantId: number, id: unknown): Promise<DomainRow> {
    const row = await customDomain(tenantId, id);
    await admin().from("tenant_domains").where("id", row.id).delete();
    await domainsChanged(tenantId);
    return row;
}

/** Checks DNS and the certificate now. The first check after DNS points here is also what makes the edge issue one. */
export async function recheckDomain(tenantId: number, id: unknown): Promise<DomainRow> {
    const row = await customDomain(tenantId, id);
    try {
        await withTimeout(new DomainProbeService().probeAndPersist(Number(row.id)), probeLimits.hardTimeoutMs);
    } catch (error) {
        if (error instanceof ProbeTimeoutError) {
            throw new PlatformError(504, "E_PROBE_TIMEOUT", "The domain check timed out. Try again shortly.");
        }
        throw error;
    }
    await new HealthScoreService().recompute(tenantId);
    const after = await customDomain(tenantId, id);
    if (after.tls_status !== row.tls_status) await domainsChanged(tenantId);
    return after;
}

/**
 * Makes a working custom domain the one links use (`resolveStorefrontUrl`). Only customs compete: the
 * Raayti address keeps its own flag, since custom domains and payment callbacks point at it.
 */
export async function makeMainDomain(tenantId: number, id: unknown): Promise<{ row: DomainRow; changed: boolean }> {
    const row = await customDomain(tenantId, id);
    if (row.tls_status !== "active") throw new PlatformError(409, "E_DOMAIN_NOT_READY", "The domain is not working yet");
    if (row.is_primary) return { row, changed: false };
    await admin().transaction(async (trx) => {
        const now = DateTime.utc().toSQL()!;
        const customs = () => trx.from("tenant_domains").where("tenant_id", tenantId).where("kind", "custom");
        await customs().where("is_primary", true).update({ is_primary: false, updated_at: now });
        await customs().where("id", row.id).update({ is_primary: true, updated_at: now });
    });
    await domainsChanged(tenantId);
    return { row: { ...row, is_primary: true }, changed: true };
}
