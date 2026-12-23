import type { PlanMeter } from "#/lib/queries/domains";

/** From here a meter says how much is left. */
const NEAR = 0.8;

export function meterLevel({ used, limit }: PlanMeter): "ok" | "near" | "full" {
    if (limit === null) return "ok";
    if (used >= limit) return "full";
    return used >= limit * NEAR ? "near" : "ok";
}

/** Storage as plans state it: decimal MB and GB, one decimal under 10. */
export function formatStorage(bytes: number, count: (value: number) => string): string {
    const units = ["KB", "MB", "GB"] as const;
    let value = bytes / 1000;
    let unit = 0;
    while (value >= 1000 && unit < units.length - 1) {
        value /= 1000;
        unit += 1;
    }
    const rounded = value < 10 ? Math.round(value * 10) / 10 : Math.round(value);
    return `\u2066${count(rounded)} ${units[unit]}\u2069`;
}
