import { test } from "@japa/runner";

import { ReauthService } from "#services/auth/reauth_service";
import { createMember, staffBearer } from "#tests/helpers/members";
import { resetTeam } from "#tests/helpers/team";

const REAUTH = "/api/v1/staff/auth/reauth";
const TRANSFER = "/api/v1/admin/team/transfer-ownership";
const PLAN = `ai.approve:mpl_${"a".repeat(22)}` as const;

/** Whether consuming `token` for `purpose` is refused (403 `E_REAUTH_REQUIRED`). */
async function refused(token: string, purpose: Parameters<typeof ReauthService.consume>[3]): Promise<boolean> {
    try {
        await ReauthService.consume(token, 9, 11, purpose);
        return false;
    } catch (error) {
        return (error as { code?: string }).code === "E_REAUTH_REQUIRED";
    }
}

/**
 * Re-auth purposes (`docs/mcp.md` §7.3): an AI decision needs a proof minted for exactly that
 * decision, an AI proof never pays for a team or shop decision, and a proof without a purpose keeps
 * serving the existing consumers.
 */
test.group("staff auth / reauth purpose", (group) => {
    group.each.setup(async () => {
        await resetTeam();
    });

    test("purposes bind both ways", async ({ assert }) => {
        const plain = (await ReauthService.issue(9, 11)).token;
        assert.isTrue(await refused(plain, "ai.token"));

        const forToken = (await ReauthService.issue(9, 11, "ai.token")).token;
        assert.isTrue(await refused(forToken, null));
        const forTeam = (await ReauthService.issue(9, 11, "ai.token")).token;
        assert.isTrue(await refused(forTeam, "team"));
        const forOtherPlan = (await ReauthService.issue(9, 11, PLAN)).token;
        assert.isTrue(await refused(forOtherPlan, `ai.approve:mpl_${"b".repeat(22)}`));

        const exact = (await ReauthService.issue(9, 11, PLAN)).token;
        assert.isFalse(await refused(exact, PLAN));
        assert.isTrue(await refused(exact, PLAN), "a proof is single-use");

        const legacy = (await ReauthService.issue(9, 11)).token;
        assert.isFalse(await refused(legacy, "team"));
        const team = (await ReauthService.issue(9, 11, "team")).token;
        assert.isFalse(await refused(team, "team"));
    });

    test("the re-auth endpoint takes a valid purpose only, and an AI proof cannot transfer ownership", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@purpose.test", role: "owner" });
        const adminMember = await createMember({ email: "admin@purpose.test", role: "admin" });
        const bearer = await staffBearer(owner);

        const bad = await client.post(REAUTH).bearerToken(bearer).json({ password: "Passw0rd1!", purpose: "ai.everything" });
        bad.assertStatus(422);

        const issued = await client.post(REAUTH).bearerToken(bearer).json({ password: "Passw0rd1!", purpose: "ai.token" });
        issued.assertStatus(200);
        issued.assertAgainstApiSpec();
        const res = await client
            .post(TRANSFER)
            .bearerToken(bearer)
            .json({ member_id: Number(adminMember.id), reauth_token: issued.body().data.reauth_token });
        res.assertStatus(403);
        assert.equal(res.body().errors[0].code, "E_REAUTH_REQUIRED");
    });
});
