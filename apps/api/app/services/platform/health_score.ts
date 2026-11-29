/**
 * Pure health-score math (spec §7) — no I/O, so every threshold is table-testable. The loader in
 * `health_score_service.ts` gathers the inputs in grouped SQL and feeds them here.
 *
 *   score = round( Σ weightᵢ·scoreᵢ / Σ weightᵢ ) over the AVAILABLE signals (renormalized)
 *   bands: ≥ 75 healthy · 50–74 warning · < 50 critical · no signal → null / unknown
 *   critical caps: `primary_domain_down`, `cert_expired` or `error_spike` cap the score at 49
 *
 * Billing is deliberately not an input — health is operational; billing sits beside it.
 */

export type HealthBand = "healthy" | "warning" | "critical" | "unknown";
export type SignalKey = "domains" | "activity" | "errors" | "limits";

export interface HealthSignal {
    key: SignalKey;
    score: number | null;
    weight: number;
    inputs: Record<string, number | string | null>;
    flags: string[];
    unavailable_reason?: string;
}

export interface HealthResult {
    score: number | null;
    band: HealthBand;
    signals: HealthSignal[];
    flags: string[];
}

export const HEALTH_WEIGHTS: Record<SignalKey, number> = { domains: 25, activity: 30, errors: 25, limits: 20 };
/** Bumped whenever weights / thresholds change; stored on every snapshot. */
export const HEALTH_VERSION = 1;
const CRITICAL_FLAGS = new Set(["primary_domain_down", "cert_expired", "error_spike"]);
const DAY_MS = 86_400_000;

/** Score cut-offs (lower is worse): below `warning` is a warning, below `critical` is critical. */
export const HEALTH_BANDS = { warning: 75, critical: 50 } as const;

export function bandFor(score: number | null): HealthBand {
    if (score === null) return "unknown";
    if (score >= HEALTH_BANDS.warning) return "healthy";
    if (score >= HEALTH_BANDS.critical) return "warning";
    return "critical";
}

/* ───────────────────────────── Domains & SSL (25) ───────────────────────────── */

export interface DomainInput {
    domain: string;
    isPrimary: boolean;
    dnsStatus: string;
    tlsStatus: string;
    createdAt: Date;
    certExpiresAt: Date | null;
}

/**
 * Per custom domain: start at 100; DNS mismatch / nxdomain −50, DNS error −20; TLS failed −60;
 * still pending > 48h after attach −30; certificate ≤ 7d −50, ≤ 21d −20, expired → 0. Floor 0.
 * Signal = the worst domain. No custom domains = 100.
 */
export function scoreDomains(domains: DomainInput[], now: Date): HealthSignal {
    const flags = new Set<string>();
    let worst: { domain: string; score: number } | null = null;
    let minCertDays: number | null = null;
    let failing = 0;

    for (const d of domains) {
        let score = 100;
        const dnsBad = d.dnsStatus === "mismatch" || d.dnsStatus === "nxdomain";
        if (dnsBad) {
            score -= 50;
            flags.add("dns_misconfigured");
        } else if (d.dnsStatus === "error") {
            score -= 20;
        }
        if (d.tlsStatus === "failed") score -= 60;
        if (d.tlsStatus === "pending" && now.getTime() - d.createdAt.getTime() > 48 * 3_600_000) score -= 30;
        if (d.certExpiresAt) {
            const days = Math.floor((d.certExpiresAt.getTime() - now.getTime()) / DAY_MS);
            minCertDays = minCertDays === null ? days : Math.min(minCertDays, days);
            if (d.certExpiresAt.getTime() <= now.getTime()) {
                score = 0;
                flags.add("cert_expired");
            } else if (days <= 7) {
                score -= 50;
                flags.add("cert_expiring");
            } else if (days <= 21) {
                score -= 20;
                flags.add("cert_expiring");
            }
        }
        score = Math.max(0, score);
        if (score < 100) failing += 1;
        const down = d.tlsStatus === "failed" || dnsBad || d.dnsStatus === "error";
        if (d.isPrimary && down) flags.add("primary_domain_down");
        if (!worst || score < worst.score) worst = { domain: d.domain, score };
    }

    return {
        key: "domains",
        weight: HEALTH_WEIGHTS.domains,
        score: worst?.score ?? 100,
        inputs: {
            custom_domains: domains.length,
            failing_domains: failing,
            worst_domain: worst && worst.score < 100 ? worst.domain : null,
            min_cert_days: minCertDays,
        },
        flags: [...flags],
    };
}

