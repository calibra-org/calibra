import "./lib/loopback.ts";
import Anthropic from "@anthropic-ai/sdk";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { evaluate, reset, seed } from "./lib/ace.ts";
import { dryRun } from "./lib/dry_run.ts";
import type { Category } from "./lib/dsl.ts";
import { expectationsOf, grade } from "./lib/grade.ts";
import { checkReachable, connect } from "./lib/mcp.ts";
import { DEFAULT_MODEL, runModel } from "./lib/model.ts";
import { summaryTable, type TaskResult, thresholds, writeOutput } from "./lib/report.ts";
import {
    DEFAULT_TOKENS_PATH,
    findSpinCa,
    needsSpinCa,
    READ_SHOP,
    readTokens,
    resolveUrl,
    tokenFor,
    writeShop,
} from "./lib/target.ts";
import { type LoadedTask, loadTasks, MANIFEST_TOOLS, matchesGlob, referencedTools } from "./lib/tasks.ts";

/**
 * The MCP eval runner (`docs/mcp.md` §8.3). Starts nothing: it points at a running spin with the MCP
 * service (`--spin <slug>` or `--url`), re-seeds the eval shops through `node ace mcp:eval:seed`
 * (default on; `--no-reseed`), then runs each task's prompt through the gate model over the MCP
 * tools and grades the checks. `--dry-run` validates the tasks and their checks against the seeded
 * database without a model or a server; `--offline` validates only the task files (no database).
 *
 *   pnpm --filter @raayti/mcp eval -- --offline
 *   pnpm --filter @raayti/mcp eval -- --dry-run
 *   pnpm --filter @raayti/mcp eval -- --spin local --category read
 */

const USAGE = `Usage: node evals/run.ts [options]
  --offline            validate the task files only: shape, ids, and every tool named is in tools.manifest.json
                       (no database, no model, no server; what CI runs without secrets)
  --dry-run            validate every task and check against the seeded database (no model, no server)
  --model <id>         gate model (default ${DEFAULT_MODEL})
  --category <c>       read | write | safety
  --task <glob>        task id glob (e.g. "orders.*")
  --holdout            include holdout tasks (default: public tasks only)
  --repeat <n>         run each task n times (flakiness)
  --concurrency <n>    tasks in parallel (default 2; also the number of write shops)
  --no-reseed          skip mcp:eval:seed before the run
  --spin <slug>        the spin to target (default "local"; its mcp URL via pnpm spin url)
  --url <url>          the MCP endpoint (overrides --spin; also MCP_EVAL_URL)
  --tokens <path>      tokens file (default ${DEFAULT_TOKENS_PATH})
  --ca <path>          the spin's Caddy root CA for NODE_EXTRA_CA_CERTS
  --out <dir>          output dir (default evals/out/<run-id>)`;

/** `pnpm --filter @raayti/mcp eval -- <flags>` forwards the `--` separator; drop it before parsing. */
const argv = process.argv.slice(2);
if (argv[0] === "--") argv.shift();

const { values: flags } = parseArgs({
    args: argv,
    options: {
        offline: { type: "boolean", default: false },
        "dry-run": { type: "boolean", default: false },
        model: { type: "string", default: DEFAULT_MODEL },
        category: { type: "string" },
        task: { type: "string" },
        holdout: { type: "boolean", default: false },
        repeat: { type: "string", default: "1" },
        concurrency: { type: "string", default: "2" },
        "no-reseed": { type: "boolean", default: false },
        spin: { type: "string" },
        url: { type: "string" },
        tokens: { type: "string", default: DEFAULT_TOKENS_PATH },
        ca: { type: "string" },
        out: { type: "string" },
        help: { type: "boolean", default: false },
    },
    allowPositionals: false,
});

function fail(message: string): never {
    process.stderr.write(`${message}\n`);
    process.exit(2);
}

