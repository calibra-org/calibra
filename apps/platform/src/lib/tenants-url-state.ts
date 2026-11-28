import { parseAsBoolean, parseAsInteger, parseAsString, parseAsStringLiteral } from "nuqs";

/** Server-orderable fleet-list columns the console exposes as sortable headers. */
export const SORT_FIELDS = ["name", "status", "health_score", "billing_balance_due"] as const;
export type SortField = (typeof SORT_FIELDS)[number];

/** Active sort on the fleet list. */
export type Sort = { field: SortField; dir: "asc" | "desc" } | null;

/** Health band filter values (`unknown` also matches never-scored shops). */
export const HEALTH_FILTERS = ["healthy", "warning", "critical", "unknown"] as const;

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
    /** Health band filter. */
    health: parseAsStringLiteral(HEALTH_FILTERS),
    /** "Maintenance only" toggle. */
    maintenance: parseAsBoolean,
};

/** Parse a `field:dir` URL sort, ignoring anything that isn't a server-orderable column. */
export function parseSort(raw: string | null): Sort {
    const [field, dir] = (raw ?? "").split(":");
    if ((SORT_FIELDS as readonly string[]).includes(field) && (dir === "asc" || dir === "desc")) {
        return { field: field as SortField, dir };
    }
    return null;
}