/* ───────────────────────────── Activity (30) ───────────────────────────── */

export interface ActivityInput {
    shopCreatedAt: Date;
    lastAdminActivityAt: Date | null;
    /** Orders over the last 14 days (today included). */
    orders14d: number;
    /** Orders over days 15–56 back (the 6-week baseline window). */
    ordersBaselineWindow: number;
    adminLogins14d: number;
}

export function recencyScore(daysSinceActivity: number | null): number {
    if (daysSinceActivity === null) return 0;
    if (daysSinceActivity <= 3) return 100;
    if (daysSinceActivity <= 7) return 80;
    if (daysSinceActivity <= 14) return 55;
    if (daysSinceActivity <= 30) return 25;
    return 0;
}

export function trendScore(orders14d: number, baseline: number): { score: number; ratio: number | null } {
    if (baseline < 3) return { score: orders14d >= 1 ? 75 : 45, ratio: null };
    const ratio = orders14d / baseline;
    if (ratio >= 0.8) return { score: 100, ratio };
    if (ratio >= 0.5) return { score: 70, ratio };
    if (ratio >= 0.25) return { score: 40, ratio };
    return { score: 10, ratio };
}

/**
 * Unavailable for shops under 14 days old. Recency R from days since the last admin activity
 * (null → treated as > 30 days); orders trend T from the last 14 days against a baseline of days
 * 15–56 ÷ 3. Signal = 0.5R + 0.5T. `going_quiet` when the trend ratio < 0.5 (baseline ≥ 3) or
 * the admin has been away more than 14 days.
 */
export function scoreActivity(input: ActivityInput, now: Date): HealthSignal {
    const ageDays = Math.floor((now.getTime() - input.shopCreatedAt.getTime()) / DAY_MS);
    const daysAway = input.lastAdminActivityAt
        ? Math.max(0, Math.floor((now.getTime() - input.lastAdminActivityAt.getTime()) / DAY_MS))
        : null;
    const baseline = input.ordersBaselineWindow / 3;
    const inputs = {
        shop_age_days: ageDays,
        days_since_admin_activity: daysAway,
        last_admin_activity_at: input.lastAdminActivityAt?.toISOString() ?? null,
        orders_14d: input.orders14d,
        orders_baseline_14d: Math.round(baseline * 10) / 10,
        admin_logins_14d: input.adminLogins14d,
    };
    if (ageDays < 14) {
        return {
            key: "activity",
            weight: HEALTH_WEIGHTS.activity,
            score: null,
            inputs,
            flags: [],
            unavailable_reason: "new_shop",
        };
    }
    const r = recencyScore(daysAway);
    const trend = trendScore(input.orders14d, baseline);
    const flags: string[] = [];
    const away = daysAway === null || daysAway > 14;
    if ((trend.ratio !== null && trend.ratio < 0.5) || away) flags.push("going_quiet");
    return {
        key: "activity",
        weight: HEALTH_WEIGHTS.activity,
        score: Math.round(0.5 * r + 0.5 * trend.score),
        inputs: {
            ...inputs,
            orders_ratio: trend.ratio === null ? null : Math.round(trend.ratio * 100) / 100,
            recency_score: r,
            trend_score: trend.score,
        },
        flags,
    };
}

/* ───────────────────────────── Errors & jobs (25) ───────────────────────────── */

export interface ErrorsInput {
    /** Requests over today + yesterday. */
    requests: number;
    errors5xx: number;
    /** Product imports / exports with status `failed` over the last 7 days. */
    jobsFailed: number;
    /** … with status `completed_with_errors`. */
    jobsPartial: number;
}

export function errorRateScore(rate: number): number {
    if (rate <= 0.005) return 100;
    if (rate <= 0.02) return 75;
    if (rate <= 0.05) return 40;
    return 0;
}

export function jobsScore(weightedFailures: number): number {
    if (weightedFailures === 0) return 100;
    if (weightedFailures <= 1) return 70;
    if (weightedFailures <= 3) return 40;
    return 10;
}

