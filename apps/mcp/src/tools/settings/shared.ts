import type { MoneyFormatConfig } from "@raayti/shared/money";

import { toolError } from "../../api/errors";
import { CAPABILITY_MIN_ROLE } from "../../auth/grant";
import { moneyInput, moneyOut, toRial } from "../../conventions/money";
import type { Capability, ToolContext } from "../types";

/**
 * Pieces the `settings` tools share (`docs/mcp.md` §5.8): where each settings area is read and
 * written, and the capability check that names the role a refusal needs.
 */

export const ADMIN = "/api/v1/admin";
export const SETTINGS_PATH = `${ADMIN}/settings`;

export type Row = Record<string, unknown>;

/** Registry groups the grant may write (`MCP_SETTINGS_GROUPS.allowed`), plus the two bespoke areas. */
export const WRITABLE_AREAS = [
    "general",
    "datetime",
    "products",
    "notifications",
    "returns",
    "checkout",
    "merchandising",
    "recommendations",
] as const;
export type WritableArea = (typeof WRITABLE_AREAS)[number];

/** Registry groups staff may read (`STAFF_READABLE_SETTINGS_GROUPS`); the others need `settings.manage`. */
export const STAFF_READABLE_GROUPS: ReadonlySet<string> = new Set(["products", "merchandising"]);

/** The read endpoint of a settings area. */
export function settingsShow(area: string): { route: string; path: string; capability: Capability } {
    if (area === "general" || area === "datetime") {
        return { route: `admin.settings.${area}.show`, path: `${SETTINGS_PATH}/${area}`, capability: "settings.view" };
    }
    if (STAFF_READABLE_GROUPS.has(area)) {
        return { route: `admin.settings.groups.${area}.show`, path: `${SETTINGS_PATH}/${area}`, capability: "settings.view" };
    }
    return { route: "admin.settings.groups.show", path: `${SETTINGS_PATH}/${area}`, capability: "settings.manage" };
}

/** Refuse early, with the role it needs, when the grant's role lacks `capability`. */
export function requireCapability(ctx: ToolContext, capability: Capability, what: string): void {
    if (ctx.grant.capabilities.has(capability)) return;
    const required = CAPABILITY_MIN_ROLE[capability];
    throw toolError("ROLE_REQUIRED", `${what} needs the ${required} role.`, { required_role: required, vars: { required } });
}

/** `{ data }` of a single-resource answer. */
export function dataRow(body: unknown): Row {
    const data = (body as { data?: unknown } | null)?.data;
    return typeof data === "object" && data !== null && !Array.isArray(data) ? (data as Row) : {};
}

/** `{ data: [...] }` rows. */
export function dataRows(body: unknown): Row[] {
    const data = (body as { data?: unknown } | null)?.data;
    return Array.isArray(data) ? (data as Row[]) : [];
}

/** The `values` of a registry group answer, or the whole object for the bespoke areas. */
export function valuesOf(area: string, row: Row): Row {
    if (area === "general" || area === "datetime") return row;
    const values = row.values;
    return typeof values === "object" && values !== null && !Array.isArray(values) ? (values as Row) : {};
}

/**
 * The money keys of a shipping zone method's `settings` (`cost`, and `min_amount` for free shipping):
 * integer Rial on the wire (the API's `zoneMethodSettings`). They are the only money in the settings
 * tools' bodies; the registry groups hold none.
 */
export const ZONE_METHOD_MONEY_KEYS = ["cost", "min_amount"] as const;

function isRow(value: unknown): value is Row {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * A zone method's body with its money in Rial: `settings.cost` / `settings.min_amount` must be
 * `{ amount, unit }` (§6.1), never a bare number. A money key at the top level is refused, because
 * the API drops unknown keys and the price would silently not change.
 */
export function zoneMethodBody(data: Row): Row {
    for (const key of ZONE_METHOD_MONEY_KEYS) {
        if (key in data) {
            throw toolError("INVALID_INPUT", `${key} belongs in settings, not at the top of data.`, {
                field: `data.${key}`,
                fix: `Pass it as data.settings.${key} = { amount, unit }.`,
            });
        }
    }
    if (!isRow(data.settings)) return data;
    const settings: Row = { ...data.settings };
    for (const key of ZONE_METHOD_MONEY_KEYS) {
        if (!(key in settings)) continue;
        const parsed = moneyInput.safeParse(settings[key]);
        if (!parsed.success) {
            throw toolError("INVALID_MONEY", `settings.${key} needs an amount and a unit.`, {
                field: `data.settings.${key}`,
                fix: `Pass { "amount": …, "unit": "toman" } or "rial" (1 toman = 10 rial); ask the merchant if the unit is unclear.`,
            });
        }
        settings[key] = toRial(parsed.data, `data.settings.${key}`);
    }
    return { ...data, settings };
}

/** A zone method row as the tools answer it: its `settings` money as `{ rial, toman, display }`. */
export function zoneMethodOut(row: Row, format: MoneyFormatConfig): Row {
    if (!isRow(row.settings)) return row;
    const settings: Row = { ...row.settings };
    for (const key of ZONE_METHOD_MONEY_KEYS) {
        const value = settings[key];
        if (typeof value === "number" && Number.isFinite(value)) settings[key] = moneyOut(value, format);
    }
    return { ...row, settings };
}
