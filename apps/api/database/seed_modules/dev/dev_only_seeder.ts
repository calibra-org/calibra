import app from "@adonisjs/core/services/app";
import { BaseSeeder } from "@adonisjs/lucid/seeders";
import type { QueryClientContract } from "@adonisjs/lucid/types/database";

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
 */
export function assertDevSeedAllowed(seederName: string, nodeEnvironment: string = app.nodeEnvironment): void {
    if (nodeEnvironment === "production") throw new DevSeedInProductionError(seederName);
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
