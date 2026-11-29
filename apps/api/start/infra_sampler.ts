import app from "@adonisjs/core/services/app";
import logger from "@adonisjs/core/services/logger";

import env from "#start/env";

/**
 * API-process only (`environment: ["web"]` in `adonisrc.ts`): run the Infrastructure sampler every
 * 60s (`#services/infrastructure/sampler`). Every replica arms the timer; the advisory lock + the
 * "tick in the last 50s" check inside `runSamplerTick` make exactly one of them write per minute.
 * It lives in the api (not the worker) because the request-rate / p95 window it persists is
 * in-process api state. Disabled with `INFRA_SAMPLER=false`; never runs under tests — specs call
 * `runSamplerTick()` directly.
 */
const TICK_MS = 60_000;

if (!app.inTest && env.get("INFRA_SAMPLER") !== false) {
    let running = false;
    const tick = async () => {
        if (running) return;
        running = true;
        try {
            const { runSamplerTick } = await import("#services/infrastructure/sampler");
            const result = await runSamplerTick();
            if (result.sampled) logger.debug({ rows: result.rows, ms: Math.round(result.ms) }, "infra-sampler: tick");
        } catch (err) {
            logger.warn({ err }, "infra-sampler: tick failed, retrying next minute");
        } finally {
            running = false;
        }
    };
    const timer = setInterval(() => void tick(), TICK_MS);
    timer.unref();
    app.ready(() => {
        setTimeout(() => void tick(), 5_000).unref();
    });
    app.terminating(() => clearInterval(timer));
}
