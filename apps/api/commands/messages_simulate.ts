import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/**
 * Fire one message through the real messaging engine for a shop — same templates, toggles,
 * provider adapter, outbox row and delivery-report path as production — and print where to read
 * it: the dev SMS inbox (mock driver) and Mailpit. Sample params stand in for a real order.
 *
 *   node ace messages:simulate --tenant=aurora --type=order_shipped --to=09121234567
 *   node ace messages:simulate --tenant=aurora --type=order_placed --to=09121234567 --email=shopper@example.com --locale=en
 *
 * Under `QUEUE_DRIVER=database` the send happens on the worker; the command reports `queued`.
 */
export default class MessagesSimulate extends BaseCommand {
    static commandName = "messages:simulate";
    static description = "Send a sample notification (SMS/email) through the messaging engine and print the dev inbox URLs";

    static options: CommandOptions = {
        startApp: true,
    };

    @flags.string({ description: "Tenant slug or id", required: true })
    declare tenant: string;

    @flags.string({
        description:
            "Message type (otp, order_placed, order_paid, order_shipped, order_cancelled, order_refunded, password_reset, account_invite, owner_new_order)",
        required: true,
    })
    declare type: string;

    @flags.string({ description: "Recipient mobile (09…, +98…, Persian digits ok)" })
    declare to?: string;

    @flags.string({ description: "Recipient email" })
    declare email?: string;

    @flags.string({ description: "fa | en (defaults to the shop's primary locale)" })
    declare locale?: string;

    async run() {
        const { default: db } = await import("@adonisjs/lucid/services/db");
        const { isMessageType } = await import("#services/messaging/contracts");
        const { messagingService } = await import("#services/messaging/messaging_service");
        const { maskRecipient, normalizeIranianMobile } = await import("#services/messaging/phone");
        const { activeSmsDriver } = await import("#services/messaging/sms_registry");
        const { forEachTenant } = await import("#services/tenant_runner");
        const { default: env } = await import("#start/env");

        if (!isMessageType(this.type)) {
            this.logger.error(`Unknown --type "${this.type}"`);
            this.exitCode = 1;
            return;
        }
        if (!this.to && !this.email) {
            this.logger.error("Pass --to=<mobile> and/or --email=<address>");
            this.exitCode = 1;
            return;
        }

        const admin = db.connection("postgres_admin");
        const tenant = await admin
            .from("tenants")
            .where((q) => {
                q.where("slug", this.tenant);
                if (/^\d+$/.test(this.tenant)) q.orWhere("id", Number(this.tenant));
            })
            .select("id", "slug", "name")
            .first();
        if (!tenant) {
            this.logger.error(`Tenant "${this.tenant}" not found`);
            this.exitCode = 1;
            return;
        }

        const type = this.type;
        const stamp = Date.now();
        const sample: Record<string, string | number> = {
            order_number: 1042,
            total: "۱٬۲۵۰٬۰۰۰ تومان",
            amount: "۳۵۰٬۰۰۰ تومان",
            carrier: "پست پیشتاز",
            tracking_number: "IR1234567890",
            tracking_url: "https://tracking.post.ir/?id=IR1234567890",
            customer: this.email ?? "shopper@example.com",
            admin_url: "https://example.invalid/orders/1042",
            ttl_minutes: type === "account_invite" ? 10080 : type === "otp" ? 5 : 60,
        };
        const secret: Record<string, string> = {
            code: String(Math.floor(100000 + Math.random() * 900000)),
            url: `https://example.invalid/reset-password?token=simulated-${stamp}&invite=${type === "account_invite" ? 1 : 0}`,
        };

        /** The queue provider skips job discovery under `console`; sync dispatch needs the registry. */
        const queueManager = await this.app.container.make("queue.manager");
        await queueManager.loadJobs();

        const ids: number[] = [];
        await forEachTenant(async () => {
            const rows = await messagingService.enqueue({
                type,
                to: { phone: this.to ?? null, email: this.email ?? null, locale: this.locale ?? null },
                params: sample,
                secret,
                idempotencyKey: `simulate:${type}:${stamp}`,
            });
            ids.push(...rows.map((row) => Number(row.id)));
        }, Number(tenant.id));

        if (ids.length === 0) {
            this.logger.warning(
                "Nothing was queued — the type has no channel for the given contact, or the shop switched it off.",
            );
            return;
        }

        const rows = await admin.from("message_deliveries").whereIn("id", ids).orderBy("id");
        for (const row of rows) {
            const detail = row.error_code ? ` (${row.error_code}: ${row.error_message})` : "";
            this.logger.info(`#${row.id} ${row.channel} → ${maskRecipient(String(row.recipient))}: ${row.status}${detail}`);
        }

        const apiBase = (env.get("API_PUBLIC_URL") ?? `http://localhost:${env.get("PORT")}`).replace(/\/+$/, "");
        if (this.to) {
            const driver = activeSmsDriver();
            if (driver === "mock")
                this.logger.info(
                    `Dev SMS inbox: ${apiBase}/__mock/sms?phone=${encodeURIComponent(normalizeIranianMobile(this.to) ?? this.to)}`,
                );
            else this.logger.info(`SMS driver "${driver}" — check the provider panel for delivery.`);
        }
        if (this.email) this.logger.info(`Mailpit: ${env.get("MAILPIT_WEB_URL") ?? "(set MAILPIT_WEB_URL)"}`);
    }
}
