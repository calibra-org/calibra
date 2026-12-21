import type { HttpContext } from "@adonisjs/core/http";
import logger from "@adonisjs/core/services/logger";
import type { NextFn } from "@adonisjs/core/types/http";
import { createWriteStream, type WriteStream } from "node:fs";
import { performance } from "node:perf_hooks";

import { withoutLinkTokens } from "#lib/secret_paths";
import { cacheOutcome, newRequestStats, runWithRequestStats } from "#services/request_stats";
import env from "#start/env";

/** Infra paths that would drown the log (scrapes, probes). */
function isQuietPath(path: string): boolean {
    return path === "/metrics" || path.startsWith("/health");
}

let fileStream: WriteStream | null | undefined;

/** The optional ndjson sink (`API_ACCESS_LOG_FILE`), opened once in append mode. */
function accessFile(): WriteStream | null {
    if (fileStream !== undefined) return fileStream;
    const path = env.get("API_ACCESS_LOG_FILE");
    fileStream = path ? createWriteStream(path, { flags: "a" }) : null;
    fileStream?.on("error", (error) => {
        logger.warn({ err: error }, "access log file unavailable");
        fileStream = null;
    });
    return fileStream;
}

/** The router pattern (`/api/v1/products/:slug`), never the raw URL, so log cardinality stays bounded. */
function routePattern(ctx: HttpContext): string {
    return (
        (ctx.route as { pattern?: string } | undefined)?.pattern ??
        (ctx.request as unknown as { matchedRoute?: () => { pattern?: string } | null }).matchedRoute?.()?.pattern ??
        "unmatched"
    );
}

/**
 * Server-level, outermost after the request id: one access-log line per request with what the
 * Prometheus histograms cannot say per call: the route, tenant, status, wall time (including the
 * tenant transaction's commit), whether the answer came from the cache, and whether a tenant
 * transaction was opened at all. The same facts go back on the response as `X-Raayti-Cache`
 * (`hit | miss | none`) and `Server-Timing: app;dur=<ms>, db;desc=trx|none`, so the storefront's server can count
 * and attribute its API calls (perf-measure reads the ndjson file).
 */
export default class AccessLogMiddleware {
    async handle(ctx: HttpContext, next: NextFn) {
        const startedAt = performance.now();
        const stats = newRequestStats();
        try {
            await runWithRequestStats(stats, () => next());
        } finally {
            const ms = Math.round((performance.now() - startedAt) * 10) / 10;
            const cache = cacheOutcome(stats);
            ctx.response.header("X-Raayti-Cache", cache);
            /** `db;desc=trx` when the tenant transaction was opened, `none` when the request never touched it. */
            ctx.response.header("Server-Timing", `app;dur=${ms}, db;desc=${stats.trxOpened ? "trx" : "none"}`);

            const path = ctx.request.url();
            if (!isQuietPath(path)) {
                const line = {
                    t: Date.now(),
                    ms,
                    url: withoutLinkTokens(path),
                    method: ctx.request.method(),
                    route: routePattern(ctx),
                    status: ctx.response.getStatus(),
                    tenant_id: stats.tenantId === null ? null : Number(stats.tenantId),
                    cache,
                    cache_hits: stats.cacheHits,
                    cache_misses: stats.cacheMisses,
                    trx: stats.trxOpened,
                    request_id: ctx.request.header("x-request-id") ?? null,
                };
                if (env.get("ACCESS_LOG") !== false) logger.info({ access: line }, "request");
                accessFile()?.write(`${JSON.stringify(line)}\n`);
            }
        }
    }
}
