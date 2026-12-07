import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";

/**
 * Boundaries of `node ace dev:demo-catalog-images`. The photos it pulls belong to Digikala and the
 * brands, so the command is a local-development convenience and nothing more:
 *
 * - it refuses to run in production (`app.inProduction` **or** `NODE_ENV=production`, either one);
 * - the one exception is the staging deployment, and only when the deploy opts in explicitly
 *   (`RAAYTI_ENV=staging` **and** `DEMO_CONTENT_ON_STAGING=true`, owner's call 2026-12-07: staging
 *   always carries the Volta shop to test with). A production deployment never sets either;
 * - its cache (downloaded images + API JSON) must live outside the git checkout, so nothing it
 *   fetches can be committed by accident.
 */
export class DemoCatalogRefusedError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "DemoCatalogRefusedError";
    }
}

/** Default cache: `DEMO_CACHE_DIR` (the staging volume), else next to the Digikala research notes, outside every repo. */
export function defaultDemoCacheDir(): string {
    return process.env.DEMO_CACHE_DIR || resolve(homedir(), "calibra-org/research/digikala-storefront/demo-cache");
}

export interface DemoGuardEnv {
    inProduction: boolean;
    nodeEnv: string | undefined;
    /** `RAAYTI_ENV`: which deployment this is, independent of `NODE_ENV`. */
    raaytiEnv?: string | undefined;
    /** `DEMO_CONTENT_ON_STAGING`: the deploy's explicit opt-in; meaningless outside staging. */
    stagingOptIn?: string | undefined;
}

/** The guard's inputs as this process sees them. */
export function demoGuardEnv(inProduction: boolean): DemoGuardEnv {
    return {
        inProduction,
        nodeEnv: process.env.NODE_ENV,
        raaytiEnv: process.env.RAAYTI_ENV,
        stagingOptIn: process.env.DEMO_CONTENT_ON_STAGING,
    };
}

/** True for the staging deployment that opted in to the demo content; never for production. */
export function isStagingDemoOptIn(env: DemoGuardEnv): boolean {
    return env.raaytiEnv === "staging" && env.stagingOptIn === "true";
}

export function assertDemoCatalogAllowed(env: DemoGuardEnv, commandName = "dev:demo-catalog-images"): void {
    if ((env.inProduction || env.nodeEnv === "production") && !isStagingDemoOptIn(env)) {
        throw new DemoCatalogRefusedError(
            `${commandName} is local-development only and refuses to run in production — the demo content is third-party.`,
        );
    }
}

/** `root` when it is a git checkout of this monorepo, else `null` (a built image holds no checkout). */
export function checkoutRoot(root: string): string | null {
    return existsSync(join(root, "pnpm-workspace.yaml")) ? root : null;
}

/**
 * Throws when `cacheDir` is inside (or equal to) `repoRoot`; returns the resolved absolute path.
 * `repoRoot = null` (no checkout, e.g. the staging image) has nothing to commit by accident.
 */
export function assertCacheOutsideRepo(cacheDir: string, repoRoot: string | null): string {
    const abs = resolve(cacheDir);
    if (repoRoot === null) return abs;
    const rel = relative(resolve(repoRoot), abs);
    if (rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) {
        throw new DemoCatalogRefusedError(
            `Refusing cache dir ${abs}: it is inside the repository (${resolve(repoRoot)}). Downloaded images must never be committable — pick a path outside the checkout.`,
        );
    }
    return abs;
}
