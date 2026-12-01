import { MINIO } from "./catalog";
import { composeUp } from "./compose";
import { renderEdgeAndObsConfig, renderEnvFiles } from "./env-render";
import { ensureInstall, ensureWorkspaceBuild } from "./install";
import { ensureMigrationsAndSeed } from "./migrate";
import type { PipelineContext, PipelineStep } from "./pipeline";
import { effectivePort, requirePort } from "./ports";
import { isPortListening, waitForCaddyHttp, waitForHttp, waitForPort, waitForPostgresReady } from "./probes";
import { startHostServers, waitForServersReady } from "./servers";
import { ensureWorktree, worktreeExists } from "./worktree";

/**
 * Whether the infra containers are already up — used to skip the compose-up + readiness-wait steps
 * on a re-run. The db + pgadmin ports signal the foundational layer; Caddy's HTTPS port is the
 * bellwether for the observability/meili/glitchtip stack (it can't be up without the network).
 */
async function infraUp(ctx: PipelineContext): Promise<boolean> {
    const { meta } = ctx;
    const foundation = (await isPortListening(meta.ports.db)) && (await isPortListening(meta.ports.pgadmin));
    const caddyHttps = effectivePort(meta, "caddyHttps");
    const edge = caddyHttps !== null ? await isPortListening(caddyHttps) : true;
    if (!foundation || !edge) return false;
    /**
     * A lite spin that is being upgraded has its foundation + edge already listening, so the
     * observability gate is what tells `composeUp` there is still work to do. Probing Prometheus
     * (the cheapest always-on member of that stack) keeps `upgrade` from short-circuiting.
     */
    if (meta.profile !== "full") return true;
    const prometheus = effectivePort(meta, "prometheus");
    return prometheus === null || (await isPortListening(prometheus));
}

async function waitForInfraReady(ctx: PipelineContext): Promise<void> {
    const { meta, compose } = ctx;
    await waitForPostgresReady(compose, meta.ports.db, 60_000);
    await waitForPort(requirePort(meta, "redis"), 30_000, "redis");
    await waitForPort(requirePort(meta, "caddyHttps"), 30_000, "caddy");
    await waitForHttp(`http://localhost:${requirePort(meta, "meilisearch")}/health`, 30_000, "meilisearch");
    const minioPort = requirePort(meta, "minio");
    await waitForHttp(`http://localhost:${minioPort}/minio/health/ready`, 60_000, "minio");
    /**
     * The bucket comes from the one-shot `minio-init` container, which can finish after MinIO itself
     * is ready. Seeding uploads product images, so gate on the bucket + its public-read policy: an
     * anonymous GET of a missing key answers 404 (`NoSuchKey`) only once both exist, and 403 before.
     */
    await waitForHttp(`http://localhost:${minioPort}/${MINIO.bucket}/.spin-ready-probe`, 60_000, "minio bucket", [404]);
    /**
     * Lite spins never start these, and GlitchTip alone can hold a bring-up for three minutes on a
     * cold image — which is most of why lite exists.
     */
    if (meta.profile !== "full") return;
    await waitForCaddyHttp(meta, "prom", "/-/ready", 30_000, "prometheus");
    await waitForCaddyHttp(meta, "grafana", "/api/health", 60_000, "grafana");
    await waitForCaddyHttp(meta, "errors", "/api/0/", 180_000, "glitchtip", [200, 401, 403]);
}

/**
 * The ordered bring-up steps. Caddy (edge) comes up with the infra **before** the host processes,
 * and the agent panel is started last (inside `startServers`). Every step is idempotent, which is
 * what lets `spin upgrade` simply flip the profile and re-run the whole pipeline: the unchanged
 * steps skip themselves and only the compose + readiness steps do real work.
 */
export function pipelineSteps(): PipelineStep[] {
    return [
        {
            name: "worktree",
            describe: () => "Create worktree + branch",
            isComplete: (ctx) => !ctx.worktree || worktreeExists(ctx.meta),
            run: (ctx) => ensureWorktree(ctx.meta),
        },
        {
            name: "renderEnv",
            describe: () => "Render per-spin env files",
            run: (ctx) => renderEnvFiles(ctx.meta),
        },
        {
            name: "renderConfig",
            describe: () => "Render Caddyfile + observability config",
            run: (ctx) => renderEdgeAndObsConfig(ctx.meta),
        },
        {
            name: "composeUp",
            describe: () => "Start infra containers (docker compose up)",
            isComplete: infraUp,
            run: (ctx) => composeUp(ctx.compose),
        },
        {
            name: "waitInfra",
            describe: () => "Wait for infra readiness",
            isComplete: infraUp,
            run: waitForInfraReady,
        },
        {
            name: "install",
            describe: () => "Install dependencies",
            run: (ctx) => ensureInstall(ctx.meta),
        },
        {
            name: "packagesBuild",
            describe: () => "Build the workspace packages the apps import",
            run: (ctx) => ensureWorkspaceBuild(ctx.meta),
        },
        {
            name: "migrate",
            describe: () => "Bootstrap roles + migrate + seed",
            run: (ctx) => ensureMigrationsAndSeed(ctx.meta, ctx.compose),
        },
        {
            name: "startServers",
            describe: () => "Start host processes (apps + panel)",
            run: (ctx) => startHostServers(ctx.meta, { withWeb: ctx.withWeb }),
        },
        {
            name: "waitServers",
            describe: () => "Wait for host processes",
            run: (ctx) => waitForServersReady(ctx.meta, { withWeb: ctx.withWeb }),
        },
    ];
}
