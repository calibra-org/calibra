import db from "@adonisjs/lucid/services/db";

import type { AttentionShop } from "#services/platform/billing_overview_service";

function admin() {
    return db.connection("postgres_admin");
}

/** Days until a certificate expires at which it starts needing attention. */
const CERT_ATTENTION_DAYS = 21;
const GOING_QUIET_LIMIT = 10;

export type AttentionDomainIssue = "cert_expired" | "cert_expiring" | "tls_failed" | "dns_misconfigured";

/** `AttentionDomain` (spec §4.8). */
export interface AttentionDomain {
    tenant: { id: number; name: string; slug: string; status: string };
    domain: string;
    issue: AttentionDomainIssue;
    cert_expires_at: string | null;
}

/**
 * The single most urgent issue for a custom domain, or null when it's fine. An expired certificate
 * outranks a failed handshake, which outranks bad DNS, which outranks a certificate expiring soon.
 * Unprobed domains (`dns_status = unknown`) aren't flagged — they have no verdict yet.
 */
export function domainIssue(
    row: { dns_status: string; tls_status: string; cert_expires_at: Date | null },
    now: Date,
): AttentionDomainIssue | null {
    const expiresAt = row.cert_expires_at?.getTime() ?? null;
    if (expiresAt !== null && expiresAt <= now.getTime()) return "cert_expired";
    if (row.tls_status === "failed") return "tls_failed";
    if (row.dns_status !== "ok" && row.dns_status !== "unknown") return "dns_misconfigured";
    if (expiresAt !== null && expiresAt - now.getTime() <= CERT_ATTENTION_DAYS * 86_400_000) return "cert_expiring";
    return null;
}

/**
 * Fleet health rollups for the console home: the overview `health` distribution and the `certs` /
 * `going_quiet` sections of `GET /overview/attention`. Archived and deleted shops are excluded
 * everywhere (the hourly job doesn't score archived shops either).
 */
export const HealthOverviewService = {
    /** `{ healthy, warning, critical, unknown }` over live (non-archived) shops; never scored = unknown. */
    async distribution() {
        const rows = (await admin()
            .from("tenants")
            .whereNull("deleted_at")
            .whereNot("status", "archived")
            .select(admin().raw("COALESCE(health_band, 'unknown') AS band"))
            .count("* as n")
            .groupByRaw("COALESCE(health_band, 'unknown')")) as Array<{ band: string; n: string | number }>;
        const out = { healthy: 0, warning: 0, critical: 0, unknown: 0 };
        for (const row of rows) {
            if (row.band in out) out[row.band as keyof typeof out] += Number(row.n);
        }
        return out;
    },

    /** Custom domains with an expiring / expired certificate, failed TLS or bad DNS, most urgent first. */
    async certs(now: Date = new Date()): Promise<AttentionDomain[]> {
        const horizon = new Date(now.getTime() + CERT_ATTENTION_DAYS * 86_400_000).toISOString();
        const rows = await admin()
            .from("tenant_domains as d")
            .join("tenants as t", "t.id", "d.tenant_id")
            .whereNull("t.deleted_at")
            .whereNot("t.status", "archived")
            .where("d.kind", "custom")
            .where((b) =>
                b
                    .where("d.cert_expires_at", "<=", horizon)
                    .orWhere("d.tls_status", "failed")
                    .orWhereNotIn("d.dns_status", ["ok", "unknown"]),
            )
            .select("t.id", "t.name", "t.slug", "t.status", "d.domain", "d.dns_status", "d.tls_status", "d.cert_expires_at")
            .orderByRaw("d.cert_expires_at ASC NULLS LAST, d.domain ASC");
        const rank: Record<AttentionDomainIssue, number> = {
            cert_expired: 0,
            tls_failed: 1,
            dns_misconfigured: 2,
            cert_expiring: 3,
        };
        return rows
            .map((row) => {
                const certExpiresAt = row.cert_expires_at ? new Date(row.cert_expires_at) : null;
                const issue = domainIssue(
                    { dns_status: row.dns_status, tls_status: row.tls_status, cert_expires_at: certExpiresAt },
                    now,
                );
                return issue
                    ? {
                          tenant: { id: Number(row.id), name: row.name, slug: row.slug, status: row.status },
                          domain: String(row.domain),
                          issue,
                          cert_expires_at: certExpiresAt?.toISOString() ?? null,
                      }
                    : null;
            })
            .filter((d): d is AttentionDomain => d !== null)
            .sort((a, b) => rank[a.issue] - rank[b.issue]);
    },

    /**
     * Shops whose latest snapshot carries the `going_quiet` flag, lowest score first (top 10), with
     * the last admin activity so the console can say how long they've been away.
     */
    async goingQuiet(): Promise<AttentionShop[]> {
        const rows = (
            await admin().rawQuery(
                `SELECT t.id, t.name, t.slug, t.status, t.last_admin_activity_at, s.score
                 FROM (
                     SELECT DISTINCT ON (tenant_id) tenant_id, score, signals
                     FROM tenant_health_snapshots
                     ORDER BY tenant_id, day DESC
                 ) s
                 JOIN tenants t ON t.id = s.tenant_id
                 WHERE t.deleted_at IS NULL AND t.status <> 'archived'
                   AND (s.signals -> 'flags') @> '["going_quiet"]'::jsonb
                 ORDER BY s.score ASC NULLS LAST, t.name ASC
                 LIMIT ${GOING_QUIET_LIMIT}`,
            )
        ).rows as Array<Record<string, any>>;
        return rows.map((row) => ({
            tenant: { id: Number(row.id), name: row.name, slug: row.slug, status: row.status },
            ...(row.score === null ? {} : { health_score: Number(row.score) }),
            last_admin_activity_at: row.last_admin_activity_at ? new Date(row.last_admin_activity_at).toISOString() : null,
        }));
    },
};
