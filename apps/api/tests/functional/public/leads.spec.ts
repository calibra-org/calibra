import { test } from "@japa/runner";

import { smsProvider } from "#services/messaging/sms_registry";
import { LEAD_DROP_NOTES } from "#services/platform/lead_service";
import { LEAD_AUTOREPLY_TEXT, notifyNewLead, setOperatorNotifierFetch } from "#services/platform/operator_notifier";
import { LEAD_SMS_PER_HOUR_DEFAULT } from "#start/limiter";
import { admin } from "#tests/helpers/platform";

/**
 * `POST /api/v1/leads`: raayti.com's "leave your number" form. Tenant-less, upserts one row per
 * normalised Iranian mobile, keeps bot drops as recoverable spam rows behind a silent 200, stores only
 * HMACs of the client IP / UA, and is limited per IP (429) and per phone (200 receipt, no write). Also
 * covers the operator notifier being best-effort and its global SMS cap.
 */
const ENDPOINT = "/api/v1/leads";

async function leadRows() {
    return admin().from("platform_leads").orderBy("id", "asc");
}

test.group("Public leads", (group) => {
    group.each.setup(async () => {
        await admin().from("platform_leads").delete();
    });

    test("a valid submit creates one lead and answers the masked number", async ({ client, assert }) => {
        const res = await client
            .post(ENDPOINT)
            .header("User-Agent", "lead-spec/1.0")
            .json({ phone: "09121234567", shop_name: "  دانه و دم  ", ref: "hero" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.deepEqual(res.body().data, { received: true, phone_masked: "0912****567" });

        const rows = await leadRows();
        assert.lengthOf(rows, 1);
        assert.equal(rows[0].phone, "09121234567");
        assert.equal(rows[0].shop_name, "دانه و دم");
        assert.equal(rows[0].source_ref, "hero");
        assert.equal(rows[0].status, "new");
        assert.equal(rows[0].submit_count, 1);
    });

    test("needs no tenant: an unknown X-Raayti-Tenant does not matter", async ({ client }) => {
        const res = await client.post(ENDPOINT).header("X-Raayti-Tenant", "no-such-shop").json({ phone: "09121234567" });
        res.assertStatus(200);
    });

    test("Persian digits, spaces and +98 all land on the same normalised lead", async ({ client, assert }) => {
        for (const phone of ["۰۹۱۲۱۲۳۴۵۶۷", "0912 123 4567", "+989121234567"]) {
            const res = await client.post(ENDPOINT).json({ phone, shop_name: phone === "+989121234567" ? "Daneh" : null });
            res.assertStatus(200);
            assert.equal(res.body().data.phone_masked, "0912****567");
        }
        const rows = await leadRows();
        assert.lengthOf(rows, 1);
        assert.equal(rows[0].phone, "09121234567");
        assert.equal(rows[0].submit_count, 3);
        assert.equal(rows[0].shop_name, "Daneh");
    });

    test("a repeat submit keeps created_at and the first ref, bumps the count and last_submitted_at", async ({
        client,
        assert,
    }) => {
        (await client.post(ENDPOINT).json({ phone: "09121234567", ref: "hero", shop_name: "Old" })).assertStatus(200);
        const past = new Date(Date.now() - 3 * 86_400_000);
        await admin().from("platform_leads").update({ created_at: past, last_submitted_at: past });

        (await client.post(ENDPOINT).json({ phone: "09121234567", ref: "final" })).assertStatus(200);
        const [row] = await leadRows();
        assert.equal(new Date(row.created_at).getTime(), past.getTime());
        assert.isAbove(new Date(row.last_submitted_at).getTime(), past.getTime());
        assert.equal(row.submit_count, 2);
        assert.equal(row.source_ref, "hero");
        assert.equal(row.shop_name, "Old", "a repeat without a shop name keeps the one on file");
    });

    test("an unknown ref is stored as null", async ({ client, assert }) => {
        (await client.post(ENDPOINT).json({ phone: "09121234567", ref: "<script>" })).assertStatus(200);
        const [row] = await leadRows();
        assert.isNull(row.source_ref);
    });

    test("a non-Iranian number is a localized 422 and stores nothing", async ({ client, assert }) => {
        for (const phone of ["+14155552671", "02188776655", "0912123"]) {
            const res = await client.post(ENDPOINT).header("Accept-Language", "fa").json({ phone });
            res.assertStatus(422);
            assert.equal(res.body().errors[0].code, "E_LEAD_PHONE_INVALID");
            assert.equal(res.body().errors[0].field, "phone");
            assert.include(res.body().errors[0].message, "موبایل ایرانی");
        }
        const en = await client.post(ENDPOINT).header("Accept-Language", "en").json({ phone: "+14155552671" });
        en.assertStatus(422);
        assert.include(en.body().errors[0].message, "Iranian mobile");
        assert.lengthOf(await leadRows(), 0);
    });

    test("a missing phone is a validation 422", async ({ client }) => {
        const res = await client.post(ENDPOINT).json({ shop_name: "x" });
        res.assertStatus(422);
    });

    test("a filled honeypot gets the same 200 and is kept as a spam lead with a note", async ({ client, assert }) => {
        const res = await client.post(ENDPOINT).json({ phone: "09121234567", website: "https://spam.example", ref: "hero" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.deepEqual(res.body().data, { received: true, phone_masked: "0912****567" });
        const rows = await leadRows();
        assert.lengthOf(rows, 1);
        assert.equal(rows[0].status, "spam");
        assert.equal(rows[0].note, LEAD_DROP_NOTES.honeypot);
        assert.equal(rows[0].source_ref, "hero");

        (await client.post(ENDPOINT).json({ phone: "09121234567", website: "x" })).assertStatus(200);
        const again = await leadRows();
        assert.lengthOf(again, 1, "a repeat drop within a day bumps the same spam row");
        assert.equal(again[0].submit_count, 2);
    });

    test("a form sent under 2 s after it was rendered is kept as spam (seconds or milliseconds)", async ({ client, assert }) => {
        (await client.post(ENDPOINT).json({ phone: "09121234567", form_started_at: Date.now() })).assertStatus(200);
        (await client.post(ENDPOINT).json({ phone: "09121234567", form_started_at: Math.floor(Date.now() / 1000) })).assertStatus(
            200,
        );
        const spam = await leadRows();
        assert.lengthOf(spam, 1);
        assert.equal(spam[0].status, "spam");
        assert.equal(spam[0].note, LEAD_DROP_NOTES.too_fast);

        (await client.post(ENDPOINT).json({ phone: "09121234567", form_started_at: Date.now() - 10_000 })).assertStatus(200);
        const rows = await leadRows();
        assert.lengthOf(rows, 2, "the real submit opens a live lead beside the spam row");
        assert.equal(rows[1].status, "new");
        assert.equal(rows[1].submit_count, 1);

        (await client.post(ENDPOINT).json({ phone: "09121234567", website: "x" })).assertStatus(200);
        assert.lengthOf(await leadRows(), 2, "a drop for a number with an open lead stores nothing");
    });

    test("a drop with an invalid number stores nothing and spends no budget", async ({ client, assert }) => {
        for (let i = 0; i < 8; i += 1) {
            (await client.post(ENDPOINT).json({ phone: "+14155552671", website: "x" })).assertStatus(200);
        }
        assert.lengthOf(await leadRows(), 0);
        (await client.post(ENDPOINT).json({ phone: "09121234567" })).assertStatus(200);
    });

    test("hashes the forwarded X-Client-User-Agent over the caller's own User-Agent", async ({ client, assert }) => {
        (
            await client
                .post(ENDPOINT)
                .header("User-Agent", "node")
                .header("X-Client-User-Agent", "Mozilla/5.0 browser")
                .json({ phone: "09121234567" })
        ).assertStatus(200);
        (await client.post(ENDPOINT).header("User-Agent", "Mozilla/5.0 browser").json({ phone: "09121234568" })).assertStatus(
            200,
        );
        (await client.post(ENDPOINT).header("User-Agent", "node").json({ phone: "09121234569" })).assertStatus(200);
        const rows = await leadRows();
        assert.equal(rows[0].ua_hash, rows[1].ua_hash);
        assert.notEqual(rows[0].ua_hash, rows[2].ua_hash);
    });

    test("stores HMACs of the client IP and user agent, never the raw values", async ({ client, assert }) => {
        (await client.post(ENDPOINT).header("User-Agent", "lead-spec/1.0").json({ phone: "09121234567" })).assertStatus(200);
        const [row] = await leadRows();
        assert.match(row.ip_hash, /^[0-9a-f]{64}$/);
        assert.match(row.ua_hash, /^[0-9a-f]{64}$/);
        const serialized = JSON.stringify(row);
        assert.notInclude(serialized, "127.0.0.1");
        assert.notInclude(serialized, "lead-spec/1.0");
    });

    test("past 3 submits a day per phone the receipt is still a 200 and the row is not rewritten", async ({ client, assert }) => {
        for (let i = 0; i < 3; i += 1) {
            (await client.post(ENDPOINT).json({ phone: i === 1 ? "۰۹۱۲۱۲۳۴۵۶۷" : "09121234567" })).assertStatus(200);
        }
        const overflow = await client.post(ENDPOINT).json({ phone: "+989121234567", shop_name: "Rewrite" });
        overflow.assertStatus(200);
        overflow.assertAgainstApiSpec();
        assert.deepEqual(overflow.body().data, { received: true, phone_masked: "0912****567" });
        const [row] = await leadRows();
        assert.equal(row.submit_count, 3);
        assert.notEqual(row.shop_name, "Rewrite");
    });

    test("a bot drop does not spend the real person's phone budget", async ({ client, assert }) => {
        for (let i = 0; i < 4; i += 1) {
            (await client.post(ENDPOINT).json({ phone: "09121234567", website: "x" })).assertStatus(200);
        }
        (await client.post(ENDPOINT).json({ phone: "09121234567" })).assertStatus(200);
        const live = (await leadRows()).filter((row) => row.status !== "spam");
        assert.lengthOf(live, 1);
    });

    test("5 valid submits an hour per IP, the 6th is 429 with Retry-After", async ({ client, assert }) => {
        for (let i = 0; i < 5; i += 1) {
            (await client.post(ENDPOINT).json({ phone: `0912000000${i}` })).assertStatus(200);
        }
        const overflow = await client.post(ENDPOINT).json({ phone: "09120000009" });
        overflow.assertStatus(429);
        assert.isAbove(Number(overflow.header("retry-after")), 0);
        assert.lengthOf(await leadRows(), 5);
    });

    test("422 typos do not spend the per-IP budget, but have their own looser cap", async ({ client, assert }) => {
        for (let i = 0; i < 6; i += 1) {
            (await client.post(ENDPOINT).json({ phone: "0912123" })).assertStatus(422);
        }
        for (let i = 0; i < 5; i += 1) {
            (await client.post(ENDPOINT).json({ phone: `0912000000${i}` })).assertStatus(200);
        }
        assert.lengthOf(await leadRows(), 5);

        for (let i = 6; i < 30; i += 1) {
            (await client.post(ENDPOINT).json({ phone: "0912123" })).assertStatus(422);
        }
        const capped = await client.post(ENDPOINT).json({ phone: "0912123" });
        capped.assertStatus(429);
        assert.isAbove(Number(capped.header("retry-after")), 0);
    });

    test("the ops alert and auto-reply SMS share one global hourly cap", async ({ assert }) => {
        const sent: string[] = [];
        const provider = smsProvider();
        const original = provider.sendText.bind(provider);
        provider.sendText = (async (message: { to: string }) => {
            sent.push(message.to);
            return original(message as never);
        }) as typeof provider.sendText;
        try {
            const channels = { bale: null, smsTo: "09351234567", autoReply: true };
            const leads = Math.ceil(LEAD_SMS_PER_HOUR_DEFAULT / 2) + 2;
            for (let i = 0; i < leads; i += 1) {
                await notifyNewLead(
                    { id: i, phone: `0913000${String(i).padStart(4, "0")}`, shopName: null, sourceRef: null },
                    channels,
                );
            }
            assert.lengthOf(sent, LEAD_SMS_PER_HOUR_DEFAULT);
        } finally {
            provider.sendText = original;
        }
    });

    test("the operator notifier posts to Bale and never throws when a channel fails", async ({ assert }) => {
        const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
        const restore = setOperatorNotifierFetch(async (url, init) => {
            calls.push({ url, body: JSON.parse(String(init.body)) });
            return new Response("{}", { status: 200 });
        });
        try {
            await notifyNewLead(
                { id: 7, phone: "09121234567", shopName: "دانه و دم", sourceRef: "final" },
                { bale: { token: "bot-token", chatId: "-100", baseUrl: "https://tapi.bale.ai" }, smsTo: null, autoReply: false },
            );
            assert.lengthOf(calls, 1);
            assert.equal(calls[0].url, "https://tapi.bale.ai/botbot-token/sendMessage");
            assert.equal(calls[0].body.chat_id, "-100");
            assert.include(String(calls[0].body.text), "09121234567");
            assert.include(String(calls[0].body.text), "دانه و دم");
        } finally {
            restore();
        }

        const restoreDown = setOperatorNotifierFetch(async () => {
            throw new Error("network down");
        });
        try {
            await notifyNewLead(
                { id: 8, phone: "09121234567", shopName: null, sourceRef: null },
                { bale: { token: "t", chatId: "1", baseUrl: "https://tapi.bale.ai" }, smsTo: null, autoReply: false },
            );
        } finally {
            restoreDown();
        }
        assert.isString(LEAD_AUTOREPLY_TEXT);
    });
});