/**
 * Error rate E only with ≥ 50 requests (else that half is unavailable). `error_spike` at ≥ 10%
 * over ≥ 200 requests. Jobs J from f = failed + 0.5 × completed_with_errors; `jobs_failing` at
 * f ≥ 2. Signal = 0.6E + 0.4J, or J alone when E is unavailable.
 */
export function scoreErrors(input: ErrorsInput): HealthSignal {
    const flags: string[] = [];
    const f = input.jobsFailed + 0.5 * input.jobsPartial;
    const j = jobsScore(f);
    if (f >= 2) flags.push("jobs_failing");
    const rate = input.requests > 0 ? input.errors5xx / input.requests : 0;
    const inputs: Record<string, number | string | null> = {
        requests: input.requests,
        errors_5xx: input.errors5xx,
        error_rate_pct: input.requests > 0 ? Math.round(rate * 1000) / 10 : null,
        jobs_failed: input.jobsFailed,
        jobs_partial: input.jobsPartial,
        jobs_score: j,
    };
    if (input.requests < 50) {
        return {
            key: "errors",
            weight: HEALTH_WEIGHTS.errors,
            score: j,
            inputs: { ...inputs, error_score: null, error_rate_unavailable: "low_traffic" },
            flags,
        };
    }
    const e = errorRateScore(rate);
    if (rate >= 0.1 && input.requests >= 200) flags.push("error_spike");
    return {
        key: "errors",
        weight: HEALTH_WEIGHTS.errors,
        score: Math.round(0.6 * e + 0.4 * j),
        inputs: { ...inputs, error_score: e },
        flags,
    };
}

/* ───────────────────────────── Plan limits (20) ───────────────────────────── */

export const LIMIT_KEYS = ["max_products", "max_orders_per_month", "max_staff", "max_storage_bytes"] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number];

export function usageScore(ratio: number): number {
    if (ratio < 0.8) return 100;
    if (ratio < 0.9) return 70;
    if (ratio < 1) return 40;
    return 10;
}

/**
 * For each cap present: u = used / cap → < 0.8 → 100, < 0.9 → 70, < 1 → 40, ≥ 1 → 10. Signal =
 * the worst cap; no caps = 100. Flags `near_limit:<key>` (u ≥ 0.8) and `over_limit:<key>` (u ≥ 1),
 * `<key>` being the limit key without its `max_` prefix. Limits aren't enforced — over-limit is an
 * upsell cue, not an outage.
 */
export function scoreLimits(limits: Record<string, unknown>, used: Record<LimitKey, number>): HealthSignal {
    const flags: string[] = [];
    const inputs: Record<string, number | string | null> = {};
    let worst: { key: string; ratio: number } | null = null;
    let score = 100;
    for (const key of LIMIT_KEYS) {
        const raw = limits[key];
        if (typeof raw !== "number" || !Number.isFinite(raw)) continue;
        const short = key.replace(/^max_/, "");
        const ratio = raw === 0 ? (used[key] > 0 ? Number.POSITIVE_INFINITY : 0) : used[key] / raw;
        inputs[`${short}_used`] = used[key];
        inputs[`${short}_cap`] = raw;
        score = Math.min(score, usageScore(ratio));
        if (ratio >= 1) flags.push(`over_limit:${short}`);
        else if (ratio >= 0.8) flags.push(`near_limit:${short}`);
        if (!worst || ratio > worst.ratio) worst = { key: short, ratio };
    }
    inputs.worst_limit = worst?.key ?? null;
    inputs.worst_ratio_pct = worst && Number.isFinite(worst.ratio) ? Math.round(worst.ratio * 100) : null;
    return { key: "limits", weight: HEALTH_WEIGHTS.limits, score, inputs, flags };
}

/* ───────────────────────────── Combine ───────────────────────────── */

/** Weighted mean over the available signals, banded, with the critical caps applied. */
export function combine(signals: HealthSignal[]): HealthResult {
    const available = signals.filter((s) => s.score !== null);
    const flags = [...new Set(signals.flatMap((s) => s.flags))];
    if (available.length === 0) return { score: null, band: "unknown", signals, flags };
    const weight = available.reduce((sum, s) => sum + s.weight, 0);
    let score = Math.round(available.reduce((sum, s) => sum + s.weight * (s.score as number), 0) / weight);
    if (flags.some((f) => CRITICAL_FLAGS.has(f))) score = Math.min(score, 49);
    return { score, band: bandFor(score), signals, flags };
}
