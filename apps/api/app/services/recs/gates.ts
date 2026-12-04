import { type EvalReport, evaluate, loadEvalData, MIN_TEST_EVENTS, type StrategyMetrics } from "#services/recs/eval";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * The evidence gate of "Popular in your categories" (W10) and "Picked for you" (W11)
 * (`docs/recommendations.md` §3.4, D18, P2.5): they ship for a shop only when the offline harness shows a
 * gain over W6 (category picks) and W9 (related to your views) on the `next_7_days` task.
 *
 * - **Gain.** The contestant's NDCG@10 is at least {@link GATE_MIN_GAIN} (5%, relative) above the better
 *   of `category_picks` and `hybrid_k20`, on at least {@link MIN_TEST_EVENTS} test events (§7.1: smaller
 *   samples are noise). The same bar as Phase 3's EASE gate (§4.11).
 * - **Where it lives.** `rec_shop_state.counts.gates` (per shop, RLS), written weekly by the nightly run
 *   (`gatesDue`), or on demand with `node ace recs:eval --tenant=… --record-gates`.
 * - **Closed by default.** No evaluation, or too little data, keeps the widget on its public fallback:
 *   the section then shows best sellers or new arrivals under their own title.
 */

export const PHASE2_WIDGETS = ["popular_in_categories", "picked_for_you"] as const;
export type Phase2Widget = (typeof PHASE2_WIDGETS)[number];

/** The relative NDCG@10 gain a contestant needs over the better baseline. */
export const GATE_MIN_GAIN = 0.05;
/** Re-evaluate at most once a week. */
export const GATE_EVERY_DAYS = 7;

const DAY_MS = 86_400_000;

export interface GateRead {
    open: boolean;
    reason: "gain" | "no_gain" | "too_few_events" | "manual";
    ndcg: number;
    baseline: number;
    events: number;
}

export interface Phase2Gates {
    evaluated_at: string | null;
    popular_in_categories: GateRead | null;
    picked_for_you: GateRead | null;
}

const CLOSED: Phase2Gates = { evaluated_at: null, popular_in_categories: null, picked_for_you: null };

const STRATEGY_OF: Record<Phase2Widget, "popular_in_categories" | "picked"> = {
    popular_in_categories: "popular_in_categories",
    picked_for_you: "picked",
};

/** The gate decision from one harness report's `next_7_days` results (pure). */
export function decideGates(report: EvalReport, now: Date): Phase2Gates {
    const results = report.tasks.find((task) => task.task === "next_7_days")?.results ?? [];
    const by = new Map<string, StrategyMetrics>(results.map((result) => [result.strategy, result]));
    const baseline = Math.max(by.get("category_picks")?.ndcg.value ?? 0, by.get("hybrid_k20")?.ndcg.value ?? 0);
    const read = (widget: Phase2Widget): GateRead | null => {
        const result = by.get(STRATEGY_OF[widget]);
        if (!result) return null;
        const base = { ndcg: result.ndcg.value, baseline, events: result.events };
        if (result.events < MIN_TEST_EVENTS) return { ...base, open: false, reason: "too_few_events" };
        const gain = result.ndcg.value > 0 && result.ndcg.value >= baseline * (1 + GATE_MIN_GAIN);
        return { ...base, open: gain, reason: gain ? "gain" : "no_gain" };
    };
    return {
        evaluated_at: now.toISOString(),
        popular_in_categories: read("popular_in_categories"),
        picked_for_you: read("picked_for_you"),
    };
}

/** The current shop's gates (closed until evaluated). */
export async function readPhase2Gates(): Promise<Phase2Gates> {
    const result = await currentTrx().rawQuery<{ rows: Array<{ gates: Phase2Gates | null }> }>(
        "SELECT counts->'gates' AS gates FROM rec_shop_state WHERE tenant_id = ?",
        [String(currentTenantId())],
    );
    const gates = result.rows[0]?.gates;
    return gates && typeof gates === "object" ? { ...CLOSED, ...gates } : CLOSED;
}

/** Whether one Phase 2 widget may be personal in this shop. */
export function gateOpen(gates: Phase2Gates, widget: Phase2Widget): boolean {
    return gates[widget]?.open === true;
}

/** Store the gates in `rec_shop_state.counts.gates` (merged; the row is created when missing). */
export async function writePhase2Gates(gates: Phase2Gates): Promise<void> {
    await currentTrx().rawQuery(
        `INSERT INTO rec_shop_state (tenant_id, tier, counts) VALUES (?, 0, jsonb_build_object('gates', ?::jsonb))
         ON CONFLICT (tenant_id) DO UPDATE SET counts = rec_shop_state.counts || jsonb_build_object('gates', ?::jsonb)`,
        [String(currentTenantId()), JSON.stringify(gates), JSON.stringify(gates)],
    );
}

/** Whether the weekly evaluation is due. */
export function gatesDue(gates: Phase2Gates, now: Date): boolean {
    if (!gates.evaluated_at) return true;
    return now.getTime() - new Date(gates.evaluated_at).getTime() >= GATE_EVERY_DAYS * DAY_MS;
}

/**
 * Run the gate's harness for the current shop (train up to 7 days ago, test the 7 days since), store and
 * return the decision. Only the four contestants run, on `next_7_days` only.
 */
export async function evaluateShopGates(now: Date = new Date()): Promise<Phase2Gates> {
    const split = new Date(now.getTime() - 7 * DAY_MS);
    const data = await loadEvalData(split, 7);
    const report = evaluate(data, {
        tasks: ["next_7_days"],
        strategies: ["category_picks", "hybrid_k20", "popular_in_categories", "picked"],
        horizonDays: 7,
    });
    const gates = decideGates(report, now);
    await writePhase2Gates(gates);
    return gates;
}

/** Open or close gates by hand (local QA only; the command refuses it in production). */
export async function forceGates(open: ReadonlyArray<Phase2Widget>, now: Date = new Date()): Promise<Phase2Gates> {
    const manual = (widget: Phase2Widget): GateRead => ({
        open: open.includes(widget),
        reason: "manual",
        ndcg: 0,
        baseline: 0,
        events: 0,
    });
    const gates: Phase2Gates = {
        evaluated_at: now.toISOString(),
        popular_in_categories: manual("popular_in_categories"),
        picked_for_you: manual("picked_for_you"),
    };
    await writePhase2Gates(gates);
    return gates;
}
