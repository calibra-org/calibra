import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import type User from "#models/user";
import { impersonationAbilities } from "#services/auth/impersonation";
import { SampleDataService, sampleStamp } from "#services/samples/sample_data_service";
import { createMember, staffBearer } from "#tests/helpers/members";
import { admin, operatorToken, provisionShop, resetPlatformFixtures, uid } from "#tests/helpers/platform";

const GUIDE = "/api/v1/admin/setup-guide";

/** A freshly provisioned `cp-` shop and requests to its admin as one of its members. */
async function newShop(client: ApiClient) {
    const slug = uid();
    const { id } = await provisionShop(client, await operatorToken(client), slug, { send_invite: false });
    const as = async (member: User, abilities?: string[]) => {
        const bearer = await staffBearer(member, abilities);
        const send = (method: "get" | "post" | "patch" | "delete", url: string, body?: Record<string, unknown>) => {
            const request = client[method](url).header("X-Raayti-Tenant", slug).bearerToken(bearer);
            return body ? request.json(body) : request;
        };
        return {
            send,
            done: async () => {
                const res = await send("get", GUIDE);
                res.assertStatus(200);
                res.assertAgainstApiSpec();
                const steps = res.body().data.steps as Array<{ key: string; done: boolean }>;
                return Object.fromEntries(steps.map((step) => [step.key, step.done]));
            },
        };
    };
    const owner = await createMember({ email: null, phone: `0912666${String(id).slice(-4).padStart(4, "0")}`, tenantId: id });
    await admin().from("accounts").where("id", Number(owner.accountId)).update({ email: null, email_verified_at: null });
    return { id: Number(id), slug, owner, as };
}

