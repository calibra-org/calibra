import { AI_BUDGET_ROLES, type AiBudgetLimits, type AiBudgetRole, type AiPolicyPatch } from "#/lib/queries/ai";
import { BUDGET_METRIC_KEYS } from "#/views/ai/approvals/plan-model";

/**
 * Pure rules of the AI policy editor (`docs/mcp.md` §4.4, §7.4): the media-import host list and the
 * budget table. The API re-checks every rule (`PolicyController`); the page only avoids sending
 * what it would refuse and says why on the field.
 */

export type BudgetMetric = keyof AiBudgetLimits;

/** The table's rows, in §7.4 order. */
export const BUDGET_METRICS: readonly BudgetMetric[] = BUDGET_METRIC_KEYS satisfies readonly BudgetMetric[];

/** How a limit reads: a percentage, a count, or Rial. */
export type BudgetUnit = "percent" | "count" | "rial";

export function budgetUnit(metric: string): BudgetUnit {
    if (metric.endsWith("_pct") || metric === "coupon_max_percent") return "percent";
    if (metric.endsWith("_rial")) return "rial";
    return "count";
}

/** Ceilings no setting may pass (the API's `AI_BUDGET_HARD_CEILINGS`). */
export const BUDGET_CEILINGS: Readonly<Partial<Record<BudgetMetric, number>>> = {
    bulk_items_max: 5000,
    bulk_items_per_day: 10_000,
    coupon_max_percent: 100,
};

/** At most this many hosts (`MEDIA_IMPORT_HOSTS_MAX`). */
export const MEDIA_HOSTS_MAX = 20;

const HOSTNAME = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

export type HostProblem = "invalid" | "ip" | "tooMany";

export interface ParsedHosts {
    hosts: string[];
    /** The first entry the API would refuse, with why. */
    problem: { host: string; reason: HostProblem } | null;
}

/**
 * The host list from the textarea: one host per line (commas and spaces split too), lowercased,
 * without a scheme, path or trailing dot, and deduplicated. Wildcards, IP addresses and anything
 * that is not a plain host name are refused, as the API does.
 */
export function parseHosts(text: string): ParsedHosts {
    const hosts: string[] = [];
    for (const raw of text.split(/[\s,،]+/)) {
        const host = raw
            .trim()
            .toLowerCase()
            .replace(/^https?:\/\//, "")
            .replace(/\/.*$/, "")
            .replace(/\.$/, "");
        if (host.length === 0) continue;
        if (/^[0-9.]+$/.test(host) || host.includes(":")) return { hosts, problem: { host, reason: "ip" } };
        if (!HOSTNAME.test(host)) return { hosts, problem: { host, reason: "invalid" } };
        if (!hosts.includes(host)) hosts.push(host);
    }
    if (hosts.length > MEDIA_HOSTS_MAX) return { hosts, problem: { host: hosts[MEDIA_HOSTS_MAX]!, reason: "tooMany" } };
    return { hosts, problem: null };
}

export function hostsText(hosts: readonly string[]): string {
    return hosts.join("\n");
}

export function sameHosts(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((host, index) => host === b[index]);
}

export type BudgetTable = Record<AiBudgetRole, AiBudgetLimits>;

export type BudgetProblem = { kind: "ceiling"; max: number } | { kind: "aboveRole"; role: AiBudgetRole } | { kind: "negative" };

/** Every refused cell, keyed `role.metric`. A staff limit may not pass the admin's, nor an admin's the owner's. */
export function budgetProblems(table: BudgetTable): Map<string, BudgetProblem> {
    const out = new Map<string, BudgetProblem>();
    for (const role of AI_BUDGET_ROLES) {
        for (const metric of BUDGET_METRICS) {
            const value = table[role][metric];
            const ceiling = BUDGET_CEILINGS[metric];
            if (value < 0) out.set(`${role}.${metric}`, { kind: "negative" });
            else if (ceiling !== undefined && value > ceiling) out.set(`${role}.${metric}`, { kind: "ceiling", max: ceiling });
        }
    }
    const ladder: Array<[AiBudgetRole, AiBudgetRole]> = [
        ["staff", "admin"],
        ["admin", "owner"],
    ];
    for (const [lower, higher] of ladder) {
        for (const metric of BUDGET_METRICS) {
            const key = `${lower}.${metric}`;
            if (!out.has(key) && table[lower][metric] > table[higher][metric]) {
                out.set(key, { kind: "aboveRole", role: higher });
            }
        }
    }
    return out;
}

/**
 * The `budgets` part of the PATCH: only the cells that differ from what the API holds now, per
 * role, or `undefined` when nothing changed. A cell set back to its default is still sent: the API
 * stores it as an override equal to the default, which reads the same.
 */
export function budgetsPatch(current: BudgetTable, draft: BudgetTable): AiPolicyPatch["budgets"] | undefined {
    const out: NonNullable<AiPolicyPatch["budgets"]> = {};
    for (const role of AI_BUDGET_ROLES) {
        const changed: Partial<AiBudgetLimits> = {};
        for (const metric of BUDGET_METRICS) {
            if (draft[role][metric] !== current[role][metric]) changed[metric] = draft[role][metric];
        }
        if (Object.keys(changed).length > 0) out[role] = changed;
    }
    return Object.keys(out).length > 0 ? out : undefined;
}

/** Whether every cell of `table` equals the code default. */
export function isDefaultTable(table: BudgetTable, defaults: BudgetTable): boolean {
    return AI_BUDGET_ROLES.every((role) => BUDGET_METRICS.every((metric) => table[role][metric] === defaults[role][metric]));
}

/** A deep copy the editor can change cell by cell. */
export function copyTable(table: BudgetTable): BudgetTable {
    return { owner: { ...table.owner }, admin: { ...table.admin }, staff: { ...table.staff } };
}