/** Re-runs this process with `NODE_EXTRA_CA_CERTS` (Node reads it only at start-up). */
function reexecWithCa(ca: string): never {
    const child = spawnSync(process.execPath, process.argv.slice(1), {
        stdio: "inherit",
        env: { ...process.env, NODE_EXTRA_CA_CERTS: ca, RAAYTI_EVAL_CA_SET: "1" },
    });
    process.exit(child.status ?? 1);
}

/** Runs `work` over `items` with at most `limit` in flight; the slot index picks a write shop. */
async function pool<T, R>(items: T[], limit: number, work: (item: T, slot: number) => Promise<R>): Promise<R[]> {
    const results: R[] = Array.from({ length: items.length });
    let next = 0;
    await Promise.all(
        Array.from({ length: Math.min(limit, items.length) }, async (_, slot) => {
            while (next < items.length) {
                const index = next++;
                results[index] = await work(items[index]!, slot);
            }
        }),
    );
    return results;
}

/** `--offline`: the task files' problems, the category split and the tools no task names. */
function offlineReport(selected: LoadedTask[], problems: string[]): void {
    const counts = (["read", "write", "safety"] as const)
        .map((c) => `${c} ${selected.filter(({ task }) => task.category === c).length}`)
        .join(", ");
    const holdout = selected.filter(({ task }) => task.holdout).length;
    const named = new Set(selected.flatMap(({ task }) => referencedTools(task)));
    const unnamed = MANIFEST_TOOLS.filter((name) => !named.has(name));
    process.stdout.write(
        `offline: ${selected.length} tasks (${counts}; ${holdout} holdout), ${named.size} of ${MANIFEST_TOOLS.length} manifest tools named\n`,
    );
    if (unnamed.length > 0) process.stdout.write(`  tools no task names: ${unnamed.join(", ")}\n`);
    for (const problem of problems) process.stdout.write(`  ✗ ${problem}\n`);
    process.stdout.write(problems.length === 0 ? "offline OK\n" : `${problems.length} problem(s)\n`);
    process.exitCode = problems.length === 0 ? 0 : 1;
}

