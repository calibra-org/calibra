import type { Command } from "commander";

import { observabilityComposeServices } from "../core/catalog";
import { composeRemove, composeUp } from "../core/compose";
import { buildComposeOptions, pdfComposeFile } from "../core/compose-assembly";
import { writeApiEnv } from "../core/env-render";
import { printHandoffCard } from "../core/handoff";
import { enablePdf, ensureMarketingPort, ensureMcpPort, loadMetaOrFail, writeMeta } from "../core/meta";
import { runPipeline } from "../core/pipeline";
import { pipelineSteps, waitForPdfService } from "../core/pipeline-steps";
import { LOCAL_SLUG } from "../core/slug";
import { log } from "../log";

/**
 * Promote an existing spin from the default `lite` profile to `full` — in place, without losing the
 * database, the seeded tenants, or the allocated ports.
 *
 * The whole implementation is "flip the persisted profile, then re-run the normal pipeline". That
 * works because every step is idempotent: the worktree exists, deps are installed, the SDK is built
 * and the DB is seeded, so those steps skip themselves, while `renderEnv` picks up the telemetry
 * env, `composeUp` sees the two extra compose files and creates only the missing containers, and
 * `waitInfra` gates on the observability stack it now expects. Host processes are restarted by
 * `startServers` so the api boots with the OTLP exporter enabled.
 */
export async function runUpgrade(
    slug: string,
    opts: { web?: boolean; withMarketing?: boolean; withMcp?: boolean; withPdf?: boolean },
): Promise<void> {
    if (opts.withPdf) {
        if (opts.withMarketing || opts.withMcp) {
            throw new Error("`--with-pdf` adds the PDF service alone: run the upgrade once with it, once with the other flags");
        }
        return addPdfService(slug);
    }
    const meta = await loadMetaOrFail(slug);
    if (meta.profile === "full") {
        log.skip(`spin ${slug} already runs the full profile`);
        return;
    }

    meta.profile = "full";
    await writeMeta(meta);
    log.info(`spin ${slug} — upgrading lite → full (observability + error tracking)`);
    const withMarketing = Boolean(opts.withMarketing);
    if (withMarketing) await ensureMarketingPort(meta);
    const withMcp = Boolean(opts.withMcp);
    if (withMcp) await ensureMcpPort(meta);

    await runPipeline(pipelineSteps(), {
        meta,
        compose: buildComposeOptions(meta),
        worktree: slug !== LOCAL_SLUG,
        withWeb: opts.web !== false,
        withMarketing,
        withMcp,
    });
    printHandoffCard(meta, { withWeb: opts.web !== false, withMarketing, withMcp });
}

/**
 * `upgrade --with-pdf`: adds the PDF service to a running spin that came up without it (every start
 * runs it now), and touches nothing else. The
 * profile stays, no other container is recreated and no host process restarts, so a spin somebody is
 * using keeps running; the api reads its new `GOTENBERG_URL` when it is next restarted.
 */
async function addPdfService(slug: string): Promise<void> {
    const meta = await loadMetaOrFail(slug);
    if (!(await enablePdf(meta))) throw new Error(`${pdfComposeFile(meta)} is missing: update the spin's branch first`);
    log.step(`spin ${slug} — adding the PDF service on :${meta.ports.gotenberg}`);
    await composeUp(buildComposeOptions(meta), ["gotenberg"]);
    await waitForPdfService(meta);
    await writeApiEnv(meta);
    log.success(`spin ${slug} runs the PDF service`);
    log.info(
        "restart the API to use it (the restart button of the spin panel, or the next `pnpm spin`): it reads GOTENBERG_URL at boot",
    );
}

/**
 * The inverse: drop back to `lite`, freeing the observability containers while keeping the database,
 * the seeded tenants and the ports. Their named volumes are left in place, so upgrading again
 * restores the dashboards and metric history. Order matters — the containers are removed *before*
 * the profile flips, because `composeFiles` stops declaring them afterwards and compose can only
 * remove services it can still name.
 */
export async function runDowngrade(slug: string): Promise<void> {
    const meta = await loadMetaOrFail(slug);
    if (meta.profile === "lite") {
        log.skip(`spin ${slug} already runs the lite profile`);
        return;
    }

    log.step(`spin ${slug} — removing the observability stack`);
    await composeRemove(buildComposeOptions(meta), observabilityComposeServices());

    meta.profile = "lite";
    await writeMeta(meta);
    /** The api keeps its OTLP exporter until the env is re-rendered, which the next start does. */
    log.success(`spin ${slug} is now lite — run \`pnpm spin ${slug === LOCAL_SLUG ? "local" : slug}\` to re-render its env`);
}

export function registerUpgrade(program: Command): void {
    program
        .command("upgrade")
        .argument("[slug]", "sandbox slug", LOCAL_SLUG)
        .description("add the observability stack to a running lite spin (keeps data + ports)")
        .option("--no-web", "skip the storefront (web); it restarts by default")
        .option("--with-web", "no-op: the storefront restarts by default (kept for old scripts)")
        .option("--with-marketing", "also run the raayti.com marketing site (next dev, off by default)")
        .option("--with-mcp", "also run the MCP server for AI apps (apps/mcp, off by default)")
        .option("--with-pdf", "only add the PDF service to a spin running without it, restarting nothing (every start runs it)")
        .action(async (slug: string, opts: { web?: boolean; withMarketing?: boolean; withMcp?: boolean; withPdf?: boolean }) => {
            await runUpgrade(slug, opts);
        });

    program
        .command("downgrade")
        .argument("[slug]", "sandbox slug", LOCAL_SLUG)
        .description("remove the observability stack from a spin, back to lite (keeps data + ports)")
        .action(async (slug: string) => {
            await runDowngrade(slug);
        });
}
