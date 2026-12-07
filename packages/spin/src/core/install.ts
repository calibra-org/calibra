import { log } from "../log";

import { run } from "./exec";
import type { SpinMeta } from "./meta";

/**
 * Install dependencies. Always runs — the presence of `node_modules` says nothing about whether it
 * matches the lockfile, and a **stale** tree is worse than a missing one because it fails far from
 * its cause: a dependency bump lands, the directory still exists, install is skipped, and the app
 * boots against the previous resolution. That surfaces as an unrelated-looking build error
 * (`Export X doesn't exist in target module`) or, worse, two copies of a transitive dependency
 * whose behaviour silently diverges. pnpm is a no-op in a second or two when the tree is already
 * in sync, so correctness beats the seconds saved — the same trade-off {@link ensureWorkspaceBuild}
 * makes just below.
 */
export async function ensureInstall(meta: SpinMeta): Promise<void> {
    log.step("install: pnpm install");
    await run("pnpm", ["install"], { cwd: meta.worktreePath });
}

/**
 * Every workspace package an app imports from its built `dist`, before the apps boot or migrate.
 * Built as the dependency closure (`<app>^...`) of the apps, so a package added later is
 * picked up without touching this list.
 */
const WORKSPACE_BUILD_FILTERS = [
    "@raayti/api^...",
    "@raayti/web^...",
    "@raayti/admin^...",
    "@raayti/platform^...",
    "@raayti/marketing^...",
    "@raayti/mcp^...",
];

/**
 * (Re)build the workspace packages the apps import from `dist` (`@raayti/sdk`, `@raayti/links`,
 * `@raayti/composer`, …) before the migrations and the apps run. A fresh worktree has no `dist` at
 * all, and the API imports `@raayti/links` and `@raayti/composer` at runtime, so a migration that
 * uses them crashes with "Cannot find module". A **stale** dist is worse and silent: an SDK built
 * before a client was added (e.g. the Phase-5 `platform` client) leaves `api.platform` undefined, so
 * the platform login throws a generic "sign-in failed". The builds are fast (tsdown), so we always
 * rebuild rather than skip on existence — correctness beats the few seconds saved.
 */
export async function ensureWorkspaceBuild(meta: SpinMeta): Promise<void> {
    log.step("packages: pnpm build (dependencies of api, web, admin, platform, marketing, mcp)");
    const filters = WORKSPACE_BUILD_FILTERS.flatMap((filter) => ["--filter", filter]);
    await run("pnpm", [...filters, "run", "build"], { cwd: meta.worktreePath });
}
