import app from "@adonisjs/core/services/app";
import logger from "@adonisjs/core/services/logger";

/**
 * API process in production only (`environment: ["web"]` in `adonisrc.ts`): after boot, puts the sample
 * photos of `docs/samples.md` into the media bucket unless they are there, so no new shop waits for an
 * upload. When the bucket is down it tries again, later each time, until they are in.
 */
const FIRST_TRY_MS = 3_000;
const RETRY_MS = 60_000;
const MAX_RETRY_MS = 15 * 60_000;

if (app.inProduction) {
    let timer: NodeJS.Timeout | undefined;
    const publish = async (retryMs: number) => {
        try {
            const started = Date.now();
            const { publishAllSamplePhotos } = await import("#services/samples/sample_media");
            await publishAllSamplePhotos();
            logger.info({ ms: Date.now() - started }, "sample photos are in the bucket");
        } catch (err) {
            logger.warn({ err, retry_ms: retryMs }, "sample photos could not be published, trying again later");
            schedule(retryMs, Math.min(retryMs * 2, MAX_RETRY_MS));
        }
    };
    const schedule = (delayMs: number, retryMs: number) => {
        if (app.isTerminating || app.isTerminated) return;
        timer = setTimeout(() => void publish(retryMs), delayMs);
        timer.unref();
    };
    app.ready(() => schedule(FIRST_TRY_MS, RETRY_MS));
    app.terminating(() => clearTimeout(timer));
}
