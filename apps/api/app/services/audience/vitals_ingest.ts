import type { QueryClientContract, TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";
import { createHash } from "node:crypto";

import { AUDIENCE_TZ } from "#services/audience/rollup";
import { isBotUserAgent, normalizePath, SESSION_TIMEOUT_MINUTES, visitorHash } from "#services/audience/visit_ingest";
import { keepSample, pageTypeOf, rateVital, type VitalMetric, VITAL_MAX, vitalsSampleRate } from "#services/audience/vitals";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * Web Vitals ingestion (`POST /api/v1/storefront/vitals`). The storefront BFF forwards one batch
 * per page hide: the metrics `web-vitals` measured for this visitor's page views, each with its
 * path. This module samples the batch, re-rates every value, and upserts it on the request
 * transaction (RLS) in one statement.
 *
 * Privacy: same model as pageviews (no IP, no UA stored, query-less path); `target` is a CSS
 * selector of the element behind LCP / INP / CLS, cut to 160 chars, never text content.
 */

export interface VitalSampleInput {
    name: VitalMetric;
    value: number;
    /** `web-vitals`' per-page-view metric id: a re-report of the same view updates its row. */
    id: string;
    path: string;
    nav?: string | null;
    target?: string | null;
}

export interface VitalsBatchInput {
    visitorId: string;
    device: "mobile" | "tablet" | "desktop";
    connection?: string | null;
    userAgent?: string | null;
    metrics: VitalSampleInput[];
    /** Clock seam for tests. */
    at?: Date;
}

export type VitalsOutcome =
    | { recorded: number; sampleRate: number }
    | { recorded: 0; reason: "bot" | "sampled_out" | "empty" | "capped" };

/**
 * The most samples one visitor may store per Tehran day (≈ 50 page views × 5 metrics). A real
 * shopper stays far below it; past it the batch is dropped, so one browser cannot flood a shop's
 * Speed numbers.
 */
export const MAX_VITALS_PER_VISITOR_DAY = 250;

/** Per-process cache of each shop's sampling rate: one PK lookup per shop per hour. */
const RATE_TTL_MS = 60 * 60 * 1000;
const rateCache = new Map<string, { rate: number; until: number }>();

/** Forget the cached rates (tests). */
export function resetVitalsRateCache(): void {
    rateCache.clear();
}

/**
 * A shop's current sampling rate: 100% while its busiest of yesterday / today (rolled-up
 * pageviews) is under 10k, else 25%. Filters the tenant explicitly (correct under RLS and on the
 * admin connection) and is cached in-process for an hour.
 */
export async function sampleRateFor(
    client: QueryClientContract | TransactionClientContract,
    tenantId: number | string | bigint,
    now: Date = new Date(),
): Promise<number> {
    const tenantKey = String(tenantId);
    const cached = rateCache.get(tenantKey);
    if (cached && cached.until > now.getTime()) return cached.rate;
    const today = DateTime.fromJSDate(now, { zone: AUDIENCE_TZ });
    const result = await client.rawQuery<{ rows: Array<{ pageviews: string | number | null }> }>(
        `SELECT MAX(pageviews) AS pageviews FROM analytics_daily
         WHERE tenant_id = ? AND dimension = 'total' AND key = '' AND day IN (?, ?)`,
        [tenantKey, today.minus({ days: 1 }).toISODate()!, today.toISODate()!],
    );
    const rate = vitalsSampleRate(Number(result.rows[0]?.pageviews ?? 0));
    rateCache.set(tenantKey, { rate, until: now.getTime() + RATE_TTL_MS });
    return rate;
}

/** The sampling rate of the request's shop (request transaction, RLS). */
export function currentSampleRate(now: Date = new Date()): Promise<number> {
    return sampleRateFor(currentTrx(), currentTenantId(), now);
}

/** A uniform 32-bit draw for one visitor on one Tehran day. */
export function sampleDraw(hash: string, day: string): number {
    return createHash("sha256").update(`${hash}:${day}`).digest().readUInt32BE(0);
}

/** A selector as stored: trimmed, at most 160 chars, `null` when empty. */
function cleanTarget(target: string | null | undefined): string | null {
    const value = target?.trim();
    return value ? value.slice(0, 160) : null;
}

/**
 * Record one batch. Drops bots and sampled-out visitors, de-duplicates the batch by metric id (the
 * last value wins), refuses a visitor past {@link MAX_VITALS_PER_VISITOR_DAY} samples today, links the
 * visitor's open session when there is one, and upserts the rows: `ON CONFLICT (tenant_id,
 * visitor_hash, metric_id)` keeps the latest value for a metric THIS visitor's browser re-reported
 * (another visitor naming the same metric id gets its own row).
 */
export async function recordVitals(input: VitalsBatchInput): Promise<VitalsOutcome> {
    /** The storefront always forwards the UA; a batch without one is not a browser's. */
    if (!input.userAgent || isBotUserAgent(input.userAgent)) return { recorded: 0, reason: "bot" };
    const at = input.at ?? new Date();
    const tenantId = currentTenantId();
    const hash = visitorHash(tenantId, input.visitorId);
    const day = DateTime.fromJSDate(at, { zone: AUDIENCE_TZ }).toISODate()!;
    const sampleRate = await currentSampleRate(at);
    if (!keepSample(sampleDraw(hash, day), sampleRate)) return { recorded: 0, reason: "sampled_out" };

    const byId = new Map<string, VitalSampleInput>();
    for (const metric of input.metrics) {
        if (!Number.isFinite(metric.value) || metric.value < 0 || metric.value > VITAL_MAX[metric.name]) continue;
        byId.set(metric.id, metric);
    }
    if (byId.size === 0) return { recorded: 0, reason: "empty" };

    const trx = currentTrx();
    const dayStart = DateTime.fromJSDate(at, { zone: AUDIENCE_TZ }).startOf("day").toJSDate();
    const stored = await trx.rawQuery<{ rows: Array<{ n: string | number }> }>(
        `SELECT COUNT(*) AS n FROM analytics_vitals WHERE tenant_id = ? AND visitor_hash = ? AND occurred_at >= ?`,
        [String(tenantId), hash, dayStart],
    );
    if (Number(stored.rows[0]?.n ?? 0) + byId.size > MAX_VITALS_PER_VISITOR_DAY) return { recorded: 0, reason: "capped" };

    const open = await trx.rawQuery<{ rows: Array<{ id: string | number }> }>(
        `SELECT id FROM analytics_sessions
         WHERE tenant_id = ? AND visitor_hash = ? AND last_seen_at >= ?
         ORDER BY last_seen_at DESC LIMIT 1`,
        [String(tenantId), hash, new Date(at.getTime() - SESSION_TIMEOUT_MINUTES * 60_000)],
    );
    const sessionId = open.rows[0] ? Number(open.rows[0].id) : null;

    const rows = [...byId.values()].map((metric) => {
        const path = normalizePath(metric.path);
        return {
            tenant_id: String(tenantId),
            session_id: sessionId,
            visitor_hash: hash,
            metric_id: metric.id,
            occurred_at: at,
            path,
            page_type: pageTypeOf(path),
            metric: metric.name,
            value: metric.name === "CLS" ? Math.round(metric.value * 10_000) / 10_000 : Math.round(metric.value),
            rating: rateVital(metric.name, metric.value),
            nav_type: metric.nav ?? null,
            device: input.device,
            connection: input.connection ?? null,
            target: cleanTarget(metric.target),
        };
    });

    await trx
        .table("analytics_vitals")
        .insert(rows)
        .onConflict(["tenant_id", "visitor_hash", "metric_id"])
        .merge(["value", "rating", "target", "occurred_at"]);

    return { recorded: rows.length, sampleRate };
}
