import { BaseMail } from "@adonisjs/mail";

/**
 * Carrier for every messaging-engine email. The engine renders subject + HTML from the template
 * catalog (`#services/messaging/templates`) on the shared RTL/LTR layout, so this class only
 * addresses and wraps the already-rendered message.
 */
export class NotificationMail extends BaseMail {
    constructor(
        readonly to: string,
        readonly subject: string,
        readonly html: string,
        private readonly headers: Record<string, string> = {},
    ) {
        super();
    }

    prepare() {
        this.message.to(this.to).subject(this.subject).html(this.html);
        for (const [key, value] of Object.entries(this.headers)) {
            this.message.header(key, value);
        }
    }
}
