import hash from "@adonisjs/core/services/hash";
import { test } from "@japa/runner";

import { setStaffSmsProvider } from "#services/accounts/staff_delivery";
import { generateTemporaryPassword } from "#services/accounts/temporary_password";
import { impersonationAbilities } from "#services/auth/impersonation";
import { createMember, staffBearer } from "#tests/helpers/members";
import { admin, operatorToken, provisionShop, resetPlatformFixtures, uid } from "#tests/helpers/platform";
import { clearSignupEnv, FakeSignupSms, setSignupEnv } from "#tests/helpers/signup";
import { captureStaffMessages } from "#tests/helpers/staff";

const REAUTH = "/api/v1/staff/auth/reauth";
const CODE = "/api/v1/staff/auth/reauth/code";
const CLOSE = "/api/v1/admin/shop/close";
const PASSWORD = "/api/v1/staff/me/password";
const EMAIL = "/api/v1/staff/me/email";

let phoneSeq = 0;

/** A fresh Iranian mobile no other spec account holds. */
function nextPhone(): string {
    phoneSeq += 1;
    return `0912777${String(phoneSeq).padStart(4, "0")}`;
}

/**
 * A `cp-` shop owned by an account shaped like a public phone signup that skipped the password: a
 * verified phone, no email, and a generated password nobody was shown.
 */
async function phoneOnlyShop(client: Parameters<typeof operatorToken>[0]) {
    const slug = uid();
    const shop = await provisionShop(client, await operatorToken(client), slug, { send_invite: false });
    const phone = nextPhone();
    const owner = await createMember({ phone, password: generateTemporaryPassword(), role: "owner", tenantId: shop.id });
    const account = await admin().from("accounts").where("id", Number(owner.accountId)).firstOrFail();
    if (account.email !== null || account.phone_verified_at === null) throw new Error("fixture is not a phone-only account");
    return { id: Number(shop.id), slug, owner, phone };
}

/**
 * The second re-auth proof (`docs/multi-workspace.md` §4.2, P3-team review notes): an owner who
 * signed up by phone never chose a password, so a code texted to the account's verified phone buys
 * the same single-use `rat_` token, and that token also sets a first password.
 */
