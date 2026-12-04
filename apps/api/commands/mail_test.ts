import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

const ADDRESS = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

/** What `mail.send` resolves to with the SMTP transport (nodemailer's info under `original`). */
interface SentMail {
    messageId: string;
    original?: { response?: string };
}

/**
 * Sends one test email through the api's own mailer — the SMTP transport, TLS rules and sender
 * every notification uses (`config/mail.ts`) — and prints what the relay answered. In production the
 * relay is the on-box MTA: `bootstrap.sh mail-test --to <address>` runs this inside the api container,
 * then follows the message through the MTA's log by its Message-ID (RUNBOOK.md §Email).
 *
 *   node ace mail:test --to=ops@example.com
 *
 * Prints `key=value` lines for scripts: `message_id`, `smtp_response` and, when the relay names it,
 * `queue_id`. Exits 1 when the address is invalid or the relay refuses / cannot be reached. Sends
 * even with `MAIL_NOTIFICATIONS_ENABLED=false`: it is an explicit operator action.
 */
export default class MailTest extends BaseCommand {
    static commandName = "mail:test";
    static description = "Send one test email through the configured SMTP relay and print its answer";

    static options: CommandOptions = {
        startApp: true,
    };

    @flags.string({ description: "Recipient address", required: true })
    declare to: string;

    async run() {
        const { default: env } = await import("#start/env");
        const { default: mail } = await import("@adonisjs/mail/services/main");
        const { NotificationMail } = await import("#mails/notification_mail");

        const to = this.to.trim();
        if (!ADDRESS.test(to)) {
            this.logger.error(`"${to}" is not an email address`);
            this.exitCode = 1;
            return;
        }

        const relay = `${env.get("SMTP_HOST")}:${env.get("SMTP_PORT")}`;
        const sentAt = new Date().toISOString();
        const html = [
            "<p>This is a test message from the Raayti api (<code>node ace mail:test</code>).</p>",
            `<p>Sent ${sentAt} from ${env.get("MAIL_FROM_ADDRESS")} through ${relay}.</p>`,
            "<p>If it arrived in the inbox rather than spam, the sending domain's records are working.</p>",
        ].join("");

        try {
            /** `KnownMailers` is not augmented in this app, so `send` is typed `never`; type the SMTP answer here. */
            const response = (await mail.send(
                new NotificationMail(to, `Raayti mail test ${sentAt}`, html, { "X-Raayti-Mail-Test": sentAt }),
            )) as unknown as SentMail;
            const answer = response.original?.response ?? "";
            this.logger.success(`accepted by ${relay} for ${to}`);
            this.logger.log(`message_id=${response.messageId}`);
            this.logger.log(`smtp_response=${answer}`);
            const queueId = /queued as ([A-Za-z0-9]+)/.exec(answer)?.[1];
            if (queueId) this.logger.log(`queue_id=${queueId}`);
        } catch (error) {
            this.logger.error(`not sent through ${relay}: ${(error as Error)?.message ?? String(error)}`);
            this.exitCode = 1;
        }
    }
}
