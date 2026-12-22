import app from "@adonisjs/core/services/app";
import logger from "@adonisjs/core/services/logger";

import env from "#start/env";

/**
 * API-process only (`environment: ["web"]` in `adonisrc.ts`): prints a tiny page every two minutes
 * while nobody else prints, and once after boot, so a person's first PDF never waits for a Chromium
 * the host has swapped out (`docs/invoices.md` §8.6). Off without `GOTENBERG_URL`; never under tests.
 */
const INTERVAL_MS = 2 * 60_000;

if (!app.inTest && env.get("GOTENBERG_URL")) {
    const warm = async () => {
        try {
            const { warmPdfRenderer } = await import("#services/pdf/renderer");
            await warmPdfRenderer(INTERVAL_MS / 2);
        } catch (err) {
            logger.warn({ err }, "pdf-warm: failed, retrying next time");
        }
    };
    const timer = setInterval(() => void warm(), INTERVAL_MS);
    timer.unref();
    app.ready(() => {
        setTimeout(() => void warm(), 5_000).unref();
    });
    app.terminating(() => clearInterval(timer));
}
