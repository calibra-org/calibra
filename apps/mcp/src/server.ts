import { createServer } from "node:http";

import { toNodeHandler } from "@modelcontextprotocol/node";

import { createIntrospect } from "./auth/introspect";
import { parseEnv } from "./env";
import { createApp, MAX_BODY_BYTES } from "./http/router";
import { createApiTransport } from "./lib/api";
import { createLogger } from "./telemetry/log";
import { Metrics } from "./telemetry/metrics";

/**
 * The `@raayti/mcp` entry (`docs/mcp.md` §2.2): a `node:http` server with one MCP handler created
 * at boot (inside {@link createApp}), Host / Origin validation, bearer auth through introspection,
 * protected resource metadata, health probes and graceful shutdown. Stateless: no database, no
 * long-lived user secret.
 */

/** How long a shutdown waits for in-flight requests before exiting anyway. */
const SHUTDOWN_GRACE_MS = 10_000;

function main(): void {
    const env = parseEnv();
    const logger = createLogger(env.logLevel);
    const metrics = new Metrics();
    const app = createApp({
        env,
        introspect: createIntrospect({ apiBaseUrl: env.apiBaseUrl, serviceSecret: env.serviceSecret }),
        transport: createApiTransport({ origin: env.apiBaseUrl, serviceSecret: env.serviceSecret }),
        logger,
        metrics,
    });

    const server = createServer(
        toNodeHandler(app, {
            maxRequestBodySize: MAX_BODY_BYTES,
            onerror: (error) => logger.error("request adapter failed", { error }),
        }),
    );
    /** Longer than Caddy's upstream keep-alive, so the edge closes idle connections first. */
    server.keepAliveTimeout = 65_000;
    server.headersTimeout = 66_000;
    server.requestTimeout = 0;

    server.listen(env.port, env.host, () => {
        logger.info("mcp listening", { port: env.port, public_url: env.publicUrl, api: env.apiBaseUrl });
    });

    let stopping = false;
    const shutdown = (signal: string) => {
        if (stopping) return;
        stopping = true;
        logger.info("mcp shutting down", { signal });
        const force = setTimeout(() => process.exit(0), SHUTDOWN_GRACE_MS);
        force.unref();
        void app.close().finally(() => {
            server.close(() => process.exit(0));
            server.closeIdleConnections();
        });
    };
    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("SIGINT", () => shutdown("SIGINT"));
}

main();
