import type { Command } from "commander";

import { buildComposeOptions } from "../core/compose-assembly";
import { printHandoffCard } from "../core/handoff";
import { ensureMarketingPort, loadOrInitMeta, type SpinMeta } from "../core/meta";
import { runPipeline } from "../core/pipeline";
import { pipelineSteps } from "../core/pipeline-steps";
import { assertSlug } from "../core/slug";
import { log } from "../log";

interface StartOptions {
    /** `false` only with `--no-web`; the storefront starts by default. */
    web?: boolean;
    /** Bring the observability stack up with everything else instead of the default lite set. */
    full?: boolean;
    /** `--with-marketing`: also run the marketing site (off by default, for RAM). */
    withMarketing?: boolean;
}

/** Print the one-line provisioning header (slug, paths, key ports). */
export function printStartHeader(meta: SpinMeta, mode: string): void {
    log.info(`spin ${meta.slug} — ${mode}`);
    log.info(`  profile  ${meta.profile}`);
    log.info(`  worktree ${meta.worktreePath}`);
    log.info(`  branch   ${meta.branch}`);
    log.info(`  ports    api=${meta.ports.api} admin=${meta.ports.admin} db=${meta.ports.db} pgadmin=${meta.ports.pgadmin}`);
    if (typeof meta.ports.marketing === "number") log.info(`           marketing=${meta.ports.marketing}`);
}

/** Bring up (or resume) a worktree spin for `slug`, then print the handoff card. */
export async function runStart(slug: string, opts: StartOptions): Promise<void> {
    assertSlug(slug);
    const meta = await loadOrInitMeta(slug, opts.full ? { profile: "full" } : {});
    const withMarketing = Boolean(opts.withMarketing);
    if (withMarketing) await ensureMarketingPort(meta);
    printStartHeader(meta, "worktree spin");
    await runPipeline(pipelineSteps(), {
        meta,
        compose: buildComposeOptions(meta),
        worktree: true,
        withWeb: opts.web !== false,
        withMarketing,
    });
    printHandoffCard(meta, { withWeb: opts.web !== false, withMarketing });
}

export function registerStart(program: Command): void {
    program
        .command("start")
        .argument("<slug>", "sandbox slug")
        .description("bring up the raayti stack in a dedicated worktree + branch for <slug>")
        .option("--no-web", "skip the storefront (web); it starts by default")
        .option("--with-web", "no-op: the storefront starts by default (kept for old scripts)")
        .option("--with-marketing", "also run the raayti.com marketing site (next dev, off by default)")
        .option("--full", "also run observability + error tracking (default: lite)")
        .action(async (slug: string, opts: StartOptions) => {
            await runStart(slug, opts);
        });
}
