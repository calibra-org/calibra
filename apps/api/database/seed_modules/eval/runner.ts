import app from "@adonisjs/core/services/app";

import { buildEvalShop, type BuiltEvalShop } from "#database/seed_modules/eval/eval_shop";
import { EVAL_READ_SLUG, evalWriteSlug, READ_SEED, WRITE_SEED } from "#database/seed_modules/eval/fixtures";
import { EVAL_SLUG_PATTERN } from "#database/seed_modules/eval/guard";
import { writeEvalTokens } from "#database/seed_modules/eval/tokens";
import env from "#start/env";

/** The default tokens file: `<repo>/.spin/mcp-eval-tokens.json` (git-ignored). */
export function defaultTokensPath(): string {
    return app.makePath("..", "..", ".spin", "mcp-eval-tokens.json");
}

/** The eval secret; the guard has already checked it is set. */
export function evalSecret(): string {
    const secret = env.get("MCP_EVAL_SECRET");
    if (!secret) throw new Error("MCP_EVAL_SECRET is not set");
    return secret;
}

/** The kind and PRNG seed of an eval slug: `eval-read`, or `eval-write-<n>` with `WRITE_SEED + n`. */
export function evalShopSpec(slug: string): { kind: "read" | "write"; seed: number } {
    const match = EVAL_SLUG_PATTERN.exec(slug);
    if (!match) throw new Error(`"${slug}" is not an eval shop slug (eval-read or eval-write-<n>)`);
    if (slug === EVAL_READ_SLUG) return { kind: "read", seed: READ_SEED };
    return { kind: "write", seed: WRITE_SEED + Number(slug.slice("eval-write-".length)) };
}

/** Builds the given eval shops one after the other and merges their tokens into the tokens file. */
export async function buildEvalShops(slugs: string[], tokensPath: string, replace: boolean): Promise<BuiltEvalShop[]> {
    const secret = evalSecret();
    const built: BuiltEvalShop[] = [];
    for (const slug of slugs) built.push(await buildEvalShop({ slug, ...evalShopSpec(slug), secret }));
    await writeEvalTokens(tokensPath, Object.fromEntries(built.map((shop) => [shop.slug, shop.entry])), replace);
    return built;
}

/** The read shop and `count` write shops. */
export function allEvalSlugs(count: number): string[] {
    return [EVAL_READ_SLUG, ...Array.from({ length: count }, (_, i) => evalWriteSlug(i + 1))];
}
