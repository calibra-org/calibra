import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/**
 * Builds the MCP eval shops (`docs/mcp.md` §8.1): the read shop `eval-read` (~300 products, 400
 * customers, 2,000 orders over six months, planted rows the eval tasks name) and `--write-shops`
 * small write shops `eval-write-<n>`. Each is torn down and provisioned again, so a run is a clean,
 * deterministic shop; the personal tokens of every role × access level go to the git-ignored tokens
 * file (`--tokens-out`, default `<repo>/.spin/mcp-eval-tokens.json`, mode 0600). Refuses in
 * production and unless `MCP_EVAL_ENABLED=true` with an `MCP_EVAL_SECRET`.
 *
 *   MCP_EVAL_ENABLED=true MCP_EVAL_SECRET=… node ace mcp:eval:seed --write-shops=2
 */
export default class McpEvalSeed extends BaseCommand {
    static commandName = "mcp:eval:seed";
    static description = "Build the MCP eval shops (eval-read + eval-write-<n>) and write their tokens file.";

    static options: CommandOptions = { startApp: true };

    @flags.number({ description: "How many write shops to build (0–9). Default: 2." })
    declare writeShops?: number;

    @flags.boolean({ description: "Skip the read shop (rebuild only the write shops)." })
    declare skipRead?: boolean;

    @flags.string({ description: "Tokens file path. Default: <repo>/.spin/mcp-eval-tokens.json." })
    declare tokensOut?: string;

    async run() {
        const { assertEvalFixturesAllowed, EvalFixturesRefused } = await import("#database/seed_modules/eval/guard");
        try {
            assertEvalFixturesAllowed(McpEvalSeed.commandName);
        } catch (error) {
            if (!(error instanceof EvalFixturesRefused)) throw error;
            this.logger.error(error.message);
            this.exitCode = 1;
            return;
        }
        const count = this.writeShops ?? 2;
        if (!Number.isInteger(count) || count < 0 || count > 9) {
            this.logger.error("--write-shops must be an integer from 0 to 9");
            this.exitCode = 1;
            return;
        }
        const { allEvalSlugs, buildEvalShops, defaultTokensPath } = await import("#database/seed_modules/eval/runner");
        const slugs = allEvalSlugs(count).filter((slug) => !(this.skipRead && slug === "eval-read"));
        const tokensPath = this.tokensOut ?? defaultTokensPath();
        const started = Date.now();
        const built = await buildEvalShops(slugs, tokensPath, !this.skipRead);
        for (const shop of built) {
            const s = shop.summary;
            this.logger.success(
                `${shop.slug} (tenant ${shop.tenantId}): ${s.products} products, ${s.categories} categories, ${s.customers} customers, ${s.orders} orders, ${s.coupons} coupons, ${s.reviews} reviews, ${s.returns} returns, ${s.salesInvoices} sales invoices`,
            );
        }
        this.logger.info(`tokens: ${tokensPath} (${built.length} shops, ${Math.round((Date.now() - started) / 1000)} s)`);
    }
}
