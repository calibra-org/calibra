import { test } from "@japa/runner";

import { AccountFactory } from "#database/factories/account_factory";
import {
    AccountUnverified,
    OwnerContactMissing,
    PlanArchived,
    PlanNotFound,
    SlugInvalid,
    SlugReserved,
    SlugTaken,
} from "#exceptions/provisioning_errors";
import { checkSignupSlug, takenOnPlatform } from "#services/platform/signup_slug_policy";
import { type ProvisionInput, TenantProvisioningService } from "#services/tenant_provisioning_service";
import { admin, createPricedPlan, freePlanKey, resetPlatformFixtures, uid } from "#tests/helpers/platform";

/**
 * `TenantProvisioningService` directly (PLAN P8.2): the typed errors every caller maps, the
 * normalised owner phone, and `provisionInTrx` riding the caller's transaction so a later write in
 * the same commit (signup's ledger row and handoff) rolls the whole shop back with it.
 */
function input(overrides: Partial<ProvisionInput> = {}): ProvisionInput {
    return {
        slug: uid(),
        name: "Shop",
        planKey: "starter",
        currencyCode: "IRR",
        ownerEmail: `owner-${uid()}@provision.test`,
        ...overrides,
    };
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
    try {
        await promise;
    } catch (err) {
        return err;
    }
    throw new Error("expected the provisioning to fail");
}

