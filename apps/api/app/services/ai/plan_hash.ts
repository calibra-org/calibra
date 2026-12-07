import { createHash } from "node:crypto";

/**
 * The request hash that binds a stored plan operation to the exact request that applies it
 * (`docs/mcp.md` §4.6 step 3): `sha256(method + " " + path + "\n" + canonicalJSON(body))`. Plan
 * creation stores it in `mcp_plan_operations.req_sha256`; `enforceMcpPolicy` recomputes it for the
 * applying request and refuses a mismatch (`E_MCP_PLAN_MISMATCH`).
 */

/**
 * Canonical JSON: object keys sorted, no whitespace, `undefined` members dropped. Numbers must be
 * finite (money is integer Rial); a non-finite number throws.
 */
export function canonicalJson(value: unknown): string {
    if (value === null || value === undefined) return "null";
    if (typeof value === "number") {
        if (!Number.isFinite(value)) throw new TypeError("canonicalJson: non-finite number");
        return JSON.stringify(value);
    }
    if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
    if (typeof value === "object") {
        const entries = Object.entries(value as Record<string, unknown>)
            .filter(([, member]) => member !== undefined)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
        return `{${entries.map(([key, member]) => `${JSON.stringify(key)}:${canonicalJson(member)}`).join(",")}}`;
    }
    throw new TypeError(`canonicalJson: unsupported ${typeof value}`);
}

/**
 * A request target in canonical form: the path, then `?` and the query pairs sorted by key (a stable
 * sort, so the order of repeated keys such as `ids[]` is kept) when there is a query. Two spellings of
 * one query hash the same; a different query never does.
 */
export function canonicalTarget(target: string): string {
    const mark = target.indexOf("?");
    if (mark === -1) return target;
    const path = target.slice(0, mark);
    const pairs = [...new URLSearchParams(target.slice(mark + 1))];
    if (pairs.length === 0) return path;
    pairs.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `${path}?${new URLSearchParams(pairs).toString()}`;
}

/**
 * `req_sha256` of one operation. `method` is upper-cased; `target` is the concrete path with its query,
 * which is part of the binding (an approved operation replayed with another query flag must not match).
 */
export function operationRequestHash(method: string, target: string, body: unknown): string {
    return createHash("sha256")
        .update(`${method.toUpperCase()} ${canonicalTarget(target)}\n${canonicalJson(body ?? null)}`, "utf8")
        .digest("hex");
}
