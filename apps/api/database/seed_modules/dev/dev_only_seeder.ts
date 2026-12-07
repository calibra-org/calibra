import app from "@adonisjs/core/services/app";
import { BaseSeeder } from "@adonisjs/lucid/seeders";
import type { QueryClientContract } from "@adonisjs/lucid/types/database";

import { demoGuardEnv, isStagingDemoOptIn } from "#services/dev_demo_catalog/guard";

/**
 * Node environments allowed to run LOCAL-DEV seed data (known passwords, demo tenants, fake
 * catalogs). Values are Adonis' normalised `app.nodeEnvironment` — `NODE_ENV=testing` normalises to
 * `test`, so `test` is the spelling that matches the Japa run.
 */
export const DEV_SEED_ENVIRONMENTS: readonly string[] = ["development", "test"];

/** Thrown when dev seed data is about to be written in production. */
export class DevSeedInProductionError extends Error {
    constructor(seederName: string) {
        super(`Refusing to run dev seeder "${seederName}" with NODE_ENV=production — dev seed data never ships to production.`);
        this.name = "DevSeedInProductionError";
    }
}

/**
 * Defensive guard behind {@link DevOnlySeeder}: throws in production regardless of how the seeder was
 * reached (orchestrator, a test helper, `db:bulk-seed`, a hand-written script). `nodeEnvironment`
 * defaults to the running app's and is a parameter only so the guard itself is unit-testable.
 *
 * The one exception is the staging deployment's per-run demo opt-in (`RAAYTI_ENV=staging` +
 * `DEMO_CONTENT_ON_STAGING=true`, set only by bootstrap's `volta` step), so `dev:demo-shop` can give
 * staging's Volta its demo orders; a production deployment never sets either.
 */
export function assertDevSeedAllowed(
    seederName: string,
    nodeEnvironment: string = app.nodeEnvironment,
    stagingOptIn: boolean = isStagingDemoOptIn(demoGuardEnv(true)),
): void {
    if (nodeEnvironment === "production" && !stagingOptIn) throw new DevSeedInProductionError(seederName);
}

/**
 * Base class for every LOCAL-DEV seeder (`database/seed_modules/dev/*`). Two layers:
 *
 * - `static environment` — Lucid's own seeder env guard, honoured by the runner and mirrored by
 *   `MainSeeder` when it decides whether to run the dev set.
 * - a constructor check — refuses to even instantiate under `NODE_ENV=production`, so a dev seeder
 *   imported directly can't slip past the orchestrator.
 */
export abstract class DevOnlySeeder extends BaseSeeder {
    static environment = [...DEV_SEED_ENVIRONMENTS];

    constructor(client: QueryClientContract) {
        super(client);
        assertDevSeedAllowed(new.target.name);
    }
}
