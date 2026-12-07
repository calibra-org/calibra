import { randomBytes } from "node:crypto";

/**
 * W3C trace context for the API calls a tool makes (`docs/mcp.md` §4.9.1): the `traceparent` from
 * the MCP request's `_meta` when the client sent a valid one (a new span id under its trace), else a
 * fresh trace.
 */

const TRACEPARENT = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;

/** A `traceparent` for the next hop: continues `incoming` when valid, else starts a new trace. */
export function nextTraceparent(incoming?: unknown): string {
    const span = randomBytes(8).toString("hex");
    if (typeof incoming === "string") {
        const match = TRACEPARENT.exec(incoming.trim().toLowerCase());
        if (match && !/^0+$/.test(match[1]!)) return `00-${match[1]}-${span}-${match[3]}`;
    }
    return `00-${randomBytes(16).toString("hex")}-${span}-01`;
}
