import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

/**
 * Turbo's strict env mode hands a task only the variables `turbo.json` declares. The Docker image builds
 * through `turbo run build`, so a build-time variable `next.config.ts` reads must be declared there or
 * the production image silently loses it (verification finding 3: `deploymentId` was undefined).
 */
describe("build-time env reaches next build through turbo", () => {
    const turbo = JSON.parse(readFileSync(new URL("../../../../turbo.json", import.meta.url), "utf8")) as {
        globalEnv?: string[];
        tasks: { build: { env?: string[] } };
    };
    const declared = new Set([...(turbo.globalEnv ?? []), ...(turbo.tasks.build.env ?? [])]);
    const config = readFileSync(new URL("../../next.config.ts", import.meta.url), "utf8");

    for (const name of ["CALIBRA_TAG", "CALIBRA_CACHE_HANDLERS"]) {
        it(`${name} is read by next.config.ts and declared for the build task`, () => {
            assert.ok(config.includes(`process.env.${name}`), `next.config.ts no longer reads ${name}`);
            assert.ok(declared.has(name), `turbo.json does not pass ${name} to the build`);
        });
    }
});
