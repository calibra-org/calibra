import { join } from "node:path";

import { log } from "../log";

import { type ComposeOptions, composeExec } from "./compose";
import { run } from "./exec";
import { writeMeta } from "./meta";
import type { SpinMeta } from "./meta";
import { DB_ROLES } from "./secrets";
import { LOCAL_SLUG } from "./slug";

/**
 * What the database itself says about seed data: `true` / `false` when the probe answered, `null`
 * when it could not be read (container not exec-able, unexpected output).
 */
export type SeedProbe = boolean | null;

export type SeedDecision =
    | { action: "seed"; staleFlag: boolean }
    | { action: "skip"; adoptFlag: boolean }
    | { action: "skip-unverified" };

/**
 * Decide whether to seed. The database is the source of truth and `meta.seeded` is only a fallback.
 * The flag lives in spin's state file and outlives the data. A volume that gets recreated, wiped,
 * or restored from elsewhere leaves `seeded: true` pointing at an empty database. Every login then
 * fails with "Tenant not found", and spin keeps skipping the seed that would fix it.
 */
export function decideSeed(probe: SeedProbe, flag: boolean): SeedDecision {
    if (probe === true) return { action: "skip", adoptFlag: !flag };
    if (probe === false) return { action: "seed", staleFlag: flag };
    if (flag) return { action: "skip-unverified" };
    return { action: "seed", staleFlag: false };
}

/** Parse `psql -tA` output of `select exists(...)` — `t` / `f`, anything else is unreadable. */
export function parseExistsOutput(output: string): SeedProbe {
    const value = output.trim().split("\n").at(-1)?.trim();
    if (value === "t") return true;
    if (value === "f") return false;
    return null;
}

/**
 * Ask Postgres whether any tenant row exists. Runs as the container superuser over the local
 * socket, so RLS cannot hide rows the way it would on the `raayti_app` connection. A tenant is the
 * root of every seeded graph, so no tenants means nothing usable was seeded.
 */
async function probeSeeded(compose: ComposeOptions): Promise<SeedProbe> {
    const result = await composeExec(compose, "db", [
        "psql",
        "-U",
        DB_ROLES.superuser.user,
        "-d",
        DB_ROLES.database,
        "-tAc",
        "select exists(select 1 from tenants)",
    ]);
    if (!result.ok) return null;
    return parseExistsOutput(result.output);
}

/**
 * Whether a failed `psql` login says the spin's database predates the Raayti rename: its volume was
 * initialised with the old superuser and database names, so the current ones do not exist.
 */
export function isPreRenameDatabase(output: string): boolean {
    return new RegExp(`(?:role|database) "${DB_ROLES.superuser.user}" does not exist`).test(output);
}

/**
 * Stop with the fix instead of a role error from deep inside `db:bootstrap-roles`. A spin provisioned
 * before the rename keeps its old compose project and volumes (they are pinned in its meta), so its
 * Postgres has the old names until the developer converts it in place or purges it.
 */
async function assertDatabaseRenamed(meta: SpinMeta, compose: ComposeOptions): Promise<void> {
    const result = await composeExec(compose, "db", [
        "psql",
        "-U",
        DB_ROLES.superuser.user,
        "-d",
        DB_ROLES.database,
        "-tAc",
        "select 1",
    ]);
    if (result.ok || !isPreRenameDatabase(result.output)) return;
    const purge = meta.slug === LOCAL_SLUG ? "`just spin-down --purge`" : `\`pnpm spin stop ${meta.slug} --purge\``;
    throw new Error(
        `spin "${meta.slug}" has a database created before the Raayti rename (${result.output.trim().split("\n").at(-1)}). ` +
            `Convert it in place (docs/rebrand-raayti.md, "Local development migration") or wipe it with ${purge}, then start the spin again.`,
    );
}

/**
 * Multi-tenant DB bring-up. The two RLS roles must exist before the first migration:
 *  1. `db:bootstrap-roles` (superuser) creates `raayti_app` (NOBYPASSRLS) + `raayti_admin` (BYPASSRLS).
 *  2. migrations run as `raayti_admin` so they own the schema.
 *  3. the seeder runs as `raayti_admin` (BYPASSRLS) so it can write across every tenant — running
 *     it on the default `raayti_app` connection would silently return zero rows under RLS and
 *     leave every shop looking empty (indistinguishable from a tenancy bug).
 *
 * Seeding is gated on the database's own contents (see {@link decideSeed}); `--connection=postgres_admin`
 * is hard-coded, never inferred.
 */
export async function ensureMigrationsAndSeed(meta: SpinMeta, compose: ComposeOptions): Promise<void> {
    const apiCwd = join(meta.worktreePath, "apps/api");

    await assertDatabaseRenamed(meta, compose);

    log.step("db: bootstrap-roles");
    await run("node", ["ace", "db:bootstrap-roles"], { cwd: apiCwd });

    log.step("db: migration:run (postgres_admin)");
    await run("node", ["ace", "migration:run", "--connection=postgres_admin"], { cwd: apiCwd });

    const decision = decideSeed(await probeSeeded(compose), meta.seeded);
    if (decision.action === "skip") {
        log.skip("db: seed (tenants present)");
        if (decision.adoptFlag) {
            meta.seeded = true;
            await writeMeta(meta);
        }
        return;
    }
    if (decision.action === "skip-unverified") {
        log.warn(
            "db: could not verify seed data; trusting the seeded flag. Run `node ace db:seed --connection=postgres_admin` in apps/api if logins fail.",
        );
        return;
    }
    if (decision.staleFlag) log.warn("db: marked seeded but no tenants found (volume reset?), reseeding");
    log.step("db: db:seed (postgres_admin)");
    await run("node", ["ace", "db:seed", "--connection=postgres_admin"], { cwd: apiCwd });
    meta.seeded = true;
    await writeMeta(meta);
}
