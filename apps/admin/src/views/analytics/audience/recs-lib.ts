import type { RecsExperimentRead, RecommendationsReport } from "#/lib/queries/audience";

/**
 * Pure rules of the Recommendations card (`docs/recommendations.md` §6.10, §7.3, D20).
 *
 * - A gain is shown only when the read says `ok`; `collecting` (too few holdout visitors, or under
 *   14 days) and `srm` (the 90/10 split is off: a measurement problem, never a result) say so in words.
 * - Percents are in percent units for `formatPercent` / `formatSignedDelta` (0.123 → 12.3).
 */

export type GainView =
    | { kind: "collecting" }
    | { kind: "paused" }
    | { kind: "ok"; lift: number; low: number; high: number; positive: boolean; uncertain: boolean };

/** How to show one experiment read. */
export function gainView(read: RecsExperimentRead | null | undefined): GainView {
    if (!read || read.status === "collecting") return { kind: "collecting" };
    if (read.status === "srm") return { kind: "paused" };
    if (read.lift === null || read.ci_low === null || read.ci_high === null) return { kind: "collecting" };
    const low = read.ci_low * 100;
    const high = read.ci_high * 100;
    return {
        kind: "ok",
        lift: read.lift * 100,
        low,
        high,
        positive: low > 0,
        /** The interval crosses zero: no measurable gain or loss yet. */
        uncertain: low <= 0 && high >= 0,
    };
}

/** Where personal recommendations stand for this shop: off by the owner, waiting for the rollout, or live. */
export type RecsState = "off" | "rollout" | "live";

export function recsState(personalization: RecommendationsReport["personalization"] | undefined): RecsState {
    if (!personalization?.enabled) return personalization ? "off" : "live";
    return personalization.in_rollout ? "live" : "rollout";
}

/** CTR in percent units, `null` without impressions. */
export function ctrPercent(totals: Pick<RecommendationsReport["totals"], "ctr"> | undefined): number | null {
    return totals?.ctr === null || totals?.ctr === undefined ? null : totals.ctr * 100;
}

/** Share of impressions that showed the band's normal content, percent units; `null` without impressions. */
export function fallbackPercent(
    totals: Pick<RecommendationsReport["totals"], "impressions" | "fallback_impressions"> | undefined,
): number | null {
    if (!totals || totals.impressions === 0) return null;
    return (totals.fallback_impressions / totals.impressions) * 100;
}
