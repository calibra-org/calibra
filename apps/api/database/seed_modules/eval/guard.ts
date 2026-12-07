import app from "@adonisjs/core/services/app";

import { mcpEvalEnabled } from "#services/ai/mcp_config";

/** Thrown when an `mcp:eval:*` command runs where eval fixtures must never exist. */
export class EvalFixturesRefused extends Error {
    constructor(command: string, reason: string) {
        super(`Refusing to run "${command}": ${reason}`);
        this.name = "EvalFixturesRefused";
    }
}

/**
 * The guard every `mcp:eval:*` command runs first (`docs/mcp.md` §8.1): never in production (by the
 * app's own environment or `NODE_ENV`), and only when `MCP_EVAL_ENABLED=true` with an
 * `MCP_EVAL_SECRET` set. The eval shops carry fake people and deterministic tokens; a production
 * database must never hold them. `nodeEnv` and `inProduction` are parameters only so the guard is
 * unit-testable.
 */
export function assertEvalFixturesAllowed(
    command: string,
    opts: { inProduction?: boolean; nodeEnv?: string | undefined } = {},
): void {
    const inProduction = opts.inProduction ?? app.inProduction;
    const nodeEnv = opts.nodeEnv ?? process.env.NODE_ENV;
    if (inProduction || nodeEnv === "production") {
        throw new EvalFixturesRefused(command, "eval fixtures never run in production");
    }
    if (!mcpEvalEnabled(inProduction)) {
        throw new EvalFixturesRefused(command, "set MCP_EVAL_ENABLED=true and MCP_EVAL_SECRET first");
    }
}

/** The slugs the eval commands may build or delete: `eval-read` and `eval-write-<n>`. */
export const EVAL_SLUG_PATTERN = /^eval-(read|write-[1-9][0-9]?)$/;

/** Whether `slug` names an eval shop (and so may be torn down by the eval commands). */
export function isEvalSlug(slug: string): boolean {
    return EVAL_SLUG_PATTERN.test(slug);
}
