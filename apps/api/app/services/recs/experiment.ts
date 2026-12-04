/**
 * The holdout read of personal recommendations (`docs/recommendations-reference.md`, D15, D20). Pure
 * statistics; the queries live in `#services/recs/report`.
 *
 * - **Unit: the eligible visitor.** Outcome: the share of eligible visitors who added something to
 *   the cart (`analytics_sessions.cart_adds`), the experiment's primary metric.
 * - **Pooled across shops.** Each shop is a stratum; the per-shop differences in proportions are
 *   pooled with inverse-variance weights, then expressed relative to the pooled holdout rate (the
 *   holdout rate's own noise is ignored in the interval, so it is slightly narrow: a stated choice).
 * - **Sample-ratio check.** A chi-square test of the observed split against 90/10; at p < 0.001 the
 *   read stops (an assignment or logging bug, never a result).
 * - **Not before it means something.** A pooled read needs {@link MIN_POOLED_HOLDOUT} holdout
 *   visitors and {@link MIN_DAYS} days of data; a shop's own estimate {@link MIN_SHOP_HOLDOUT}
 *   holdout visitors (below that, nearly every interval runs from a large loss to a large gain).
 */

export const HOLDOUT_SHARE = 0.1;
export const SRM_ALPHA = 0.001;
export const MIN_POOLED_HOLDOUT = 200;
export const MIN_SHOP_HOLDOUT = 2000;
export const MIN_DAYS = 14;
export const READ_WINDOW_DAYS = 28;
const Z95 = 1.959964;

export interface ArmCounts {
    /** Eligible visitors in the arm. */
    n: number;
    /** Of them, visitors who added to the cart. */
    x: number;
}

export interface Stratum {
    treatment: ArmCounts;
    holdout: ArmCounts;
}

export type ReadStatus = "collecting" | "srm" | "ok";

export interface ExperimentRead {
    status: ReadStatus;
    treatment: { visitors: number; rate: number | null };
    holdout: { visitors: number; rate: number | null };
    /** Relative gain of the add-to-cart rate (0.12 = +12%); `null` unless `status` is `ok`. */
    lift: number | null;
    ci_low: number | null;
    ci_high: number | null;
    /** The sample-ratio check's p-value, `null` without visitors. */
    srm_p: number | null;
    /** Shops that contributed both arms. */
    shops: number;
}

/** Complementary error function (Abramowitz & Stegun 7.1.26, |error| < 1.5e-7). */
export function erfc(x: number): number {
    const z = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * z);
    const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
    const value = poly * Math.exp(-z * z);
    return x >= 0 ? value : 2 - value;
}

/** p-value of the chi-square test (1 degree of freedom) of `treatment : holdout` against 90 : 10. */
export function sampleRatioP(treatment: number, holdout: number, holdoutShare = HOLDOUT_SHARE): number | null {
    const total = treatment + holdout;
    if (total <= 0) return null;
    const expectedHoldout = total * holdoutShare;
    const expectedTreatment = total - expectedHoldout;
    const chi = (treatment - expectedTreatment) ** 2 / expectedTreatment + (holdout - expectedHoldout) ** 2 / expectedHoldout;
    return erfc(Math.sqrt(chi / 2));
}

const smoothed = (arm: ArmCounts) => (arm.x + 0.5) / (arm.n + 1);

/**
 * The pooled read over shops. `minHoldout` gates the estimate (pooled: 200; one shop: 2,000) and
 * `days` is how long the experiment has data for (it needs at least {@link MIN_DAYS}).
 */
export function readExperiment(strata: ReadonlyArray<Stratum>, options: { minHoldout: number; days: number }): ExperimentRead {
    const totalT = strata.reduce((sum, s) => sum + s.treatment.n, 0);
    const totalH = strata.reduce((sum, s) => sum + s.holdout.n, 0);
    const addsT = strata.reduce((sum, s) => sum + s.treatment.x, 0);
    const addsH = strata.reduce((sum, s) => sum + s.holdout.x, 0);
    const srm = sampleRatioP(totalT, totalH);
    const usable = strata.filter((s) => s.treatment.n > 0 && s.holdout.n > 0);
    const base: ExperimentRead = {
        status: "collecting",
        treatment: { visitors: totalT, rate: totalT > 0 ? addsT / totalT : null },
        holdout: { visitors: totalH, rate: totalH > 0 ? addsH / totalH : null },
        lift: null,
        ci_low: null,
        ci_high: null,
        srm_p: srm,
        shops: usable.length,
    };
    if (totalH < options.minHoldout || options.days < MIN_DAYS || usable.length === 0) return base;
    if (srm !== null && srm < SRM_ALPHA) return { ...base, status: "srm" };

    let weights = 0;
    let weighted = 0;
    for (const stratum of usable) {
        const pt = smoothed(stratum.treatment);
        const ph = smoothed(stratum.holdout);
        const variance = (pt * (1 - pt)) / stratum.treatment.n + (ph * (1 - ph)) / stratum.holdout.n;
        const difference = stratum.treatment.x / stratum.treatment.n - stratum.holdout.x / stratum.holdout.n;
        const weight = 1 / variance;
        weights += weight;
        weighted += weight * difference;
    }
    const holdoutRate = addsH / totalH;
    if (weights <= 0 || holdoutRate <= 0) return base;
    const difference = weighted / weights;
    const se = Math.sqrt(1 / weights);
    return {
        ...base,
        status: "ok",
        lift: difference / holdoutRate,
        ci_low: (difference - Z95 * se) / holdoutRate,
        ci_high: (difference + Z95 * se) / holdoutRate,
    };
}
