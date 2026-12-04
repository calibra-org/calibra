import ace from "@adonisjs/core/services/ace";
import mail from "@adonisjs/mail/services/main";
import { test } from "@japa/runner";

import MailTest from "#commands/mail_test";
import { NotificationMail } from "#mails/notification_mail";

/**
 * `mail:test` — the operator's end-to-end check of the api's mailer (`bootstrap.sh mail-test`
 * follows its Message-ID through the on-box MTA's log). It sends one message through the configured
 * mailer and prints `message_id=` for the scripts.
 */
async function run(args: string[]) {
    const command = await ace.create(MailTest, args);
    await command.exec();
    return command;
}

test.group("mail:test", (group) => {
    group.setup(() => {
        ace.ui.switchMode("raw");
        return () => ace.ui.switchMode("normal");
    });
    group.each.teardown(() => mail.restore());

    test("sends one message to the address through the mailer and prints its Message-ID", async ({ assert }) => {
        const { mails } = mail.fake();
        const command = await run(["--to=ops-check@example.com"]);
        command.assertSucceeded();

        mails.assertSentCount(1);
        const sent = mails.sent()[0] as NotificationMail;
        assert.equal(sent.to, "ops-check@example.com");
        assert.match(sent.subject, /^Raayti mail test /);
        const lines = command.ui.logger.getLogs().map((log) => log.message);
        assert.isTrue(lines.some((line) => /^message_id=\S+/.test(line)));
    });

    test("refuses something that is not an address and sends nothing", async () => {
        const { mails } = mail.fake();
        const command = await run(["--to=not-an-address"]);
        command.assertFailed();
        mails.assertNoneSent();
    });
});
