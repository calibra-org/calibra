import { test } from "@japa/runner";

import { LEAD_AUTOREPLY_TEXT, notifyNewLead, setOperatorNotifierFetch } from "#services/platform/operator_notifier";
import { admin } from "#tests/helpers/platform";

/**
 * `POST /api/v1/leads`: raayti.com's "leave your number" form. Tenant-less, upserts one row per
 * normalised Iranian mobile, drops bots silently, stores only HMACs of the client IP / UA, and is
 * limited per IP and per phone. Also covers the operator notifier being best-effort.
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

    test("a filled honeypot is dropped silently with the same 200", async ({ client, assert }) => {
        const res = await client.post(ENDPOINT).json({ phone: "09121234567", website: "https://spam.example" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.deepEqual(res.body().data, { received: true, phone_masked: "0912****567" });
        assert.lengthOf(await leadRows(), 0);
    });

    test("a form sent under 2 s after it was rendered is dropped silently (seconds or milliseconds)", async ({
        client,
        assert,
    }) => {
        (await client.post(ENDPOINT).json({ phone: "09121234567", form_started_at: Date.now() })).assertStatus(200);
        (await client.post(ENDPOINT).json({ phone: "09121234567", form_started_at: Math.floor(Date.now() / 1000) })).assertStatus(
            200,
        );
        assert.lengthOf(await leadRows(), 0);

        (await client.post(ENDPOINT).json({ phone: "09121234567", form_started_at: Date.now() - 10_000 })).assertStatus(200);
        assert.lengthOf(await leadRows(), 1);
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

    test("3 submits a day per phone, the 4th is 429 with Retry-After", async ({ client, assert }) => {
        for (let i = 0; i < 3; i += 1) {
            (await client.post(ENDPOINT).json({ phone: i === 1 ? "۰۹۱۲۱۲۳۴۵۶۷" : "09121234567" })).assertStatus(200);
        }
        const overflow = await client.post(ENDPOINT).json({ phone: "+989121234567" });
        overflow.assertStatus(429);
        assert.isAbove(Number(overflow.header("retry-after")), 0);
        const [row] = await leadRows();
        assert.equal(row.submit_count, 3);
    });

    test("5 submits an hour per IP, the 6th is 429 with Retry-After", async ({ client, assert }) => {
        for (let i = 0; i < 5; i += 1) {
            (await client.post(ENDPOINT).json({ phone: `0912000000${i}` })).assertStatus(200);
        }
        const overflow = await client.post(ENDPOINT).json({ phone: "09120000009" });
        overflow.assertStatus(429);
        assert.isAbove(Number(overflow.header("retry-after")), 0);
        assert.lengthOf(await leadRows(), 5);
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
