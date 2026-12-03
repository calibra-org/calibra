import { defineConfig, drivers } from "@adonisjs/queue";

import env from "#start/env";

/**
 * Queue runs on the same Postgres each spin already provisions — no Redis dep, no extra
 * container. Migration `database/migrations/<ts>_create_queue_tables.ts` creates the underlying
 * tables on the very first migration:run.
 *
 * `QUEUE_DRIVER=sync` is the test default — jobs execute inline in the dispatching process,
 * making functional tests deterministic without spawning a worker. Dev + prod default to
 * `database`, which requires `node ace queue:work` to run alongside the API; the spin's start
 * script spawns one tracked worker per spin.
 *
 * Jobs land on three queues — `default` (control-plane schedules + `mail.sendLater`), `imports`,
 * `exports` — so every worker must run `node ace queue:work --queue=default,imports,exports,messages`. A
 * worker that omits `default` silently starves billing renew/dunning and queued mail. Every worker
 * also registers the cron schedules (`start/schedules.ts`); extra workers are safe because schedules
 * upsert by id and each due run is claimed with `FOR UPDATE SKIP LOCKED`.
 *
 * The recommendation jobs (`recs-dispatch`, the per-shop `RecsStatsJob`, `recs-prune`) ride a fourth
 * queue, `recs`, which only the `recs-worker` container consumes (`--queue=recs --concurrency=1`,
 * `deploy/compose.yaml`), so a long night never holds a slot of the main worker. A dev worker without
 * it simply leaves them queued; `node ace recs:run` runs them on demand.
 */
export default defineConfig({
    default: env.get("QUEUE_DRIVER"),
    adapters: {
        database: drivers.database({ connectionName: "postgres" }),
        sync: drivers.sync(),
    },
    /**
     * History retention. By default the queue deletes a job the moment it finishes, which leaves the
     * console's Infrastructure section blind: no failed-job list, no throughput. Completed rows are
     * kept for one hour (capped per queue) so "jobs done in the last hour" is a single indexed
     * count; failed rows for seven days so their error stays inspectable. Pruning runs on the
     * queue's own finalization path (`(queue, status, finished_at)` index), so this adds no job.
     */
    defaultJobOptions: {
        removeOnComplete: { age: "1h", count: 5000 },
        removeOnFail: { age: "7d", count: 1000 },
    },
    worker: {
        concurrency: 2,
        idleDelay: "2s",
        gracefulShutdown: true,
    },
    locations: ["./app/jobs/**/*.{ts,js}"],
});
