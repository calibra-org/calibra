import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/**
 * Rebuilds one MCP eval shop from scratch (`docs/mcp.md` §8.1): the runner calls it before each write
 * task so every write starts from the same shop. Only `eval-read` and `eval-write-<n>` are accepted;
 * the shop's entry in the tokens file is replaced (the tokens are deterministic, so they do not
 * change). Refuses in production and unless `MCP_EVAL_ENABLED=true` with an `MCP_EVAL_SECRET`.
 *
 *   MCP_EVAL_ENABLED=true MCP_EVAL_SECRET=… node ace mcp:eval:reset --slug=eval-write-1
 */
export default class McpEvalReset extends BaseCommand {
    static commandName = "mcp:eval:reset";
    static description = "Rebuild one MCP eval shop (eval-read or eval-write-<n>) from scratch.";

    static options: CommandOptions = { startApp: true };

    @flags.string({ description: "The eval shop slug: eval-read or eval-write-<n>.", required: true })
    declare slug: string;

    @flags.string({ description: "Tokens file path. Default: <repo>/.spin/mcp-eval-tokens.json." })
    declare tokensOut?: string;

    async run() {
        const { assertEvalFixturesAllowed, EvalFixturesRefused, isEvalSlug } = await import("#database/seed_modules/eval/guard");
        try {
            assertEvalFixturesAllowed(McpEvalReset.commandName);
        } catch (error) {
            if (!(error instanceof EvalFixturesRefused)) throw error;
            this.logger.error(error.message);
            this.exitCode = 1;
            return;
        }
        if (!isEvalSlug(this.slug)) {
            this.logger.error(`"${this.slug}" is not an eval shop slug (eval-read or eval-write-<n>)`);
            this.exitCode = 1;
            return;
        }
        const { buildEvalShops, defaultTokensPath } = await import("#database/seed_modules/eval/runner");
        const [shop] = await buildEvalShops([this.slug], this.tokensOut ?? defaultTokensPath(), false);
        this.logger.success(`${shop!.slug} rebuilt (tenant ${shop!.tenantId}, ${shop!.summary.orders} orders)`);
    }
}
