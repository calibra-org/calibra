import { test } from "@japa/runner";

import { admin, operatorToken, resetPlatformFixtures } from "#tests/helpers/platform";

/**
 * Console → Leads: the list (auth, filters, search, counts) and the status / note PATCH, whose
 * same-value no-op writes no audit row (AGENTS.md settle-then-persist, backend half).
 */
async function seedLead(overrides: Record<string, unknown> = {}): Promise<number> {
    const rows = await admin()
        .table("platform_leads")
        .insert({ phone: "09121234567", shop_name: "Daneh", source_ref: "hero", ...overrides })
        .returning(["id"]);
    return Number(rows[0].id);
}

async function leadAudits(id: number) {
    return admin().from("platform_audit_log").where({ entity_kind: "lead", entity_id: id }).orderBy("id", "asc");
}

test.group("Platform leads", (group) => {
    group.each.setup(() => resetPlatformFixtures(["platform_leads"]));

    test("list and update reject an anonymous request (401)", async ({ client }) => {
        (await client.get("/api/v1/platform/leads")).assertStatus(401);
        const id = await seedLead();
        (await client.patch(`/api/v1/platform/leads/${id}`).json({ status: "contacted" })).assertStatus(401);
    });

    test("lists newest first with masked phones, per-status counts and the 24 h count", async ({ client, assert }) => {
        const old = await seedLead({ phone: "09120000001", created_at: new Date(Date.now() - 3 * 86_400_000) });
        const fresh = await seedLead({ phone: "09120000002" });
        await seedLead({ phone: "09120000003", status: "spam" });
        await seedLead({ phone: "09120000004", status: "contacted" });

        const pat = await operatorToken(client);
        const res = await client.get("/api/v1/platform/leads").header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const body = res.body();
        assert.equal(body.data.length, 4);
        assert.equal(body.data[body.data.length - 1].id, old);
        assert.include(
            body.data.map((l: { id: number }) => l.id),
            fresh,
        );
        const row = body.data.find((l: { id: number }) => l.id === fresh);
        assert.equal(row.phone, "09120000002");
        assert.equal(row.phone_masked, "0912****002");
        assert.notProperty(row, "ip_hash");
        assert.deepEqual(body.meta.status_counts, { all: 4, new: 2, contacted: 1, converted: 0, spam: 1 });
        assert.equal(body.meta.new_last_24h, 2, "spam and the 3-day-old lead are left out");
    });

    test("filters by status and searches phone digits (Persian too) or shop name", async ({ client, assert }) => {
        await seedLead({ phone: "09121112222", shop_name: "Daneh o Dam" });
        await seedLead({ phone: "09123334444", shop_name: "Other", status: "contacted" });
        const pat = await operatorToken(client);
        const auth = { Authorization: `Bearer ${pat}` };

        const byStatus = await client.get("/api/v1/platform/leads?status=contacted").headers(auth);
        byStatus.assertStatus(200);
        assert.deepEqual(
            byStatus.body().data.map((l: { phone: string }) => l.phone),
            ["09123334444"],
        );

        const byFilter = await client.get("/api/v1/platform/leads?filter[]=status:eq:new").headers(auth);
        assert.deepEqual(
            byFilter.body().data.map((l: { phone: string }) => l.phone),
            ["09121112222"],
        );

        const byDigits = await client.get(`/api/v1/platform/leads?q=${encodeURIComponent("۱۱۱۲")}`).headers(auth);
        assert.deepEqual(
            byDigits.body().data.map((l: { phone: string }) => l.phone),
            ["09121112222"],
        );
        const byName = await client.get("/api/v1/platform/leads?q=daneh").headers(auth);
        assert.lengthOf(byName.body().data, 1);
        assert.equal(byName.body().meta.status_counts.all, 1);

        (await client.get("/api/v1/platform/leads?status=bogus").headers(auth)).assertStatus(422);
    });

    test("a status change persists, stamps contacted_at once and writes one audit row", async ({ client, assert }) => {
        const id = await seedLead();
        const pat = await operatorToken(client);
        const auth = { Authorization: `Bearer ${pat}` };

        const res = await client.patch(`/api/v1/platform/leads/${id}`).headers(auth).json({ status: "contacted" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.isTrue(res.body().changed);
        assert.equal(res.body().data.status, "contacted");
        assert.isString(res.body().data.contacted_at);
        assert.isNumber(res.body().data.contacted_by);

        const audits = await leadAudits(id);
        assert.lengthOf(audits, 1);
        assert.equal(audits[0].action, "lead.update");
        assert.deepEqual(audits[0].payload, { from: { status: "new" }, to: { status: "contacted" } });

        const contactedAt = res.body().data.contacted_at;
        await client.patch(`/api/v1/platform/leads/${id}`).headers(auth).json({ status: "converted" });
        const again = await client.patch(`/api/v1/platform/leads/${id}`).headers(auth).json({ status: "contacted" });
        assert.equal(again.body().data.contacted_at, contactedAt, "contacted_at is the first contact");
        assert.lengthOf(await leadAudits(id), 3);
    });

    test("a same-value PATCH is a 200 no-op that writes no audit row", async ({ client, assert }) => {
        const id = await seedLead({ note: "Call after 5" });
        const pat = await operatorToken(client);
        const auth = { Authorization: `Bearer ${pat}` };
        const before = await admin().from("platform_leads").where("id", id).first();

        const res = await client
            .patch(`/api/v1/platform/leads/${id}`)
            .headers(auth)
            .json({ status: "new", note: " Call after 5 " });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.isFalse(res.body().changed);
        assert.equal(res.body().data.status, "new");
        assert.lengthOf(await leadAudits(id), 0);
        const after = await admin().from("platform_leads").where("id", id).first();
        assert.equal(new Date(after.updated_at).getTime(), new Date(before.updated_at).getTime());

        (await client.patch(`/api/v1/platform/leads/${id}`).headers(auth).json({})).assertStatus(200);
        assert.lengthOf(await leadAudits(id), 0);
    });

    test("a note edit is audited; clearing it stores null", async ({ client, assert }) => {
        const id = await seedLead();
        const pat = await operatorToken(client);
        const auth = { Authorization: `Bearer ${pat}` };
        const set = await client.patch(`/api/v1/platform/leads/${id}`).headers(auth).json({ note: "Wants Tipax" });
        assert.equal(set.body().data.note, "Wants Tipax");
        const cleared = await client.patch(`/api/v1/platform/leads/${id}`).headers(auth).json({ note: "  " });
        assert.isNull(cleared.body().data.note);
        assert.lengthOf(await leadAudits(id), 2);
    });

    test("unknown lead is 404, a bad status 422, and reopening spam over an open lead 409", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const auth = { Authorization: `Bearer ${pat}` };
        const missing = await client.patch("/api/v1/platform/leads/999999").headers(auth).json({ status: "contacted" });
        missing.assertStatus(404);
        assert.equal(missing.body().errors[0].code, "E_LEAD_NOT_FOUND");

        const spam = await seedLead({ status: "spam" });
        (await client.patch(`/api/v1/platform/leads/${spam}`).headers(auth).json({ status: "bogus" })).assertStatus(422);
        const open = await seedLead();
        const clash = await client
            .patch(`/api/v1/platform/leads/${spam}`)
            .headers({ ...auth, "Accept-Language": "fa" })
            .json({ status: "new" });
        clash.assertStatus(409);
        assert.equal(clash.body().errors[0].code, "E_LEAD_DUPLICATE");
        assert.equal(clash.body().errors[0].duplicate_id, open);
        assert.include(clash.body().errors[0].message, "پیگیری");
        assert.lengthOf(await leadAudits(spam), 0);
    });
});
