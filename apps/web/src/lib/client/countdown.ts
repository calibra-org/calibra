/** The parts of a remaining duration, for `hh:mm:ss` (+ days) countdown boxes. */
export interface RemainingTime {
    /** Whole milliseconds left (> 0). */
    totalMs: number;
    days: number;
    hours: number;
    minutes: number;
    seconds: number;
}

/** Parse an ISO timestamp (or epoch ms) to epoch ms; `null` when absent or unparseable. */
export function toEpochMs(value: string | number | null | undefined): number | null {
    if (value === null || value === undefined || value === "") return null;
    const ms = typeof value === "number" ? value : Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
}

/** Time left until `endsAt` at `now`, or `null` once it has passed (or `endsAt` is invalid). Pure. */
export function remainingTime(endsAt: string | number | null | undefined, now: number): RemainingTime | null {
    const end = toEpochMs(endsAt);
    if (end === null) return null;
    const totalMs = end - now;
    if (totalMs <= 0) return null;
    const totalSeconds = Math.floor(totalMs / 1000);
    return {
        totalMs,
        days: Math.floor(totalSeconds / 86_400),
        hours: Math.floor((totalSeconds % 86_400) / 3600),
        minutes: Math.floor((totalSeconds % 3600) / 60),
        seconds: totalSeconds % 60,
    };
}

/**
 * The countdown's display fields: with less than a day left, `hh:mm:ss`; otherwise days stay
 * separate and hours count within the day. Every field is zero-padded to two digits (before
 * localization), so boxes never change width.
 */
export function countdownFields(time: RemainingTime): { days: number; hh: string; mm: string; ss: string } {
    const pad = (n: number) => String(n).padStart(2, "0");
    return { days: time.days, hh: pad(time.hours), mm: pad(time.minutes), ss: pad(time.seconds) };
}

/**
 * The soonest future sale end among products that are really on sale now — the deadline a deals rail
 * counts down to. Ignores products whose `on_sale` is false (an ended window can keep `sale_price`
 * set) and ends already past. `null` when none qualifies.
 */
export function soonestSaleEnd(
    products: readonly { on_sale: boolean; sale_ends_at?: string | null }[],
    now: number,
): string | null {
    let best: { iso: string; ms: number } | null = null;
    for (const product of products) {
        if (!product.on_sale) continue;
        const ms = toEpochMs(product.sale_ends_at);
        if (ms === null || ms <= now) continue;
        if (best === null || ms < best.ms) best = { iso: product.sale_ends_at!, ms };
    }
    return best?.iso ?? null;
}
