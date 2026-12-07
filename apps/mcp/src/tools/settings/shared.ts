import { toolError } from "../../api/errors";
import { CAPABILITY_MIN_ROLE } from "../../auth/grant";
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
