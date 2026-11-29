/**
 * Ace command entry. Commands do not boot the application unless `options.startApp` is set on the
 * command class.
 */

import "reflect-metadata";
import { Ignitor, prettyPrintError } from "@adonisjs/core";

const APP_ROOT = new URL("../", import.meta.url);

const IMPORTER = (filePath: string) => {
    if (filePath.startsWith("./") || filePath.startsWith("../")) {
        return import(new URL(filePath, APP_ROOT).href);
    }
    return import(filePath);
};

new Ignitor(APP_ROOT, { importer: IMPORTER })
    .tap((app) => {
        app.booting(async () => {
            await import("#start/env");
        });
        app.listen("SIGTERM", () => app.terminate());
        app.listenIf(app.managedByPm2, "SIGINT", () => app.terminate());
    })
    .ace()
    /**
     * `slice`, not `splice`: preloads read `process.argv` to tell which command is running
     * (`start/schedules.ts` registers the cron schedules only under `queue:work`). Splicing
     * emptied it before the preloads ran, so no worker ever registered a schedule.
     */
    .handle(process.argv.slice(2))
    .catch((error) => {
        process.exitCode = 1;
        prettyPrintError(error);
    });
