import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/**
 * **LOCAL DEVELOPMENT ONLY** (same guard as every `dev:demo-*`). Fills Raayti Support for the demo
 * shops aurora / mehr / kasra: a dozen tickets in every status and priority with replies, internal
 * notes, an image attachment, a breached SLA, solved tickets with CSAT, an active incident, two
 * feature requests, and a second console operator `support@raayti.dev` / `Passw0rd1!` with a stock
 * headshot (downloaded into the demo cache, never committed; see `operator_photo.ts`). Idempotent:
 * existing rows are kept unless `--replace`, which rewrites the seeded tickets.
 *
 *   node ace dev:demo-support
 *   node ace dev:demo-support --replace
 *   node ace dev:demo-support --slug=electro   # Volta's own long, formatted tickets (also staging's volta step)
 */
export default class DevDemoSupport extends BaseCommand {
    static commandName = "dev:demo-support";
    static description =
        "LOCAL DEV ONLY — seed Raayti Support demo tickets, an incident and feature requests for aurora, mehr and kasra";

    static options: CommandOptions = { startApp: true };

    @flags.boolean({ description: "Delete the seeded tickets first and write them again.", default: false })
    declare replace: boolean;

    @flags.string({ description: "Seed only this shop's own ticket set (electro = Volta)." })
    declare slug?: string;

    async run() {
        const { default: app } = await import("@adonisjs/core/services/app");
        const guard = await import("#services/dev_demo_catalog/guard");
        try {
            guard.assertDemoCatalogAllowed(guard.demoGuardEnv(app.inProduction), DevDemoSupport.commandName);
        } catch (error) {
            this.logger.error((error as Error).message);
            this.exitCode = 1;
            return;
        }
        const { seedDemoSupport } = await import("#services/dev_demo_shop/demo_support");
        try {
            const result = await seedDemoSupport({
                replace: this.replace,
                slug: this.slug,
                staging: guard.isStagingDemoOptIn(guard.demoGuardEnv(app.inProduction)),
                log: (message) => this.logger.warning(message),
            });
            this.logger.info(
                `operator ${result.operator} (photo ${result.operatorPhoto}); incident ${result.incident ? `#${result.incident}` : "skipped"}; features ${result.features.join(", ")}`,
            );
            for (const slug of Object.keys(result.created)) {
                this.logger.success(`[${slug}] ${result.created[slug]} tickets created, ${result.skipped[slug]} kept.`);
            }
            this.logger.info(`${result.attachments} attachment(s) stored.`);
        } catch (error) {
            this.logger.error((error as Error).message);
            this.exitCode = 1;
        }
    }
}
