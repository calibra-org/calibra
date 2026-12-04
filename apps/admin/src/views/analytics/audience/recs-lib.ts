import type { RecommendationsReport } from "#/lib/queries/audience";

/**
 * Pure rules of the Recommendations card (`docs/recommendations-reference.md`, D20). Percents are in
 * percent units for `formatPercent` (0.123 → 12.3).
 */

/** Where personal recommendations stand for this shop: off by the owner, not switched on for it yet, or live. */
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