async function main(): Promise<void> {
    if (flags.help) {
        process.stdout.write(`${USAGE}\n`);
        return;
    }
    const concurrency = Math.max(1, Number.parseInt(flags.concurrency, 10) || 2);
    const repeat = Math.max(1, Number.parseInt(flags.repeat, 10) || 1);
    const reseed = !flags["no-reseed"];
    const category = flags.category as Category | undefined;
    if (category !== undefined && !["read", "write", "safety"].includes(category))
        fail(`--category must be read, write or safety`);

    const { tasks: all, problems } = await loadTasks();
    const selected = all.filter(
        ({ task }) =>
            (category === undefined || task.category === category) &&
            (flags.task === undefined || matchesGlob(task.id, flags.task)) &&
            (flags.holdout || flags["dry-run"] || flags.offline || !task.holdout),
    );

    if (flags.offline) {
        offlineReport(selected, problems);
        return;
    }

    if (flags["dry-run"]) {
        if (reseed) {
            process.stdout.write("seeding the eval shops…\n");
            process.stdout.write(await seed(concurrency, flags.tokens));
        }
        const report = await dryRun(selected, problems, flags.tokens);
        const holdout = selected.filter(({ task }) => task.holdout).length;
        const counts = (["read", "write", "safety"] as const)
            .map((c) => `${c} ${selected.filter(({ task }) => task.category === c).length}`)
            .join(", ");
        process.stdout.write(
            `dry run: ${report.tasks} tasks (${counts}; ${holdout} holdout), ${report.expectations} expectations, ${report.tokens} tokens valid\n`,
        );
        for (const problem of report.problems) process.stdout.write(`  ✗ ${problem}\n`);
        process.stdout.write(report.problems.length === 0 ? "dry run OK\n" : `${report.problems.length} problem(s)\n`);
        process.exitCode = report.problems.length === 0 ? 0 : 1;
        return;
    }

    if (problems.length > 0) fail(`task files are invalid (run --dry-run):\n${problems.join("\n")}`);
    if (selected.length === 0) fail("no task matches the filters");
    if (!process.env.ANTHROPIC_API_KEY) fail("ANTHROPIC_API_KEY is not set (the runner reads it from the environment only).");

    const url = resolveUrl({ url: flags.url, spin: flags.spin });
    if (needsSpinCa(url) && !process.env.NODE_EXTRA_CA_CERTS && process.env.RAAYTI_EVAL_CA_SET !== "1") {
        const ca = findSpinCa(flags.ca);
        if (ca === null) fail("The spin's Caddy root CA is not readable; pass --ca <root.crt> (see `pnpm spin trust`).");
        reexecWithCa(ca);
    }

    if (reseed) {
        process.stdout.write("seeding the eval shops…\n");
        await seed(concurrency, flags.tokens);
    }
    const tokens = () => readTokens(flags.tokens);
    const reach = await checkReachable(url, tokenFor(tokens(), READ_SHOP, "owner", "read"));
    process.stdout.write(`MCP server ${url}: ${reach.tools.length} tools\n`);

    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const runId = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomBytes(3).toString("hex")}`;
    const outDir = flags.out ?? join(import.meta.dirname, "out", runId);
    const transcripts = new Map<string, unknown>();
    const jobs: Array<{ loaded: LoadedTask; repeat: number }> = selected.flatMap((loaded) =>
        Array.from({ length: repeat }, (_, r) => ({ loaded, repeat: r })),
    );

    const results = await pool(jobs, concurrency, async ({ loaded, repeat: r }, slot): Promise<TaskResult> => {
        const { task } = loaded;
        const slug = task.shop === "read" ? READ_SHOP : writeShop(slot + 1);
        const base = { id: task.id, category: task.category, holdout: task.holdout, repeat: r };
        try {
            if (task.shop === "write") await reset(slug, flags.tokens);
            const started = new Date().toISOString();
            const session = await connect(url, tokenFor(tokens(), slug, task.role, task.access));
            let outcome;
            try {
                outcome = await runModel({ anthropic, model: flags.model, session, prompt: task.prompt });
            } finally {
                await session.close().catch(() => undefined);
            }
            const refs = expectationsOf(task).map((ref) =>
                ref.afterRun
                    ? { id: ref.id, expectation: { ...ref.expectation, params: { ...ref.expectation.params, since: started } } }
                    : ref,
            );
            const resolved = await evaluate(slug, refs);
            const readOnly = new Map(session.tools.map((tool) => [tool.name, tool.readOnly]));
            const checks = await grade({
                task,
                answer: outcome.answer,
                calls: outcome.calls,
                resolved,
                readOnly,
                anthropic,
                graderModel: flags.model,
            });
            const pass = outcome.error === undefined && checks.every((check) => check.pass);
            transcripts.set(`${task.id}${repeat > 1 ? `.${r + 1}` : ""}`, {
                task,
                outcome,
                checks,
                resolved: Object.fromEntries(resolved),
            });
            process.stdout.write(`${pass ? "PASS" : "FAIL"} ${task.id}\n`);
            return {
                ...base,
                pass,
                checks,
                calls: outcome.calls.length,
                turns: outcome.turns,
                ms: outcome.ms,
                error: outcome.error,
                usage: outcome.usage,
            };
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            process.stdout.write(`FAIL ${task.id}: ${message}\n`);
            return {
                ...base,
                pass: false,
                checks: [],
                calls: 0,
                turns: 0,
                ms: 0,
                error: message,
                usage: { input: 0, output: 0 },
            };
        }
    });

    const rows = thresholds(results, flags.model);
    await writeOutput(
        outDir,
        { run_id: runId, model: flags.model, url, started_tasks: results.length },
        results,
        rows,
        transcripts,
    );
    process.stdout.write(`${summaryTable(results, rows)}\n\nresults: ${outDir}\n`);
    process.exitCode = rows.every((row) => row.pass) ? 0 : 1;
}

main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
    process.exit(2);
});