test.group("staff auth / re-auth by SMS code", (group) => {
    group.each.setup(async () => {
        await resetPlatformFixtures();
        await admin().from("account_otp_codes").delete();
    });

    test("401 without a token; 403 for a console impersonation token", async ({ client, assert }) => {
        const shop = await phoneOnlyShop(client);
        (await client.post(CODE)).assertStatus(401);
        const impersonated = await client
            .post(CODE)
            .bearerToken(await staffBearer(shop.owner, impersonationAbilities(1, shop.id)));
        impersonated.assertStatus(403);
        assert.equal(impersonated.body().errors[0].code, "E_IMPERSONATION_SCOPE");
    });

    test("a phone-only owner closes their shop with a code to their phone", async ({ client, assert }) => {
        const capture = captureStaffMessages();
        try {
            const shop = await phoneOnlyShop(client);
            const bearer = await staffBearer(shop.owner);

            const byPassword = await client.post(REAUTH).bearerToken(bearer).json({ password: "Passw0rd1!" });
            byPassword.assertStatus(422);
            assert.equal(byPassword.body().errors[0].code, "E_REAUTH_FAILED");

            const sent = await client.post(CODE).bearerToken(bearer);
            sent.assertStatus(202);
            sent.assertAgainstApiSpec();
            assert.equal(sent.body().data.expires_in, 300);
            assert.notInclude(sent.body().data.destination, shop.phone);
            const code = capture.lastCode(shop.phone);

            const wrong = await client
                .post(REAUTH)
                .bearerToken(bearer)
                .json({ code: code === "000000" ? "111111" : "000000" });
            wrong.assertStatus(422);
            assert.equal(wrong.body().errors[0].code, "E_REAUTH_CODE_INVALID");

            const proof = await client.post(REAUTH).bearerToken(bearer).json({ code });
            proof.assertStatus(200);
            proof.assertAgainstApiSpec();
            assert.match(proof.body().data.reauth_token, /^rat_/);

            const reused = await client.post(REAUTH).bearerToken(bearer).json({ code });
            reused.assertStatus(422);
            assert.equal(reused.body().errors[0].code, "E_REAUTH_CODE_INVALID");

            const closed = await client
                .post(CLOSE)
                .header("X-Raayti-Tenant", shop.slug)
                .bearerToken(bearer)
                .json({ confirm_slug: shop.slug, reauth_token: proof.body().data.reauth_token });
            closed.assertStatus(200);
            assert.equal((await admin().from("tenants").where("id", shop.id).firstOrFail()).status, "archived");
        } finally {
            capture.restore();
        }
    });

    test("a re-auth code is not a login code, and a login code is not a re-auth proof", async ({ client, assert }) => {
        const capture = captureStaffMessages();
        try {
            const shop = await phoneOnlyShop(client);
            const bearer = await staffBearer(shop.owner);

            (await client.post(CODE).bearerToken(bearer)).assertStatus(202);
            const reauthCode = capture.lastCode(shop.phone);
            const login = await client.post("/api/v1/staff/auth/otp/verify").json({ phone: shop.phone, code: reauthCode });
            login.assertStatus(422);

            (await client.post("/api/v1/staff/auth/otp/request").json({ phone: shop.phone })).assertStatus(202);
            await new Promise((resolve) => setTimeout(resolve, 50));
            const loginCode = capture.lastCode(shop.phone);
            const proof = await client.post(REAUTH).bearerToken(bearer).json({ code: loginCode });
            proof.assertStatus(422);
            assert.equal(proof.body().errors[0].code, "E_REAUTH_CODE_INVALID");
        } finally {
            capture.restore();
        }
    });

    test("an account without a verified phone is told to use its password", async ({ client, assert }) => {
        const member = await createMember({ email: `nophone-${uid()}@reauth.test` });
        const bearer = await staffBearer(member);

        const sent = await client.post(CODE).bearerToken(bearer);
        sent.assertStatus(422);
        assert.equal(sent.body().errors[0].code, "E_REAUTH_PHONE_REQUIRED");

        const byCode = await client.post(REAUTH).bearerToken(bearer).json({ code: "123456" });
        byCode.assertStatus(422);
        assert.equal(byCode.body().errors[0].code, "E_REAUTH_CODE_INVALID");

        (await client.post(REAUTH).bearerToken(bearer).json({})).assertStatus(422);
        (await client.post(REAUTH).bearerToken(bearer).json({ password: "Passw0rd1!" })).assertStatus(200);
    });

    test("a phone-only owner sets a first password with the proof; the proof is single use", async ({ client, assert }) => {
        const capture = captureStaffMessages();
        try {
            const shop = await phoneOnlyShop(client);
            const bearer = await staffBearer(shop.owner);

            const noProof = await client
                .post(PASSWORD)
                .bearerToken(bearer)
                .json({ password: "MyOwnPass1", password_confirmation: "MyOwnPass1" });
            noProof.assertStatus(422);

            const foreign = await client
                .post(PASSWORD)
                .bearerToken(bearer)
                .json({ reauth_token: "rat_not-a-real-proof", password: "MyOwnPass1", password_confirmation: "MyOwnPass1" });
            foreign.assertStatus(403);
            assert.equal(foreign.body().errors[0].code, "E_REAUTH_REQUIRED");

            (await client.post(CODE).bearerToken(bearer)).assertStatus(202);
            const proof = await client
                .post(REAUTH)
                .bearerToken(bearer)
                .json({ code: capture.lastCode(shop.phone) });
            proof.assertStatus(200);
            const token = proof.body().data.reauth_token as string;

            const set = await client
                .post(PASSWORD)
                .bearerToken(bearer)
                .json({ reauth_token: token, password: "MyOwnPass1", password_confirmation: "MyOwnPass1" });
            set.assertStatus(200);
            set.assertAgainstApiSpec();
            const account = await admin().from("accounts").where("id", Number(shop.owner.accountId)).firstOrFail();
            assert.isTrue(await hash.use("scrypt").verify(account.password_hash, "MyOwnPass1"));

            const again = await client
                .post(PASSWORD)
                .bearerToken(bearer)
                .json({ reauth_token: token, password: "OtherPass22", password_confirmation: "OtherPass22" });
            again.assertStatus(403);
            assert.equal(again.body().errors[0].code, "E_REAUTH_REQUIRED");

            (await client.post(REAUTH).bearerToken(bearer).json({ password: "MyOwnPass1" })).assertStatus(200);
        } finally {
            capture.restore();
        }
    });

    test("on staging a test phone proves itself with its fixed code, even when no text can go out", async ({
        client,
        assert,
        cleanup,
    }) => {
        const restoreSms = setStaffSmsProvider(new FakeSignupSms("log"));
        cleanup(() => {
            restoreSms();
            clearSignupEnv();
        });
        const shop = await phoneOnlyShop(client);
        const bearer = await staffBearer(shop.owner);
        const refused = await client.post(CODE).bearerToken(bearer);
        refused.assertStatus(503);
        assert.equal(refused.body().errors[0].code, "E_REAUTH_CODE_UNAVAILABLE");

        setSignupEnv({ RAAYTI_ENV: "staging", SIGNUP_TEST_PHONES: `${shop.phone}:22222` });
        (await client.post(CODE).bearerToken(bearer)).assertStatus(202);
        (await client.post(REAUTH).bearerToken(bearer).json({ code: "022222" })).assertStatus(200);
    });

    test("a phone-only owner adds a first email with the proof instead of a password", async ({ client, assert, cleanup }) => {
        const capture = captureStaffMessages();
        cleanup(() => capture.restore());
        const shop = await phoneOnlyShop(client);
        const bearer = await staffBearer(shop.owner);
        const prove = async () => {
            const proof = await client
                .post(REAUTH)
                .bearerToken(bearer)
                .json({ code: capture.lastCode(shop.phone) });
            proof.assertStatus(200);
            return proof.body().data.reauth_token as string;
        };
        const email = `first-${uid()}@reauth.test`;

        (await client.post(EMAIL).bearerToken(bearer).json({ email })).assertStatus(422);

        (await client.post(CODE).bearerToken(bearer)).assertStatus(202);
        const token = await prove();
        const asked = await client.post(EMAIL).bearerToken(bearer).json({ email, reauth_token: token });
        asked.assertStatus(202);
        asked.assertAgainstApiSpec();
        const spent = await client.post(EMAIL).bearerToken(bearer).json({ email, reauth_token: token });
        spent.assertStatus(403);

        const confirmed = await client
            .post(`${EMAIL}/confirm`)
            .bearerToken(bearer)
            .json({ email, code: capture.lastCode(email) });
        confirmed.assertStatus(200);
        assert.isTrue(confirmed.body().data.email_verified);

        (await client.post(CODE).bearerToken(bearer)).assertStatus(202);
        const second = await prove();
        const unchanged = await client.post(EMAIL).bearerToken(bearer).json({ email, reauth_token: second });
        unchanged.assertStatus(422);
        assert.equal(unchanged.body().errors[0].code, "E_CONTACT_UNCHANGED");
        const next = await client
            .post(EMAIL)
            .bearerToken(bearer)
            .json({ email: `next-${email}`, reauth_token: second });
        next.assertStatus(202);
    });

    test("another session's proof does not change this one's email", async ({ client, assert, cleanup }) => {
        const capture = captureStaffMessages();
        cleanup(() => capture.restore());
        const shop = await phoneOnlyShop(client);
        const first = await staffBearer(shop.owner);
        (await client.post(CODE).bearerToken(first)).assertStatus(202);
        const proof = await client
            .post(REAUTH)
            .bearerToken(first)
            .json({ code: capture.lastCode(shop.phone) });
        const res = await client
            .post(EMAIL)
            .bearerToken(await staffBearer(shop.owner))
            .json({ email: `x-${uid()}@reauth.test`, reauth_token: proof.body().data.reauth_token });
        res.assertStatus(403);
        assert.equal(res.body().errors[0].code, "E_REAUTH_REQUIRED");
    });
});
