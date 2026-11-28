import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { admin, operatorToken, provisionShop, resetPlatformFixtures, uid } from "#tests/helpers/platform";

/**
 * Shop lifecycle (M2): every transition + the invalid ones, archive's slug confirmation, maintenance
 * mode gating at the request middleware, the timeline / access history reads, and impersonation now
 * requiring a reason.
 */
function post(client: ApiClient, pat: string, path: string, body: Record<string, unknown> = {}) {
    return client.post(`/api/v1/platform/tenants/${path}`).header("Authorization", `Bearer ${pat}`).json(body);
}

const SUSPEND = { reason_code: "non_payment", reason: "Invoice CAL-001001 unpaid" };

test.group("Platform lifecycle", (group) => {
    group.each.setup(() => resetPlatformFixtures());

    test("suspend rejects an anonymous request (401)", async ({ client }) => {
        const res = await client.post("/api/v1/platform/tenants/1/suspend").json(SUSPEND);
        res.assertStatus(401);
    });

    test("suspend → restore round trip records events, audit and denormalized state", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { send_invite: false });

        const suspended = await post(client, pat, `${shop.id}/suspend`, SUSPEND);
        suspended.assertStatus(200);
        suspended.assertAgainstApiSpec();
        assert.equal(suspended.body().data.status, "suspended");
        assert.equal(suspended.body().data.status_reason, SUSPEND.reason);
        assert.isString(suspended.body().data.suspended_at);

        const restored = await post(client, pat, `${shop.id}/restore`, { reason: "Paid in full" });
        restored.assertStatus(200);
        restored.assertAgainstApiSpec();
        assert.equal(restored.body().data.status, "active");
        assert.isNull(restored.body().data.suspended_at);

        const events = await client
            .get(`/api/v1/platform/tenants/${shop.id}/lifecycle-events`)
            .header("Authorization", `Bearer ${pat}`);
        events.assertStatus(200);
        events.assertAgainstApiSpec();
        const kinds = events.body().data.map((e: { kind: string }) => e.kind);
        assert.deepEqual(kinds, ["restored", "suspended", "provisioned"]);
        assert.equal(events.body().data[1].reason_code, "non_payment");
        assert.equal(events.body().data[1].actor.name, "Ops");
        assert.isNull(events.body().data[2].actor);

        const audit = await admin()
            .from("platform_audit_log")
            .where("tenant_id", shop.id)
            .whereIn("action", ["tenant.suspend", "tenant.restore"]);
        assert.lengthOf(audit, 2);
    });

    test("invalid transitions are 409 E_INVALID_TRANSITION with from/to", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { send_invite: false });

        const restoreActive = await post(client, pat, `${shop.id}/restore`, { reason: "Nothing to restore" });
        restoreActive.assertStatus(409);
        assert.equal(restoreActive.body().errors[0].code, "E_INVALID_TRANSITION");
        assert.equal(restoreActive.body().errors[0].from, "active");
        assert.equal(restoreActive.body().errors[0].to, "active");

        const unarchiveActive = await post(client, pat, `${shop.id}/unarchive`, { reason: "Not archived" });
        unarchiveActive.assertStatus(409);

        (await post(client, pat, `${shop.id}/suspend`, SUSPEND)).assertStatus(200);
        const again = await post(client, pat, `${shop.id}/suspend`, SUSPEND);
        again.assertStatus(409);
        assert.equal(again.body().errors[0].from, "suspended");
    });

    test("suspend requires a reason code and a 3+ char reason (422)", async ({ client }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { send_invite: false });
        (await post(client, pat, `${shop.id}/suspend`, { reason: "No code" })).assertStatus(422);
        (await post(client, pat, `${shop.id}/suspend`, { reason_code: "abuse", reason: "x" })).assertStatus(422);
        (await post(client, pat, `${shop.id}/suspend`, { reason_code: "bogus", reason: "Valid reason" })).assertStatus(422);
    });

    test("archive needs the slug typed back and unarchive lands in suspended", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const shop = await provisionShop(client, pat, slug, { send_invite: false });
        const body = { reason_code: "client_request", reason: "Closing the shop" };

        const mismatch = await post(client, pat, `${shop.id}/archive`, { ...body, confirm_slug: "wrong" });
        mismatch.assertStatus(422);
        assert.equal(mismatch.body().errors[0].code, "E_CONFIRM_MISMATCH");

        const archived = await post(client, pat, `${shop.id}/archive`, { ...body, confirm_slug: slug });
        archived.assertStatus(200);
        archived.assertAgainstApiSpec();
        assert.equal(archived.body().data.status, "archived");
        assert.isString(archived.body().data.archived_at);

        const maint = await post(client, pat, `${shop.id}/maintenance`, { enabled: true });
        maint.assertStatus(409);

        const unarchived = await post(client, pat, `${shop.id}/unarchive`, { reason: "Owner came back" });
        unarchived.assertStatus(200);
        assert.equal(unarchived.body().data.status, "suspended");
        assert.isNull(unarchived.body().data.archived_at);
    });

    test("archived shops leave the default list but stay under the archived / all tabs", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const shop = await provisionShop(client, pat, slug, { send_invite: false });
        (
            await post(client, pat, `${shop.id}/archive`, { reason_code: "other", reason: "Test archive", confirm_slug: slug })
        ).assertStatus(200);

        const auth = { Authorization: `Bearer ${pat}` };
        const live = await client.get(`/api/v1/platform/tenants?q=${slug}`).headers(auth);
        live.assertStatus(200);
        live.assertAgainstApiSpec();
        assert.lengthOf(live.body().data, 0);
        assert.equal(live.body().meta.tab_counts.archived, 1);
        assert.equal(live.body().meta.tab_counts.live, 0);

        const archived = await client.get(`/api/v1/platform/tenants?q=${slug}&tab=archived`).headers(auth);
        assert.lengthOf(archived.body().data, 1);
        const all = await client.get(`/api/v1/platform/tenants?q=${slug}&tab=all`).headers(auth);
        assert.lengthOf(all.body().data, 1);
        (await client.get("/api/v1/platform/tenants?tab=bogus").headers(auth)).assertStatus(422);
    });

    test("suspended shop answers 503 reason=suspended everywhere", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const shop = await provisionShop(client, pat, slug, { send_invite: false });
        (await post(client, pat, `${shop.id}/suspend`, SUSPEND)).assertStatus(200);

        for (const path of ["/api/v1/storefront/tenant", "/api/v1/auth/login", "/api/v1/admin/orders"]) {
            const res = await client.get(path).header("X-Calibra-Tenant", slug);
            res.assertStatus(503);
            assert.equal(res.body().errors[0].code, "E_TENANT_UNAVAILABLE");
            assert.equal(res.body().errors[0].reason, "suspended");
        }
    });

    test("maintenance blocks the storefront with Retry-After but lets admin and auth through", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const shop = await provisionShop(client, pat, slug, { send_invite: false });
        const until = DateTime.utc().plus({ hours: 2 }).toISO();

        const on = await post(client, pat, `${shop.id}/maintenance`, { enabled: true, message: "Back soon", until });
        on.assertStatus(200);
        on.assertAgainstApiSpec();
        assert.isTrue(on.body().data.maintenance_mode);
        assert.equal(on.body().data.maintenance_message, "Back soon");

        const store = await client.get("/api/v1/storefront/tenant").header("X-Calibra-Tenant", slug);
        store.assertStatus(503);
        assert.equal(store.body().errors[0].reason, "maintenance");
        assert.equal(store.body().errors[0].maintenance_message, "Back soon");
        const retryAfter = Number(store.header("retry-after"));
        assert.isAbove(retryAfter, 7000);
        assert.isAtMost(retryAfter, 7200);

        const adminPath = await client.get("/api/v1/admin/orders").header("X-Calibra-Tenant", slug);
        assert.notEqual(adminPath.status(), 503);
        const authPath = await client
            .post("/api/v1/auth/login")
            .header("X-Calibra-Tenant", slug)
            .json({ email: "nobody@x.test", password: "nope12345" });
        assert.notEqual(authPath.status(), 503);

        const off = await post(client, pat, `${shop.id}/maintenance`, { enabled: false });
        off.assertStatus(200);
        assert.isFalse(off.body().data.maintenance_mode);
        (await client.get("/api/v1/storefront/tenant").header("X-Calibra-Tenant", slug)).assertStatus(200);
    });

    test("suspending clears maintenance mode", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { send_invite: false });
        (await post(client, pat, `${shop.id}/maintenance`, { enabled: true })).assertStatus(200);
        const suspended = await post(client, pat, `${shop.id}/suspend`, SUSPEND);
        assert.isFalse(suspended.body().data.maintenance_mode);
    });

    test("impersonation now requires a reason (422) and shows up in the access history", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { send_invite: false });

        (await post(client, pat, `${shop.id}/impersonate`, {})).assertStatus(422);
        (await post(client, pat, `${shop.id}/impersonate`, { reason: "x" })).assertStatus(422);
        (await post(client, pat, `${shop.id}/impersonate`, { reason: "Support ticket #42" })).assertStatus(200);

        const history = await client
            .get(`/api/v1/platform/tenants/${shop.id}/impersonations`)
            .header("Authorization", `Bearer ${pat}`);
        history.assertStatus(200);
        history.assertAgainstApiSpec();
        assert.lengthOf(history.body().data, 1);
        assert.equal(history.body().data[0].reason, "Support ticket #42");
        assert.equal(history.body().data[0].operator.name, "Ops");
        assert.equal(history.body().data[0].target_user.email, `${shop.slug}@owner.test`);
        assert.equal(history.body().meta.total, 1);
    });

    test("timeline and history 404 for an unknown tenant", async ({ client }) => {
        const pat = await operatorToken(client);
        (
            await client.get("/api/v1/platform/tenants/99999999/lifecycle-events").header("Authorization", `Bearer ${pat}`)
        ).assertStatus(404);
        (
            await client.get("/api/v1/platform/tenants/99999999/impersonations").header("Authorization", `Bearer ${pat}`)
        ).assertStatus(404);
    });
});