/** The setup guide reads every step from what the shop really has (`apps/api/AGENTS.md`, "Setup guide"). */
test.group("Admin / setup guide", (group) => {
    group.each.setup(() => resetPlatformFixtures());

    test("a new shop has every step open: what provisioning put there counts for nothing", async ({ client, assert }) => {
        const shop = await newShop(client);
        const { send } = await shop.as(shop.owner);
        const res = await send("get", GUIDE);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const { trial_ends_at: trialEndsAt, ...guide } = res.body().data;
        assert.deepEqual(guide, {
            dismissed: false,
            complete: false,
            steps: ["product", "design", "shipping", "payment", "account"].map((key) => ({ key, done: false })),
            samples: { state: "none", products: 0, orders: 0 },
            storefront: { paused_reason: null },
        });
        assert.isTrue(trialEndsAt === null || /^\d{4}-\d{2}-\d{2}$/.test(trialEndsAt));
        const methods = await admin().from("shipping_zone_methods").where({ tenant_id: shop.id, enabled: true });
        assert.isNotEmpty(methods, "a method without a price is there, and is not a priced one");
        const gateways = await admin().from("payment_gateways").where({ tenant_id: shop.id, enabled: true });
        assert.deepEqual(
            gateways.map((row) => row.code),
            ["cod"],
        );
    });

    test("each step ticks when it is really done, and all of them complete the guide", async ({ client, assert }) => {
        const shop = await newShop(client);
        const { send, done } = await shop.as(shop.owner);

        const product = await send("post", "/api/v1/admin/products", {
            type: "simple",
            status: "draft",
            regular_price: 1_000_000,
            translations: [{ locale: "fa", name: "گلدان", slug: "goldan" }],
        });
        product.assertStatus(201);
        assert.deepEqual(await done(), { product: true, design: false, shipping: false, payment: false, account: false });

        const method = await admin().from("shipping_zone_methods").where({ tenant_id: shop.id, enabled: true }).firstOrFail();
        const priced = await send("patch", `/api/v1/admin/shipping-zones/${method.zone_id}/methods/${method.id}`, {
            settings: { cost: 0 },
        });
        priced.assertStatus(200);
        assert.isTrue((await done()).shipping, "free on purpose is a decision");

        /** By row, not through the gateways endpoint: the suite's superuser skips RLS, so that one finds another shop's row. */
        const setGateway = (code: string, values: Record<string, unknown>) =>
            admin()
                .table("payment_gateways")
                .insert({ tenant_id: shop.id, code, ordering: 9, settings: "{}", supports: "{}", ...values })
                .onConflict(["tenant_id", "code"])
                .merge(Object.keys(values));
        for (const code of ["bank_transfer", "mock"]) await setGateway(code, { enabled: true });
        assert.isFalse((await done()).payment, "money by hand and a test gateway are not online payment");
        await setGateway("zarinpal", { enabled: true });
        assert.isFalse((await done()).payment, "a gateway without its merchant id takes no money");
        await setGateway("zarinpal", { settings: JSON.stringify({ merchant_id: "00000000-0000-0000-0000-000000000000" }) });
        assert.isTrue((await done()).payment);

        const document = JSON.stringify({});
        const [version] = await admin()
            .table("storefront_design_versions")
            .insert({
                tenant_id: shop.id,
                template_key: "bazaar",
                number: 1,
                document,
                document_hash: "0".repeat(64),
                source: "publish",
            })
            .returning("id");
        const design = {
            tenant_id: shop.id,
            template_key: "bazaar",
            draft: document,
            draft_hash: "0".repeat(64),
            draft_revision: 3,
            draft_updated_at: new Date(),
        };
        await admin().table("storefront_designs").insert(design);
        assert.isFalse((await done()).design, "a draft is not a published look");
        await admin().from("storefront_designs").where("tenant_id", shop.id).update({ published_version_id: version.id });
        assert.isTrue((await done()).design);

        const accountRow = () => admin().from("accounts").where("id", Number(shop.owner.accountId));
        await accountRow().update({ email: `${shop.slug}@guide.test` });
        assert.isFalse((await done()).account, "an address nobody confirmed secures nothing");
        await accountRow().update({ email_verified_at: new Date() });
        assert.deepEqual(Object.values(await done()), [true, true, true, true, true]);
        assert.isTrue((await send("get", GUIDE)).body().data.complete);

        (await send("delete", `/api/v1/admin/products/${product.body().data.id}`)).assertStatus(204);
        assert.isFalse((await done()).product, "deleting the only product opens the step again");
    });

    test("sample products do not tick the first step until one is edited", async ({ client, assert }) => {
        const shop = await newShop(client);
        const { send, done } = await shop.as(shop.owner);
        const { samples } = await sampleStamp({ shopKind: "home", withSamples: true });
        await admin()
            .from("tenants")
            .where("id", shop.id)
            .update({ attributes: JSON.stringify(samples) });
        assert.equal(await SampleDataService.ensure(shop.id), "ready");

        assert.deepEqual((await send("get", GUIDE)).body().data.samples, { state: "ready", products: 8, orders: 7 });
        assert.isFalse((await done()).product);

        const sample = await admin().from("products").where("tenant_id", shop.id).firstOrFail();
        (await send("patch", `/api/v1/admin/products/${sample.id}`, { regular_price: 7_770_000 })).assertStatus(200);
        assert.isTrue((await done()).product);
        assert.equal((await send("get", GUIDE)).body().data.samples.products, 7);
    });

    test("everyone sees only the steps they may act on", async ({ client, assert }) => {
        const shop = await newShop(client);
        const adminMember = await createMember({ role: "admin", tenantId: shop.id });
        const staffMember = await createMember({ role: "staff", tenantId: shop.id });
        const keys = async (member: User, abilities?: string[]) => Object.keys(await (await shop.as(member, abilities)).done());
        assert.deepEqual(await keys(adminMember), ["product", "design", "shipping", "payment"]);
        assert.deepEqual(await keys(staffMember), ["product"]);
        assert.deepEqual(
            await keys(shop.owner, impersonationAbilities(1, shop.id)),
            ["product", "design", "shipping", "payment"],
            "an operator signed in as the owner cannot secure the owner's account",
        );
    });

    test("hiding is for the whole shop, reversible, and repeating it writes nothing", async ({ client, assert }) => {
        const shop = await newShop(client);
        const other = await newShop(client);
        const owner = await shop.as(shop.owner);
        const staff = await shop.as(await createMember({ role: "staff", tenantId: shop.id }));
        const stored = () => admin().from("settings").where({ tenant_id: shop.id, group_key: "setup_guide" });

        (await owner.send("patch", GUIDE, { dismissed: false })).assertStatus(200);
        assert.lengthOf(await stored(), 0, "it was not hidden to begin with");

        const hidden = await owner.send("patch", GUIDE, { dismissed: true });
        hidden.assertStatus(200);
        hidden.assertAgainstApiSpec();
        assert.isTrue(hidden.body().data.dismissed);
        assert.isTrue((await staff.send("get", GUIDE)).body().data.dismissed);
        assert.isFalse((await (await other.as(other.owner)).send("get", GUIDE)).body().data.dismissed);

        const [before] = await stored();
        (await owner.send("patch", GUIDE, { dismissed: true })).assertStatus(200);
        const [after] = await stored();
        assert.deepEqual(after.updated_at, before.updated_at);

        const refused = await staff.send("patch", GUIDE, { dismissed: false });
        refused.assertStatus(403);
        assert.equal(refused.body().errors[0].code, "E_ROLE_REQUIRED");
        (await owner.send("patch", GUIDE, {})).assertStatus(422);
        assert.isFalse((await owner.send("patch", GUIDE, { dismissed: false })).body().data.dismissed);
    });

    test("says why the shop is closed, and until when the trial runs", async ({ client, assert }) => {
        const shop = await newShop(client);
        const { send } = await shop.as(shop.owner);
        await admin()
            .from("tenants")
            .where("id", shop.id)
            .update({
                maintenance_mode: true,
                attributes: JSON.stringify({ pause: { reason: "signup_review", at: new Date().toISOString() } }),
            });
        const subscription = () => admin().from("subscriptions").where("tenant_id", shop.id);
        await subscription().update({ status: "trialing", trial_ends_at: "2027-01-05" });
        const trial = (await send("get", GUIDE)).body().data;
        assert.equal(trial.storefront.paused_reason, "signup_review");
        assert.equal(trial.trial_ends_at, "2027-01-05");

        await subscription().update({ status: "active" });
        assert.isNull((await send("get", GUIDE)).body().data.trial_ends_at, "a paid shop has no trial left to count");
    });

    test("needs a sign-in", async ({ client }) => {
        const shop = await newShop(client);
        (await client.get(GUIDE).header("X-Raayti-Tenant", shop.slug)).assertStatus(401);
    });
});
