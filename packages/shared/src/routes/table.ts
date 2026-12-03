import { type AnyRoute, Route } from "./route";

/** Every route in a (nested) table, depth-first in declaration order. */
export function flattenRoutes(table: object): AnyRoute[] {
    const found: AnyRoute[] = [];
    for (const entry of Object.values(table)) {
        if (entry instanceof Route) found.push(entry);
        else if (typeof entry === "object" && entry !== null) found.push(...flattenRoutes(entry));
    }
    return found;
}

function literalCount(route: AnyRoute): number {
    return (route.template as string).split("/").filter((segment) => segment !== "" && !segment.startsWith(":")).length;
}

/**
 * The route `pathname` is in `table`, and the parameters it binds, or `null`. Literal segments win
 * over parameters at the same depth, so `/products/new` is found before `/products/:id`.
 */
export function findRoute(
    table: object | readonly AnyRoute[],
    pathname: string,
): { route: AnyRoute; params: Record<string, string> } | null {
    const all = Array.isArray(table) ? (table as readonly AnyRoute[]) : flattenRoutes(table);
    const bySpecificity = [...all].sort((a, b) => literalCount(b) - literalCount(a));
    for (const candidate of bySpecificity) {
        const params = candidate.match(pathname) as Record<string, string> | null;
        if (params !== null) return { route: candidate, params };
    }
    return null;
}
