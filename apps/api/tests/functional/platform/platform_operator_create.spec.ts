import ace from "@adonisjs/core/services/ace";
import hash from "@adonisjs/core/services/hash";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import PlatformOperatorCreate from "#commands/platform_operator_create";
import { operatorPasswordProblems } from "#services/platform/operator_password_policy";

/**
 * `platform:operator:create` — the production path to the first console login. Covers create via
 * prompt and via `--generate`, weak-password refusal, the duplicate guard, and `--reset` rotating the
 * password + revoking the operator's console tokens.
 */
const EMAIL = "first.operator@example.com";
const STRONG = "Correct-Horse-Battery-9";

async function operator() {
    return db.connection("postgres_admin").from("platform_users").where("email", EMAIL).first();
}

async function create(args: string[], replies: string[] = []) {
    const command = await ace.create(PlatformOperatorCreate, args);
    const [password, confirmation] = replies;
    if (password !== undefined) command.prompt.trap("Password").replyWith(password);
    if (confirmation !== undefined) command.prompt.trap("Confirm password").replyWith(confirmation);
    await command.exec();
    return command;
}

test.group("platform:operator:create", (group) => {
    group.setup(() => {
        ace.ui.switchMode("raw");
        return () => ace.ui.switchMode("normal");
    });

    group.each.setup(async () => {
        await db.connection("postgres_admin").from("platform_users").where("email", EMAIL).delete();
    });

    test("creates an owner from a prompted password", async ({ assert }) => {
        const command = await create([`--email=${EMAIL}`, "--name=First Op"], [STRONG, STRONG]);
        command.assertSucceeded();

        const row = await operator();
        assert.equal(row.name, "First Op");
        assert.equal(row.role, "owner");
        assert.isTrue(await hash.use("scrypt").verify(row.password_hash, STRONG));
    });

    test("--generate prints a strong one-time password that verifies", async ({ assert }) => {
        const command = await create([`--email=${EMAIL}`, "--generate"]);
        command.assertSucceeded();

        const line = command.ui.logger.getLogs().find((log) => log.message.includes("shown once"));
        const password = line?.message.split(": ").pop() ?? "";
        assert.deepEqual(operatorPasswordProblems(password, EMAIL), []);
        assert.isTrue(await hash.use("scrypt").verify((await operator()).password_hash, password));
    });

    test("refuses weak passwords, including the dev seed's", async ({ assert }) => {
        for (const weak of ["Passw0rd1!", "short1A!", "alllowercaseletters", "first.operatorAb1!"]) {
            const command = await create([`--email=${EMAIL}`], [weak]);
            assert.equal(command.exitCode, 1, `"${weak}" should be rejected`);
        }
        assert.notExists(await operator());
    });

    test("refuses mismatched confirmation", async ({ assert }) => {
        const command = await create([`--email=${EMAIL}`], [STRONG, `${STRONG}x`]);
        assert.equal(command.exitCode, 1);
        assert.notExists(await operator());
    });

    test("errors on an existing email unless --reset", async ({ assert }) => {
        (await create([`--email=${EMAIL}`], [STRONG, STRONG])).assertSucceeded();
        const duplicate = await create([`--email=${EMAIL.toUpperCase()}`, "--generate"]);
        assert.equal(duplicate.exitCode, 1);
        assert.isTrue(await hash.use("scrypt").verify((await operator()).password_hash, STRONG));
    });

    test("--reset rotates the password and revokes console tokens", async ({ assert }) => {
        (await create([`--email=${EMAIL}`], [STRONG, STRONG])).assertSucceeded();
        const { default: PlatformUser } = await import("#models/platform_user");
        const user = await PlatformUser.findByOrFail("email", EMAIL);
        await PlatformUser.accessTokens.create(user);

        const next = "Another-Strong-Secret-42";
        (await create([`--email=${EMAIL}`, "--reset"], [next, next])).assertSucceeded();

        const row = await operator();
        assert.isTrue(await hash.use("scrypt").verify(row.password_hash, next));
        const tokens = await db.connection("postgres_admin").from("platform_access_tokens").where("tokenable_id", row.id);
        assert.lengthOf(tokens, 0);
    });

    test("--reset on an unknown email errors", async ({ assert }) => {
        const command = await create([`--email=${EMAIL}`, "--reset", "--generate"]);
        assert.equal(command.exitCode, 1);
        assert.notExists(await operator());
    });
});
