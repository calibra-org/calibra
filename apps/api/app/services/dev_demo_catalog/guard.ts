import { homedir } from "node:os";
import { isAbsolute, relative, resolve } from "node:path";

/**
 * Boundaries of `node ace dev:demo-catalog-images`. The photos it pulls belong to Digikala and the
 * brands, so the command is a local-development convenience and nothing more:
 *
 * - it refuses to run in production (`app.inProduction` **or** `NODE_ENV=production`, either one);
 * - its cache (downloaded images + API JSON) must live outside the git checkout, so nothing it
 *   fetches can be committed by accident.
 */
export class DemoCatalogRefusedError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "DemoCatalogRefusedError";
    }
}

/** Default cache: next to the Digikala research notes, outside every repo. */
export function defaultDemoCacheDir(): string {
    return resolve(homedir(), "calibra-org/research/digikala-storefront/demo-cache");
}

export function assertDemoCatalogAllowed(
    env: { inProduction: boolean; nodeEnv: string | undefined },
    commandName = "dev:demo-catalog-images",
): void {
    if (env.inProduction || env.nodeEnv === "production") {
        throw new DemoCatalogRefusedError(
            `${commandName} is local-development only and refuses to run in production — the demo content is third-party.`,
        );
    }
}

/** Throws when `cacheDir` is inside (or equal to) `repoRoot`; returns the resolved absolute path. */
export function assertCacheOutsideRepo(cacheDir: string, repoRoot: string): string {
    const abs = resolve(cacheDir);
    const rel = relative(resolve(repoRoot), abs);
    if (rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) {
        throw new DemoCatalogRefusedError(
            `Refusing cache dir ${abs}: it is inside the repository (${resolve(repoRoot)}). Downloaded images must never be committable — pick a path outside the checkout.`,
        );
    }
    return abs;
}
