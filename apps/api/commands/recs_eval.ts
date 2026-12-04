import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/**
 * The offline evaluation harness (`docs/recommendations-reference.md`): train on one shop's data up to a
 * split date, test on the following days, and compare the strategies on three tasks. Read-only; runs
 * under the shop's RLS context on the `raayti_app` role. Reports aggregates only.
 *
 *   node ace recs:eval --tenant=electro                              # split 14 days ago, horizon 14 days
 *   node ace recs:eval --tenant=electro --split=2026-11-01 --horizon=7d
 *   node ace recs:eval --tenant=electro --strategy=hybrid_k20 --strategy=content --task=next_view
 *   node ace recs:eval --tenant=electro --json=/tmp/eval.json --md=/tmp/eval.md
 *   node ace recs:eval --tenant=electro --record-gates                # Phase 2 gate (W10 / W11) now
 *   node ace recs:eval --tenant=electro --open-gates=popular_in_categories,picked_for_you   # local QA only
 */
export default class RecsEval extends BaseCommand {
    static commandName = "recs:eval";
    static description = "Offline evaluation of the recommendation strategies on one shop (time split, HR/NDCG@10)";

    static options: CommandOptions = { startApp: true };

    @flags.string({ description: "The shop (slug or id).", required: true })
    declare tenant: string;

    @flags.string({ description: "Split date (ISO). Default: horizon days ago." })
    declare split?: string;

    @flags.string({ description: "Test horizon, e.g. 14d (default) or 7d.", default: "14d" })
    declare horizon: string;

    @flags.array({ description: "Strategies to compare (default: all)." })
    declare strategy?: string[];

    @flags.array({ description: "Tasks: next_view, hidden_basket, next_7_days (default: all)." })
    declare task?: string[];

    @flags.string({ description: "Write the JSON report to this path." })
    declare json?: string;

    @flags.string({ description: "Write the markdown report to this path (else it is printed)." })
    declare md?: string;

    @flags.boolean({ description: "Evaluate and store the Phase 2 gate (W10 / W11) for the shop, then exit." })
    declare recordGates?: boolean;

    @flags.string({
        description: "Open these Phase 2 gates by hand (comma list; empty closes both). Refused in production.",
    })
    declare openGates?: string;

    async run() {
        const { default: db } = await import("@adonisjs/lucid/services/db");
        const { writeFile } = await import("node:fs/promises");
        const { EVAL_STRATEGIES, EVAL_TASKS, evaluate, loadEvalData, reportMarkdown } = await import("#services/recs/eval");
        const { forEachTenant } = await import("#services/tenant_runner");

        const horizon = /^(\d{1,3})d$/.exec(this.horizon);
        if (!horizon || Number(horizon[1]) < 1) {
            this.logger.error(`--horizon must look like 14d (got "${this.horizon}").`);
            this.exitCode = 1;
            return;
        }
        const horizonDays = Number(horizon[1]);
        const split = this.split ? new Date(this.split) : new Date(Date.now() - horizonDays * 86_400_000);
        if (Number.isNaN(split.getTime())) {
            this.logger.error(`--split is not a date: "${this.split}".`);
            this.exitCode = 1;
            return;
        }
        const strategies = (this.strategy ?? []).filter((name) => name !== "");
        const unknownStrategy = strategies.find((name) => !(EVAL_STRATEGIES as readonly string[]).includes(name));
        const tasks = (this.task ?? []).filter((name) => name !== "");
        const unknownTask = tasks.find((name) => !(EVAL_TASKS as string[]).includes(name));
        if (unknownStrategy || unknownTask) {
            this.logger.error(
                unknownStrategy
                    ? `Unknown strategy "${unknownStrategy}". Known: ${EVAL_STRATEGIES.join(", ")}.`
                    : `Unknown task "${unknownTask}". Known: ${EVAL_TASKS.join(", ")}.`,
            );
            this.exitCode = 1;
            return;
        }

        const row = await db
            .connection("postgres_admin")
            .from("tenants")
            .where((q) => (/^\d+$/.test(this.tenant) ? q.where("id", Number(this.tenant)) : q.where("slug", this.tenant)))
            .first();
        if (!row) {
            this.logger.error(`No shop "${this.tenant}".`);
            this.exitCode = 1;
            return;
        }

        if (this.recordGates || this.openGates !== undefined) {
            const { evaluateShopGates, forceGates, PHASE2_WIDGETS } = await import("#services/recs/gates");
            const { default: app } = await import("@adonisjs/core/services/app");
            const open = (this.openGates ?? "")
                .split(",")
                .map((name) => name.trim())
                .filter((name) => name !== "");
            const unknownGate = open.find((name) => !(PHASE2_WIDGETS as readonly string[]).includes(name));
            if (this.openGates !== undefined && (app.inProduction || unknownGate)) {
                this.logger.error(
                    unknownGate
                        ? `Unknown gate "${unknownGate}". Known: ${PHASE2_WIDGETS.join(", ")}.`
                        : "--open-gates is for local QA; production gates come from the harness only.",
                );
                this.exitCode = 1;
                return;
            }
            let gates: unknown = null;
            await forEachTenant(async () => {
                gates =
                    this.openGates !== undefined
                        ? await forceGates(open as (typeof PHASE2_WIDGETS)[number][])
                        : await evaluateShopGates();
            }, Number(row.id));
            this.logger.log(JSON.stringify(gates, null, 2));
            return;
        }

        let markdown = "";
        let json = "";
        await forEachTenant(async () => {
            const data = await loadEvalData(split, horizonDays);
            const report = evaluate(data, {
                horizonDays,
                strategies: strategies.length > 0 ? (strategies as (typeof EVAL_STRATEGIES)[number][]) : undefined,
                tasks: tasks.length > 0 ? (tasks as typeof EVAL_TASKS) : undefined,
            });
            markdown = reportMarkdown(report, String(row.slug));
            json = `${JSON.stringify({ shop: row.slug, ...report }, null, 2)}\n`;
        }, Number(row.id));

        if (this.json) await writeFile(this.json, json);
        if (this.md) await writeFile(this.md, markdown);
        else this.logger.log(markdown);
        if (this.json || this.md)
            this.logger.success(`Report written${this.json ? ` to ${this.json}` : ""}${this.md ? ` and ${this.md}` : ""}.`);
    }
}
