import { parseAsInteger, parseAsString, parseAsStringLiteral } from "nuqs";

/** Active sort on the fleet list; only `name` + `status` are server-orderable. */
export type Sort = { field: "name" | "status"; dir: "asc" | "desc" } | null;

/** URL-synced toolbar state for the fleet list (nuqs parsers; defaults are omitted from the URL). */
/** Lifecycle tabs above the fleet list; `live` (active + suspended) is the default. */
export const TENANT_TABS = ["live", "active", "suspended", "archived", "all"] as const;
export type TenantTab = (typeof TENANT_TABS)[number];

export const tenantsUrlState = {
    q: parseAsString.withDefault(""),
    tab: parseAsStringLiteral(TENANT_TABS).withDefault("live"),
    plan: parseAsInteger,
    sort: parseAsString,
    page: parseAsInteger.withDefault(1),
    /** Billing quick filter: shops with an overdue invoice, or flagged "due for suspension". */
    billing: parseAsStringLiteral(["overdue", "flagged"] as const),
};

/** Parse a `field:dir` URL sort, ignoring anything that isn't a server-orderable column. */
export function parseSort(raw: string | null): Sort {
    const [field, dir] = (raw ?? "").split(":");
    if ((field === "name" || field === "status") && (dir === "asc" || dir === "desc")) return { field, dir };
    return null;
}
