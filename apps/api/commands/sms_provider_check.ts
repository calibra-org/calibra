import { args, BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/**
 * Opt-in LIVE check of a real SMS gateway — never run by CI or the test suite. Refuses unless
 * `SMS_LIVE_CHECK=true`, because it makes real HTTP calls with real credentials.
 *
 *   SMS_LIVE_CHECK=true node ace sms:provider-check smsir --api-key=<sandbox key>
 *   SMS_LIVE_CHECK=true node ace sms:provider-check smsir --api-key=<sandbox key> --to=0912… --template=123456
 *   SMS_LIVE_CHECK=true node ace sms:provider-check kavenegar --api-key=… --to=0912… --from=2000…
 *
 * Steps: credit/balance (proves the key), then — only with `--to` — one template send (`--template`)
 * or one free-text send. None of the three gateways has a sandbox reachable without an account:
 * SMS.ir's "Sandbox" API key type (panel → Developers → API keys; sends nothing, charges nothing,
 * verify template `123456` with `#CODE#`) is the closest, Kavenegar has an account-level debug
 * mode, Ghasedak has none. Without `--api-key` the platform `SMS_API_KEY` is used.
 */
export default class SmsProviderCheck extends BaseCommand {
    static commandName = "sms:provider-check";
    static description = "LIVE check of an SMS gateway (credit + optional test send). Requires SMS_LIVE_CHECK=true";

    static options: CommandOptions = {
        startApp: true,
    };

    @args.string({ description: "Driver: kavenegar | smsir | ghasedak" })
    declare driver: string;

    @flags.string({ description: "API key (defaults to SMS_API_KEY)" })
    declare apiKey?: string;

    @flags.string({ description: "Recipient mobile for a test send (omit for a credit-only check)" })
    declare to?: string;

    @flags.string({ description: "Sender line for a free-text send" })
    declare from?: string;

    @flags.string({ description: "Template (Kavenegar name / SMS.ir id[:NAMES] / Ghasedak name) — sends code 12345" })
    declare template?: string;

    async run() {
        const { default: env } = await import("#start/env");
        const { SmsProviderError } = await import("#services/messaging/contracts");
        const { normalizeIranianMobile } = await import("#services/messaging/phone");
        const { createSmsProvider, isShopSmsDriver } = await import("#services/messaging/sms_registry");

        if (env.get("SMS_LIVE_CHECK") !== true) {
            this.logger.error("Refusing to call a real gateway: set SMS_LIVE_CHECK=true to opt in.");
            this.exitCode = 1;
            return;
        }
        if (!isShopSmsDriver(this.driver)) {
            this.logger.error(`Unknown driver "${this.driver}" (kavenegar | smsir | ghasedak)`);
            this.exitCode = 1;
            return;
        }
        const apiKey = this.apiKey ?? env.get("SMS_API_KEY") ?? "";
        if (!apiKey) {
            this.logger.error("Pass --api-key or set SMS_API_KEY");
            this.exitCode = 1;
            return;
        }
        const provider = createSmsProvider(this.driver, false, { apiKey });

        const describe = (error: unknown) =>
            error instanceof SmsProviderError
                ? `${error.kind} (${error.providerStatus ?? "-"}): ${error.message}`
                : String(error);

        try {
            const credit = await provider.getCredit?.();
            this.logger.success(credit ? `credit: ${credit.amount} ${credit.unit}` : "credit: not supported");
        } catch (error) {
            this.logger.error(`credit check failed — ${describe(error)}`);
            this.exitCode = 1;
            return;
        }

        if (!this.to) return;
        const to = normalizeIranianMobile(this.to);
        if (!to) {
            this.logger.error(`--to is not an Iranian mobile: ${this.to}`);
            this.exitCode = 1;
            return;
        }
        try {
            const result =
                this.template && provider.sendTemplate
                    ? await provider.sendTemplate({ to, template: this.template, tokens: ["12345"] })
                    : await provider.sendText({
                          to,
                          from: this.from ?? env.get("SMS_FROM") ?? null,
                          text: "Calibra provider check",
                      });
            this.logger.success(`sent: id=${result.messageId} status=${result.status} provider=${result.providerStatus ?? "-"}`);
            if (provider.getStatus) {
                const status = await provider.getStatus(result.messageId);
                this.logger.info(`status poll: ${status.status} (${status.providerStatus ?? "-"})`);
            }
        } catch (error) {
            this.logger.error(`send failed — ${describe(error)}`);
            this.exitCode = 1;
        }
    }
}
