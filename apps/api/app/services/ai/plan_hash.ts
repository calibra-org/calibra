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

/** `req_sha256` of one operation. `method` is upper-cased; `path` is the concrete path without a query. */
export function operationRequestHash(method: string, path: string, body: unknown): string {
    return createHash("sha256")
        .update(`${method.toUpperCase()} ${path}\n${canonicalJson(body ?? null)}`, "utf8")
        .digest("hex");
}
