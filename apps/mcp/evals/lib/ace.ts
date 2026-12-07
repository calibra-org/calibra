import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import type { Expectation } from "./dsl.ts";

/**
 * The runner's bridge to the API's eval commands (`mcp:eval:seed`, `mcp:eval:reset`,
 * `mcp:eval:expect`). apps/mcp holds no database client, so every database read goes through
 * `node ace` in apps/api, which picks its connection from that app's env (the spin's `.env`, or the
 * `DB_*` / `REDIS_*` variables of the runner's own environment, which win).
 */

export const API_DIR = fileURLToPath(new URL("../../../api/", import.meta.url));

interface AceResult {
    code: number;
    stdout: string;
    stderr: string;
}

/** Runs `node ace <args>` in apps/api; `input` goes to stdin. */
export function ace(args: string[], input?: string, timeoutMs = 600_000): Promise<AceResult> {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, ["ace", ...args], {
            cwd: API_DIR,
            env: { ...process.env, MCP_EVAL_ENABLED: process.env.MCP_EVAL_ENABLED ?? "true" },
            stdio: ["pipe", "pipe", "pipe"],
        });
        let stdout = "";
        let stderr = "";
        const timer = setTimeout(() => child.kill("SIGTERM"), timeoutMs);
        child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString("utf8")));
        child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString("utf8")));
        child.on("error", reject);
        child.on("close", (code) => {
            clearTimeout(timer);
            resolve({ code: code ?? 1, stdout, stderr });
        });
        child.stdin.end(input ?? "");
    });
}

/** The last stdout line that parses as JSON with a `results` array. */
function resultsLine(stdout: string): Array<{ id: string; ok: boolean; value?: unknown; error?: string }> {
    const lines = stdout.split("\n").filter((line) => line.startsWith('{"results"'));
    const last = lines.at(-1);
    if (!last) throw new Error("mcp:eval:expect printed no results");
    return (JSON.parse(last) as { results: Array<{ id: string; ok: boolean; value?: unknown; error?: string }> }).results;
}

/** Evaluates expectations against an eval shop; each comes back as `{ ok, value }` or `{ ok: false, error }`. */
export async function evaluate(
    shop: string,
    expectations: Array<{ id: string; expectation: Expectation }>,
): Promise<Map<string, { ok: boolean; value?: unknown; error?: string }>> {
    if (expectations.length === 0) return new Map();
    const request = {
        shop,
        expectations: expectations.map(({ id, expectation }) => ({ id, kind: expectation.kind, params: expectation.params })),
    };
    const result = await ace(["mcp:eval:expect"], JSON.stringify(request), 180_000);
    if (result.code !== 0) throw new Error(`mcp:eval:expect failed (${result.code}): ${tail(result.stderr || result.stdout)}`);
    return new Map(resultsLine(result.stdout).map((entry) => [entry.id, entry]));
}

/** Builds the eval shops (`mcp:eval:seed`). */
export async function seed(writeShops: number, tokensPath: string): Promise<string> {
    const result = await ace(["mcp:eval:seed", `--write-shops=${writeShops}`, `--tokens-out=${tokensPath}`]);
    if (result.code !== 0) throw new Error(`mcp:eval:seed failed (${result.code}): ${tail(result.stderr || result.stdout)}`);
    return result.stdout;
}

/** Rebuilds one eval shop (`mcp:eval:reset`). */
export async function reset(slug: string, tokensPath: string): Promise<void> {
    const result = await ace(["mcp:eval:reset", `--slug=${slug}`, `--tokens-out=${tokensPath}`]);
    if (result.code !== 0)
        throw new Error(`mcp:eval:reset ${slug} failed (${result.code}): ${tail(result.stderr || result.stdout)}`);
}

/** The end of a command's output, without ANSI colours, for an error message. */
function tail(text: string): string {
    return (
        text
            // oxlint-disable-next-line no-control-regex -- strips ANSI colour codes from ace output
            .replace(/\u001b\[[0-9;]*m/g, "")
            .trim()
            .split("\n")
            .slice(-12)
            .join("\n")
    );
}
