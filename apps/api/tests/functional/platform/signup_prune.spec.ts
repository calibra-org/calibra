import { test } from "@japa/runner";
import { DateTime } from "luxon";
import { randomUUID } from "node:crypto";

import { pruneSignupData } from "#services/platform/signup_prune";
import { TenantProvisioningService } from "#services/tenant_provisioning_service";
import { admin, resetPlatformFixtures, uid } from "#tests/helpers/platform";

/**
 * The nightly `signup-prune` sweep (PLAN P8.1): OTP rows past 30 days, ledger rows past 13 months,
 * handoff codes expired for more than a day. A ledger row outliving its verification keeps its
 * facts with a null link.
 */
const HASH = "0".repeat(64);

async function verification(createdAt: DateTime): Promise<number> {
    const rows = await admin()
        .table("signup_verifications")
        .insert({
            phone: "09120000001",
            code_hash: HASH,
            expires_at: createdAt.plus({ minutes: 2 }).toSQL(),
            created_at: createdAt.toSQL(),
        })
        .returning(["id"]);
    return Number(rows[0].id);
}

async function ledger(createdAt: DateTime, verificationId: number | null): Promise<number> {
    const rows = await admin()
        .table("signups")
        .insert({
            idempotency_key: randomUUID(),
            verification_id: verificationId,
            phone: "09120000001",
            slug: "prune-shop",
            status: "failed",
            error_code: "E_SLUG_TAKEN",
            created_at: createdAt.toSQL(),
            updated_at: createdAt.toSQL(),
        })
        .returning(["id"]);
    return Number(rows[0].id);
}

test.group("Signup prune", (group) => {
    group.each.setup(async () => {
        await admin().from("signups").delete();
        await admin().from("signup_verifications").delete();
        await resetPlatformFixtures();
    });

    test("drops OTP rows past 30 days and keeps the ledger row that pointed at one", async ({ assert }) => {
        const now = DateTime.utc();
        const old = await verification(now.minus({ days: 31 }));
        const fresh = await verification(now.minus({ days: 29 }));
        const kept = await ledger(now.minus({ days: 31 }), old);

        const deleted = await pruneSignupData(now);

        assert.equal(deleted.verifications, 1);
        assert.isNull(await admin().from("signup_verifications").where("id", old).first());
        assert.isNotNull(await admin().from("signup_verifications").where("id", fresh).first());
        const row = await admin().from("signups").where("id", kept).firstOrFail();
        assert.isNull(row.verification_id);
        assert.equal(row.error_code, "E_SLUG_TAKEN");
    });

    test("drops ledger rows past 13 months only", async ({ assert }) => {
        const now = DateTime.utc();
        const old = await ledger(now.minus({ months: 13, days: 1 }), null);
        const recent = await ledger(now.minus({ months: 12 }), null);

        const deleted = await pruneSignupData(now);

        assert.equal(deleted.signups, 1);
        assert.isNull(await admin().from("signups").where("id", old).first());
        assert.isNotNull(await admin().from("signups").where("id", recent).first());
    });

    test("drops handoff codes expired for more than a day, across shops", async ({ assert }) => {
        const now = DateTime.utc();
        const shop = await new TenantProvisioningService().provision({
            slug: uid(),
            name: "Prune",
            planKey: "starter",
            currencyCode: "IRR",
            ownerPhone: "09120000001",
        });
        const token = (expiresAt: DateTime, n: number) => ({
            tenant_id: shop.id,
            user_id: shop.ownerUserId,
            token_hash: String(n).repeat(64),
            created_at: expiresAt.minus({ minutes: 2 }).toSQL(),
            expires_at: expiresAt.toSQL(),
        });
        await admin()
            .table("signup_handoff_tokens")
            .insert([token(now.minus({ days: 2 }), 1), token(now.minus({ hours: 1 }), 2)]);

        const deleted = await pruneSignupData(now);

        assert.equal(deleted.handoffs, 1);
        const left = await admin().from("signup_handoff_tokens").where("tenant_id", shop.id).select("token_hash");
        assert.deepEqual(
            left.map((r) => r.token_hash),
            ["2".repeat(64)],
        );
    });

    test("the verification attempts counter cannot pass 5", async ({ assert }) => {
        const id = await verification(DateTime.utc());
        await admin().from("signup_verifications").where("id", id).update({ attempts: 5 });
        let refused = false;
        try {
            await admin().from("signup_verifications").where("id", id).update({ attempts: 6 });
        } catch {
            refused = true;
        }
        assert.isTrue(refused, "attempts above 5 must violate signup_verifications_attempts_check");
    });
});
