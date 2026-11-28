import { parseAsInteger, parseAsString } from "nuqs";

/** Active sort on the fleet list; only `name` + `status` are server-orderable. */
export type Sort = { field: "name" | "status"; dir: "asc" | "desc" } | null;

/** URL-synced toolbar state for the fleet list (nuqs parsers; defaults are omitted from the URL). */
export const tenantsUrlState = {
    q: parseAsString.withDefault(""),
    status: parseAsString.withDefault(""),
    plan: parseAsInteger,
    sort: parseAsString,
    page: parseAsInteger.withDefault(1),
};

/** Parse a `field:dir` URL sort, ignoring anything that isn't a server-orderable column. */
export function parseSort(raw: string | null): Sort {
    const [field, dir] = (raw ?? "").split(":");
    if ((field === "name" || field === "status") && (dir === "asc" || dir === "desc")) return { field, dir };
    return null;
}