test.group("Tenant provisioning", (group) => {
    group.each.setup(() => resetPlatformFixtures());

    test("stores an Iranian owner phone in its local form however it was typed", async ({ assert }) => {
        const result = await new TenantProvisioningService().provision(
            input({ ownerEmail: null, ownerPhone: " +98 912 111 2233 " }),
        );
        const owner = await admin().from("users").where("id", result.ownerUserId).firstOrFail();
        assert.equal(owner.role, "owner");
        assert.isNull(owner.phone, "the membership row carries no contact");
        const account = await admin().from("accounts").where("id", owner.account_id).firstOrFail();
        assert.equal(account.phone, "09121112233");
        assert.isNull(account.phone_verified_at, "an operator-typed phone is never verified");
    });

    test("keeps a phone that is not an Iranian mobile as typed", async ({ assert }) => {
        const result = await new TenantProvisioningService().provision(input({ ownerPhone: "+4915112345678" }));
        const owner = await admin().from("users").where("id", result.ownerUserId).firstOrFail();
        const account = await admin().from("accounts").where("id", owner.account_id).firstOrFail();
        assert.equal(account.phone, "+4915112345678");
    });

    test("a new owner email creates an account with a generated password, once", async ({ assert }) => {
        const email = `fresh-${uid()}@provision.test`;
        const result = await new TenantProvisioningService().provision(input({ ownerEmail: email }));
        assert.isTrue(result.accountCreated);
        assert.isString(result.generatedPassword);
        const account = await admin().from("accounts").where("email", email).firstOrFail();
        assert.equal(Number(account.id), result.ownerAccountId);
        assert.isNull(account.email_verified_at);
        const membership = await admin().from("users").where("id", result.ownerUserId).firstOrFail();
        assert.equal(Number(membership.account_id), result.ownerAccountId);
        assert.isNull(membership.password_hash);
    });

    test("an account with that email verified is attached: no new account, its password untouched", async ({ assert }) => {
        const email = `verified-${uid()}@provision.test`;
        const account = await AccountFactory.merge({ email }).create();
        const before = (await admin().from("accounts").where("id", Number(account.id)).firstOrFail()).password_hash;

        const result = await new TenantProvisioningService().provision(input({ ownerEmail: email }));
        assert.isFalse(result.accountCreated);
        assert.isNull(result.generatedPassword);
        assert.equal(result.ownerAccountId, Number(account.id));
        const after = await admin().from("accounts").where("id", Number(account.id)).firstOrFail();
        assert.equal(after.password_hash, before);
        const count = await admin().from("accounts").where("email", email).count("* as n").first();
        assert.equal(Number(count?.n), 1);
    });

    test("an account holding that email unverified throws AccountUnverified and creates no shop", async ({ assert }) => {
        const email = `unverified-${uid()}@provision.test`;
        await AccountFactory.merge({ email, emailVerifiedAt: null }).create();
        const slug = uid();
        const err = await rejection(new TenantProvisioningService().provision(input({ slug, ownerEmail: email })));
        assert.instanceOf(err, AccountUnverified);
        assert.equal((err as AccountUnverified).contact, "email");
        assert.isNull(await admin().from("tenants").where("slug", slug).first());
    });

    test("{name} throws {error}")
        .with([
            { name: "a reserved slug", error: "SlugReserved", type: SlugReserved, patch: { slug: "admin" } },
            { name: "a malformed slug", error: "SlugInvalid", type: SlugInvalid, patch: { slug: "bad_slug" } },
            { name: "a double dash (punycode) slug", error: "SlugInvalid", type: SlugInvalid, patch: { slug: "xn--mgbh0fb" } },
            { name: "no owner contact", error: "OwnerContactMissing", type: OwnerContactMissing, patch: { ownerEmail: "  " } },
            { name: "an unknown plan", error: "PlanNotFound", type: PlanNotFound, patch: { planKey: "cp-missing-plan" } },
        ])
        .run(async ({ assert }, { type, patch }) => {
            const err = await rejection(new TenantProvisioningService().provision(input(patch)));
            assert.instanceOf(err, type);
        });

    test("an archived plan throws PlanArchived", async ({ assert }) => {
        const plan = await createPricedPlan();
        await admin().from("plans").where("id", Number(plan.id)).update({ archived_at: new Date() });
        const err = await rejection(new TenantProvisioningService().provision(input({ planKey: plan.key })));
        assert.instanceOf(err, PlanArchived);
    });

    test("a slug another tenant holds throws SlugTaken, case and spaces ignored", async ({ assert }) => {
        const slug = uid();
        await new TenantProvisioningService().provision(input({ slug }));
        const err = await rejection(new TenantProvisioningService().provision(input({ slug: ` ${slug.toUpperCase()} ` })));
        assert.instanceOf(err, SlugTaken);
        assert.equal((err as SlugTaken).field, "slug");
    });

    test("a slug whose subdomain an archived tenant still holds throws SlugTaken", async ({ assert }) => {
        const slug = uid();
        const first = await new TenantProvisioningService().provision(input({ slug }));
        await admin().from("tenants").where("id", Number(first.id)).update({ status: "archived" });
        const err = await rejection(new TenantProvisioningService().provision(input({ slug })));
        assert.instanceOf(err, SlugTaken);
    });

    test("two racing creates of one slug: one shop, the other SlugTaken", async ({ assert }) => {
        const slug = uid();
        const service = new TenantProvisioningService();
        const results = await Promise.allSettled([service.provision(input({ slug })), service.provision(input({ slug }))]);
        const won = results.filter((r) => r.status === "fulfilled");
        const lost = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
        assert.lengthOf(won, 1);
        assert.lengthOf(lost, 1);
        assert.instanceOf(lost[0].reason, SlugTaken);
        const count = await admin().from("tenants").where("slug", slug).count("* as n").first();
        assert.equal(Number(count?.n), 1);
    });

    test("provisionInTrx leaves the new tenant in app.current_tenant for the caller's next write", async ({ assert }) => {
        const result = await admin().transaction(async (trx) => {
            const provisioned = await new TenantProvisioningService().provisionInTrx(trx, input());
            const guc = await trx.rawQuery("SELECT current_setting('app.current_tenant', true) AS tenant");
            return { provisioned, tenant: guc.rows[0].tenant as string };
        });
        assert.equal(result.tenant, String(result.provisioned.id));
    });

    test("provisionInTrx rolls the whole shop back when the caller's transaction fails", async ({ assert }) => {
        const slug = uid();
        const planKey = await freePlanKey();
        const err = await rejection(
            admin().transaction(async (trx) => {
                await new TenantProvisioningService().provisionInTrx(trx, input({ slug, planKey }));
                throw new Error("ledger write failed");
            }),
        );
        assert.equal((err as Error).message, "ledger write failed");
        assert.isNull(await admin().from("tenants").where("slug", slug).first());
        assert.isNull(await admin().from("tenant_domains").whereILike("domain", `${slug}.%`).first());
    });

    test("the signup slug check sees slugs and subdomains of every tenant, archived included", async ({ assert }) => {
        /** Letters only: `uid()` may carry a four-digit run, which the signup rules block before "taken". */
        const letters = () =>
            `cp-${Array.from({ length: 10 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join("")}`;
        const live = letters();
        const archived = letters();
        await new TenantProvisioningService().provision(input({ slug: live }));
        const gone = await new TenantProvisioningService().provision(input({ slug: archived }));
        await admin().from("tenants").where("id", Number(gone.id)).update({ status: "archived" });

        const taken = await takenOnPlatform([live, archived, "cp-free-label"]);
        assert.sameMembers([...taken], [live, archived]);

        const result = await checkSignupSlug(live, { extraBlocked: [] });
        assert.equal(result.reason, "taken");
        assert.lengthOf(result.suggestions, 3);
    });
});
