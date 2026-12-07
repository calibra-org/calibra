import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/**
 * Evaluates the MCP eval runner's computed expectations (`docs/mcp.md` §8.1) against one eval shop:
 * reads `{ "shop": "<slug>", "expectations": [{ id, kind, params }] }` as JSON on stdin and prints
 * `{ "results": [{ id, ok, value | error }] }` as one JSON line on stdout. Read-only (every batch is
 * rolled back). Same guard as the other `mcp:eval:*` commands.
 *
 *   echo '{"shop":"eval-read","expectations":[{"id":"a","kind":"shop"}]}' | node ace mcp:eval:expect
 */
export default class McpEvalExpect extends BaseCommand {
    static commandName = "mcp:eval:expect";
    static description = "Evaluate MCP eval expectations (JSON on stdin) against an eval shop.";

    static options: CommandOptions = { startApp: true };

    @flags.string({ description: "Read the request from this file instead of stdin." })
    declare input?: string;

    async run() {
        const { assertEvalFixturesAllowed, EvalFixturesRefused, isEvalSlug } = await import("#database/seed_modules/eval/guard");
        try {
            assertEvalFixturesAllowed(McpEvalExpect.commandName);
        } catch (error) {
            if (!(error instanceof EvalFixturesRefused)) throw error;
            this.logger.error(error.message);
            this.exitCode = 1;
            return;
        }
        const raw = this.input ? await (await import("node:fs/promises")).readFile(this.input, "utf8") : await readStdin();
        const request = JSON.parse(raw) as { shop?: unknown; expectations?: unknown };
        if (typeof request.shop !== "string" || !isEvalSlug(request.shop) || !Array.isArray(request.expectations)) {
            this.logger.error('expected { "shop": "eval-…", "expectations": [...] }');
            this.exitCode = 1;
            return;
        }
        const { evaluateExpectations } = await import("#database/seed_modules/eval/expectations");
        const results = await evaluateExpectations(request.shop, request.expectations);
        process.stdout.write(`${JSON.stringify({ results })}\n`);
    }
}

async function readStdin(): Promise<string> {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks).toString("utf8");
}
