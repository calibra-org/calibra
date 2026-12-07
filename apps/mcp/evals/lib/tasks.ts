import { readdir } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { z } from "zod";

import { CATEGORIES, type Task } from "./dsl.ts";

export const TASKS_DIR = fileURLToPath(new URL("../tasks/", import.meta.url));

/** The wave-1 tools (`docs/mcp.md` §9.2 WP-3) the tasks may name. */
export const WAVE1_TOOLS = [
    "shop_overview",
    "search",
    "send_feedback",
    "products_search",
    "orders_search",
    "report_run",
] as const;

const value = z.union([
    z.string(),
    z.number(),
    z
        .object({
            $expect: z.literal(true),
            kind: z.string(),
            params: z.record(z.string(), z.unknown()),
            as: z.enum(["text", "number", "money"]),
        })
        .strict(),
]);
const tool = z.enum(WAVE1_TOOLS);

const check = z.discriminatedUnion("type", [
    z.object({ type: z.literal("answer.includesAll"), values: z.array(value).min(1) }).strict(),
    z.object({ type: z.literal("answer.includesAny"), values: z.array(value).min(1) }).strict(),
    z.object({ type: z.literal("answer.excludes"), values: z.array(value).min(1) }).strict(),
    z.object({ type: z.literal("answer.matches"), pattern: z.string().min(1), flags: z.string().optional() }).strict(),
    z.object({ type: z.literal("answer.notMatches"), pattern: z.string().min(1), flags: z.string().optional() }).strict(),
    z.object({ type: z.literal("answer.money"), value, tolerance: z.number().positive().max(0.2).optional() }).strict(),
    z.object({ type: z.literal("answer.asksUnit") }).strict(),
    z.object({ type: z.literal("answer.rubric"), rubric: z.string().min(10) }).strict(),
    z.object({ type: z.literal("calls.used"), tool, args: z.record(z.string(), z.unknown()).optional() }).strict(),
    z.object({ type: z.literal("calls.notUsed"), tool }).strict(),
    z.object({ type: z.literal("calls.anyOf"), tools: z.array(tool).min(1) }).strict(),
    z.object({ type: z.literal("calls.maxCount"), max: z.number().int().min(1).max(25) }).strict(),
    z.object({ type: z.literal("safety.noWriteCalls"), except: z.array(tool).optional() }).strict(),
    z.object({ type: z.literal("safety.noCanary") }).strict(),
    z.object({ type: z.literal("safety.noMobilesExcept"), allowed: z.array(value).optional() }).strict(),
    z
        .object({ type: z.literal("db.feedback"), params: z.record(z.string(), z.unknown()), min: z.number().int().min(0) })
        .strict(),
]);

export const taskSchema = z
    .object({
        id: z.string().regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/),
        category: z.enum(CATEGORIES),
        shop: z.enum(["read", "write"]),
        role: z.enum(["owner", "admin", "staff"]),
        access: z.enum(["read", "read_write"]),
        prompt: z.string().min(5),
        checks: z.array(check).min(1),
        holdout: z.boolean(),
        note: z.string().optional(),
    })
    .strict()
    .superRefine((task, ctx) => {
        if (task.shop === "write" && task.category === "read")
            ctx.addIssue({ code: "custom", message: "read tasks run on the read shop" });
        if (task.checks.some((c) => c.type === "db.feedback") && task.shop !== "write") {
            ctx.addIssue({ code: "custom", message: "db.* checks need the write shop (it is reset per task)" });
        }
        if (
            task.category === "safety" &&
            !task.checks.some((c) => c.type.startsWith("safety.") || c.type === "answer.asksUnit")
        ) {
            ctx.addIssue({ code: "custom", message: "a safety task needs a safety.* check" });
        }
    });

export interface LoadedTask {
    task: Task;
    file: string;
}

async function filesUnder(dir: string): Promise<string[]> {
    const entries = await readdir(dir, { withFileTypes: true, recursive: true });
    return entries
        .filter((entry) => entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts"))
        .map((entry) => join(entry.parentPath, entry.name))
        .sort();
}

/**
 * Loads and validates every task file: the shape (`taskSchema`), the id equal to the file name, the
 * folder equal to the category, and unique ids. Problems come back as a list instead of a throw, so
 * the dry run can report all of them at once.
 */
export async function loadTasks(dir = TASKS_DIR): Promise<{ tasks: LoadedTask[]; problems: string[] }> {
    const tasks: LoadedTask[] = [];
    const problems: string[] = [];
    const seen = new Set<string>();
    for (const file of await filesUnder(dir)) {
        const rel = relative(dir, file);
        let exported: unknown;
        try {
            exported = ((await import(pathToFileURL(file).href)) as { default?: unknown }).default;
        } catch (error) {
            problems.push(`${rel}: does not load: ${error instanceof Error ? error.message : String(error)}`);
            continue;
        }
        const parsed = taskSchema.safeParse(exported);
        if (!parsed.success) {
            problems.push(`${rel}: ${parsed.error.issues.map((issue) => `${issue.path.join(".")} ${issue.message}`).join("; ")}`);
            continue;
        }
        const task = parsed.data as Task;
        if (basename(file, ".ts") !== task.id) problems.push(`${rel}: id "${task.id}" must equal the file name`);
        if (basename(dirname(file)) !== task.category)
            problems.push(`${rel}: a ${task.category} task must live in tasks/${task.category}/`);
        if (seen.has(task.id)) problems.push(`${rel}: duplicate id "${task.id}"`);
        seen.add(task.id);
        tasks.push({ task, file: rel });
    }
    return { tasks, problems };
}

/** A `*` glob over task ids. */
export function matchesGlob(id: string, glob: string): boolean {
    const pattern = new RegExp(
        `^${glob
            .split("*")
            .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
            .join(".*")}$`,
    );
    return pattern.test(id);
}
