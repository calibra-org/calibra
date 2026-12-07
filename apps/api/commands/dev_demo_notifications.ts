import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/**
 * **LOCAL DEVELOPMENT ONLY** (and staging's Volta, through the same guard as every `dev:demo-*`).
 * Fill a demo shop's notification bell and notifications page from its own data: the latest orders,
 * products at or under their low-stock threshold, pending reviews and return requests, written the
 * way each production producer writes them. A shop that already has notifications is skipped unless
 * `--replace`.
 *
 *   node ace dev:demo-notifications --slug=electro
 *   node ace dev:demo-notifications --all --replace
 */
export default class DevDemoNotifications extends BaseCommand {
    static commandName = "dev:demo-notifications";
    static description = "LOCAL DEV ONLY — seed a demo shop's notifications from its own orders, stock, reviews and returns";

    static options: CommandOptions = { startApp: true };

    @flags.string({ description: "Shop slug." })
    declare slug?: string;

    @flags.boolean({ description: "Every shop.", default: false })
    declare all: boolean;

    @flags.boolean({ description: "Delete the shop's notifications first.", default: false })
    declare replace: boolean;

    @flags.number({ description: "Latest orders to notify about.", default: 30 })
    declare orders: number;

    async run() {
        const { default: app } = await import("@adonisjs/core/services/app");
        const guard = await import("#services/dev_demo_catalog/guard");
        try {
            guard.assertDemoCatalogAllowed(guard.demoGuardEnv(app.inProduction), DevDemoNotifications.commandName);
        } catch (error) {
            this.logger.error((error as Error).message);
            this.exitCode = 1;
            return;
        }
        if (!this.slug && !this.all) {
            this.logger.error("Pass --slug=<shop> or --all.");
            this.exitCode = 1;
            return;
        }
        const { default: db } = await import("@adonisjs/lucid/services/db");
        const query = db.connection("postgres_admin").from("tenants").whereNull("deleted_at").orderBy("id").select("id", "slug");
        if (this.slug) query.where("slug", this.slug);
        const tenants = (await query) as Array<{ id: number; slug: string }>;
        if (tenants.length === 0) {
            this.logger.error(`No shop "${this.slug}".`);
            this.exitCode = 1;
            return;
        }
        const { seedDemoNotifications } = await import("#services/dev_demo_shop/demo_notifications");
        for (const tenant of tenants) {
            const result = await seedDemoNotifications(Number(tenant.id), {
                replace: this.replace,
                orders: Math.max(0, this.orders),
            });
            if (result.skipped) this.logger.info(`[${tenant.slug}] skipped (${result.reason ?? "nothing to do"}).`);
            else this.logger.success(`[${tenant.slug}] ${result.created} notifications.`);
        }
    }
}
