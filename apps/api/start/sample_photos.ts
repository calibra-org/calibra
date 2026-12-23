import app from "@adonisjs/core/services/app";
import logger from "@adonisjs/core/services/logger";

/**
 * API process in production only (`environment: ["web"]` in `adonisrc.ts`): after boot, puts the sample
 * photos of `docs/samples.md` into the media bucket unless they are there, so no new shop waits for an
 * upload. A failure is only logged: the first shop that needs them tries again.
 */
if (app.inProduction) {
    app.ready(() => {
        setTimeout(async () => {
            try {
                const started = Date.now();
                const { publishAllSamplePhotos } = await import("#services/samples/sample_media");
                await publishAllSamplePhotos();
                logger.info({ ms: Date.now() - started }, "sample photos are in the bucket");
            } catch (err) {
                logger.warn({ err }, "sample photos could not be published, the next new shop retries");
            }
        }, 3_000).unref();
    });
}
