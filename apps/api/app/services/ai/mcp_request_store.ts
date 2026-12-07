import { AsyncLocalStorage } from "node:async_hooks";

import type { McpRequestContext } from "#services/ai/grant_types";

/**
 * The grant request the current async call tree serves (`docs/mcp.md` §4.9.6). `enforceMcpPolicy`
 * runs the rest of the chain inside it, so code that has no `ctx` at hand (`recordAudit` calls
 * without one, services) still knows the request came over MCP.
 */
const storage = new AsyncLocalStorage<McpRequestContext>();

/** Runs `fn` as part of grant request `mcp`. */
export function runAsMcpRequest<T>(mcp: McpRequestContext, fn: () => T): T {
    return storage.run(mcp, fn);
}

/** The grant request of the current call tree, or `undefined` on a dashboard request. */
export function currentMcpRequest(): McpRequestContext | undefined {
    return storage.getStore();
}
