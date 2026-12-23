import { test } from "@japa/runner";

import { smsProvider } from "#services/messaging/sms_registry";
import { notifyNewSignup, setOperatorNotifierFetch } from "#services/platform/operator_notifier";
import { OPS_SMS_PER_HOUR_DEFAULT } from "#start/limiter";

const SHOP = { tenantId: 7, slug: "bahar", name: "گل‌فروشی بهار", phone: "09121234567", mode: "review", ref: "menu" } as const;
const BALE = { token: "t0ken", chatId: "42", baseUrl: "https://bale.test" };

/** Records the texts the platform's SMS provider is asked to send. */
function recordTexts(cleanup: (fn: () => void) => void): string[] {
    const provider = smsProvider();
    const original = provider.sendText;
    const sent: string[] = [];
    provider.sendText = async (request) => {
        sent.push(request.to);
        return { messageId: "x", status: "sent" };
    };
    cleanup(() => {
        provider.sendText = original;
    });
    return sent;
}

test.group("Operator alerts", () => {
    test("a new shop is told on Bale with who, where from and that it waits", async ({ assert, cleanup }) => {
        const calls: Array<{ url: string; body: { chat_id: string; text: string } }> = [];
        cleanup(
            setOperatorNotifierFetch(async (url, init) => {
                calls.push({ url, body: JSON.parse(String(init.body)) });
                return new Response("{}");
            }),
        );
        await notifyNewSignup(SHOP, { bale: BALE, smsTo: null });
        assert.lengthOf(calls, 1);
        assert.equal(calls[0].url, "https://bale.test/bott0ken/sendMessage");
        assert.equal(calls[0].body.chat_id, "42");
        for (const part of ["گل‌فروشی بهار", "bahar", "09121234567", "در انتظار بررسی", "menu"]) {
            assert.include(calls[0].body.text, part);
        }
    });

    test("one channel failing neither throws nor stops the other", async ({ assert, cleanup }) => {
        cleanup(
            setOperatorNotifierFetch(async () => {
                throw new Error("bale is down");
            }),
        );
        const sent = recordTexts(cleanup);
        await notifyNewSignup(SHOP, { bale: BALE, smsTo: "09120000009" });
        assert.deepEqual(sent, ["09120000009"]);
    });

    test("texts stop at the hourly cap; Bale goes on", async ({ assert, cleanup }) => {
        let bale = 0;
        cleanup(
            setOperatorNotifierFetch(async () => {
                bale += 1;
                return new Response("{}");
            }),
        );
        const sent = recordTexts(cleanup);
        const total = OPS_SMS_PER_HOUR_DEFAULT + 3;
        for (let i = 0; i < total; i += 1) await notifyNewSignup(SHOP, { bale: BALE, smsTo: "09120000009" });
        assert.lengthOf(sent, OPS_SMS_PER_HOUR_DEFAULT);
        assert.equal(bale, total);
    });
});
