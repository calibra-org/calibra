import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";
import { createHash, randomBytes, randomInt } from "node:crypto";

import { invalidateTenantResolution } from "#services/platform/tenant_cache";
import { createMember } from "#tests/helpers/members";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * P8.5 E6 — `POST /api/v1/auth/handoff/exchange`: the new shop's admin trades the one-time `sgh_`
 * code minted at signup for a normal owner token. Covers the happy path, single use (replay 410),
 * expiry (410), another shop's code (404, and it stays spendable there), prefetch (204, nothing
 * consumed), a removed owner or deactivated account (403) and a malformed code (404).
 */

const OTHER_TENANT_ID = 100_097;
const OTHER_TENANT_SLUG = "handoff-other";

const admin = () => db.connection("postgres_admin");

let counter = 0;

function errorCode(body: unknown): string | undefined {
    return (body as { errors?: Array<{ code?: string }> }).errors?.[0]?.code;
}

async function ensureOtherTenant(): Promise<void> {
    const now = DateTime.utc().toSQL()!;
    const plan = await admin().from("plans").where("key", "starter").firstOrFail();
    await admin()
        .table("tenants")
        .insert({
            id: OTHER_TENANT_ID,
            slug: OTHER_TENANT_SLUG,
            name: "Handoff Other",
            status: "active",
            plan_id: Number(plan.id),
            db_tier: "shared",
            template_key: "default",
            currency_code: "IRR",
            primary_locale: "fa",
            created_at: now,
            updated_at: now,
        })
        .onConflict("id")
        .merge(["slug", "name", "status"]);
    await invalidateTenantResolution();
}

/** An owner membership of `tenantId` whose account has a normalised mobile. */
async function createOwner(
    tenantId: number,
    options: { deleted?: boolean; deactivated?: boolean } = {},
): Promise<{ id: number; phone: string }> {
    counter += 1;
    const phone = `093${randomInt(10_000_000, 99_999_999)}`;
    const member = await createMember({ tenantId, email: `handoff-owner-${counter}-${Date.now()}@signup.test`, phone });
    if (options.deleted) {
        await admin().from("users").where("id", Number(member.id)).update({ deleted_at: DateTime.utc().toSQL()! });
    }
    if (options.deactivated) {
        await admin().from("accounts").where("id", String(member.accountId)).update({ deactivated_at: DateTime.utc().toSQL()! });
    }
    return { id: Number(member.id), phone };
}

/** A raw `sgh_` code stored (as its sha256) for `userId` on `tenantId`. */
async function seedCode(tenantId: number, userId: number, options: { expiresInSeconds?: number } = {}): Promise<string> {
    const code = `sgh_${randomBytes(32).toString("base64url")}`;
    const now = DateTime.utc();
    await admin()
        .table("signup_handoff_tokens")
        .insert({
            tenant_id: tenantId,
            user_id: userId,
            token_hash: createHash("sha256").update(code, "utf8").digest("hex"),
            created_at: now.toJSDate(),
            expires_at: now.plus({ seconds: options.expiresInSeconds ?? 120 }).toJSDate(),
        });
    return code;
}

async function consumedAt(code: string): Promise<Date | null> {
    const row = await admin()
        .from("signup_handoff_tokens")
        .where("token_hash", createHash("sha256").update(code, "utf8").digest("hex"))
        .firstOrFail();
    return row.consumed_at;
}

test.group("Auth signup handoff (E6)", (group) => {
    group.each.setup(async () => {
        await ensureOtherTenant();
        await admin().from("signup_handoff_tokens").whereIn("tenant_id", [TEST_TENANT_ID, OTHER_TENANT_ID]).delete();
    });
    group.teardown(async () => {
        await admin().from("signup_handoff_tokens").where("tenant_id", OTHER_TENANT_ID).delete();
        await admin().from("admin_audit_log").where("tenant_id", OTHER_TENANT_ID).delete();
        await admin().from("users").where("tenant_id", OTHER_TENANT_ID).delete();
        await admin().from("tenants").where("id", OTHER_TENANT_ID).delete();
        await invalidateTenantResolution();
    });

    test("a valid code signs the owner in once with a normal owner token, audited", async ({ client, assert }) => {
        const owner = await createOwner(TEST_TENANT_ID);
        const code = await seedCode(TEST_TENANT_ID, owner.id);

        const res = await client.post("/api/v1/auth/handoff/exchange").json({ code });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(res.header("cache-control"), "no-store");
        const data = res.body().data as {
            user: { id: string | number; role: string };
            token: { value: string; expires_at: string };
            shop: { slug: string; name: string };
            owner_phone_masked: string;
        };
        assert.equal(Number(data.user.id), owner.id);
        assert.equal(data.shop.slug, "test");
        assert.equal(data.owner_phone_masked, `${owner.phone.slice(0, 4)}****${owner.phone.slice(-3)}`);
        const days = DateTime.fromISO(data.token.expires_at).diffNow("days").days;
        assert.isAbove(days, 29);

        const me = await client.get("/api/v1/auth/me").bearerToken(data.token.value);
        me.assertStatus(200);
        assert.equal(me.body().user.role, "owner");
        assert.isNull(me.body().impersonated_by ?? null);

        assert.isNotNull(await consumedAt(code));
        const audit = await admin()
            .from("admin_audit_log")
            .where("tenant_id", TEST_TENANT_ID)
            .where("action", "auth.signup_handoff")
            .where("entity_id", Number(owner.id))
            .first();
        assert.exists(audit);

        const replay = await client.post("/api/v1/auth/handoff/exchange").json({ code });
        replay.assertStatus(410);
        assert.equal(errorCode(replay.body()), "E_SIGNUP_HANDOFF_EXPIRED");
    });

    test("an expired code is 410 and mints nothing", async ({ client, assert }) => {
        const owner = await createOwner(TEST_TENANT_ID);
        const code = await seedCode(TEST_TENANT_ID, owner.id, { expiresInSeconds: -1 });
        const res = await client.post("/api/v1/auth/handoff/exchange").json({ code });
        res.assertStatus(410);
        assert.equal(errorCode(res.body()), "E_SIGNUP_HANDOFF_EXPIRED");
        assert.notProperty(res.body(), "data");
    });

    test("another shop's code is unknown here (404) and stays spendable on its own shop", async ({ client, assert }) => {
        const owner = await createOwner(OTHER_TENANT_ID);
        const code = await seedCode(OTHER_TENANT_ID, owner.id);

        const res = await client.post("/api/v1/auth/handoff/exchange").json({ code });
        res.assertStatus(404);
        assert.equal(errorCode(res.body()), "E_SIGNUP_HANDOFF_INVALID");
        assert.isNull(await consumedAt(code));

        const own = await client
            .post("/api/v1/auth/handoff/exchange")
            .header("X-Raayti-Tenant", OTHER_TENANT_SLUG)
            .json({ code });
        own.assertStatus(200);
        assert.equal(Number(own.body().data.user.id), owner.id);
    });

    test("a request no shop resolves for is 404, not a server error", async ({ client, assert }) => {
        const res = await client
            .post("/api/v1/auth/handoff/exchange")
            .header("X-Raayti-Tenant", "")
            .header("Host", "no-shop.invalid")
            .json({ code: "x" });
        assert.equal(res.status(), 404);
        assert.equal(res.body().errors[0].code, "E_TENANT_NOT_FOUND");
    });

    test("a prefetch request is 204 and does not consume the code", async ({ client, assert }) => {
        const owner = await createOwner(TEST_TENANT_ID);
        const code = await seedCode(TEST_TENANT_ID, owner.id);

        const secPurpose = await client
            .post("/api/v1/auth/handoff/exchange")
            .header("Sec-Purpose", "prefetch;prerender")
            .json({ code });
        secPurpose.assertStatus(204);
        const purpose = await client.post("/api/v1/auth/handoff/exchange").header("Purpose", "prefetch").json({ code });
        purpose.assertStatus(204);
        assert.isNull(await consumedAt(code));

        (await client.post("/api/v1/auth/handoff/exchange").json({ code })).assertStatus(200);
    });

    test("a code whose owner was removed is 403 with no token", async ({ client, assert }) => {
        const owner = await createOwner(TEST_TENANT_ID, { deleted: true });
        const code = await seedCode(TEST_TENANT_ID, owner.id);
        const res = await client.post("/api/v1/auth/handoff/exchange").json({ code });
        res.assertStatus(403);
        assert.equal(errorCode(res.body()), "E_FORBIDDEN_ADMIN");
        assert.notProperty(res.body(), "data");
    });

    test("a code whose account was deactivated is 403 with no token", async ({ client, assert }) => {
        const owner = await createOwner(TEST_TENANT_ID, { deactivated: true });
        const code = await seedCode(TEST_TENANT_ID, owner.id);
        const res = await client.post("/api/v1/auth/handoff/exchange").json({ code });
        res.assertStatus(403);
        assert.equal(errorCode(res.body()), "E_FORBIDDEN_ADMIN");
        assert.notProperty(res.body(), "data");
        assert.lengthOf(await admin().from("auth_access_tokens").where("tokenable_id", owner.id), 0);
    });

    test("a malformed or made-up code is 404", async ({ client }) => {
        (await client.post("/api/v1/auth/handoff/exchange").json({ code: "sgh_short" })).assertStatus(404);
        (
            await client.post("/api/v1/auth/handoff/exchange").json({ code: `cht_${randomBytes(32).toString("base64url")}` })
        ).assertStatus(404);
        (
            await client.post("/api/v1/auth/handoff/exchange").json({ code: `sgh_${randomBytes(32).toString("base64url")}` })
        ).assertStatus(404);
    });
});
