import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/**
 * Create a platform (control-plane) operator — the production-safe way to get the first console
 * login, since no seeder creates one outside development. The password is prompted (twice, hidden)
 * or, with `--generate`, generated and printed exactly once; either way it must pass
 * `operatorPasswordProblems` (12+ chars, mixed classes, no throwaways). There are no default
 * credentials.
 *
 * An existing email is an error unless `--reset` is passed, which rotates that operator's password
 * and revokes every console token it holds (name/role stay unless given).
 *
 *   node ace platform:operator:create --email=ops@example.com --name="Ops Lead"
 *   node ace platform:operator:create --email=ops@example.com --generate
 *   node ace platform:operator:create --email=ops@example.com --reset
 */
export default class PlatformOperatorCreate extends BaseCommand {
    static commandName = "platform:operator:create";
    static description = "Create a platform console operator (or --reset an existing one's password).";

    static options: CommandOptions = {
        startApp: true,
    };

    @flags.string({ description: "Operator email (unique, case-insensitive). Required." })
    declare email?: string;

    @flags.string({ description: "Display name. Default: the email's local part." })
    declare name?: string;

    @flags.string({ description: "Role: owner (default) or staff." })
    declare role?: string;

    @flags.boolean({ description: "Generate a strong password and print it once instead of prompting.", default: false })
    declare generate: boolean;

    @flags.boolean({ description: "Rotate the password of an existing operator (and revoke its tokens).", default: false })
    declare reset: boolean;

    async run() {
        const { default: vine } = await import("@vinejs/vine");
        const email = this.email?.trim().toLowerCase() ?? "";
        if (!email || !vine.helpers.isEmail(email)) {
            return this.fail("--email must be a valid email address");
        }
        if (this.role !== undefined && this.role !== "owner" && this.role !== "staff") {
            return this.fail("--role must be owner or staff");
        }

        const { default: db } = await import("@adonisjs/lucid/services/db");
        const admin = db.connection("postgres_admin");
        const existing = await admin.from("platform_users").where("email", email).first();
        if (existing && !this.reset) {
            return this.fail(`Operator ${email} already exists — pass --reset to rotate its password`);
        }
        if (!existing && this.reset) {
            return this.fail(`Operator ${email} does not exist — drop --reset to create it`);
        }
        if (existing?.deleted_at) {
            return this.fail(`Operator ${email} is deactivated — restore it from the console first`);
        }

        const password = await this.resolvePassword(email);
        if (password === null) return;

        const { default: hash } = await import("@adonisjs/core/services/hash");
        const { DateTime } = await import("luxon");
        const passwordHash = await hash.use("scrypt").make(password);
        const now = DateTime.utc().toSQL()!;

        if (existing) {
            await admin.transaction(async (trx) => {
                await trx
                    .from("platform_users")
                    .where("id", existing.id)
                    .update({
                        password_hash: passwordHash,
                        ...(this.name ? { name: this.name } : {}),
                        ...(this.role ? { role: this.role } : {}),
                        updated_at: now,
                    });
                await trx.from("platform_access_tokens").where("tokenable_id", existing.id).delete();
            });
            this.logger.success(`Operator #${existing.id} (${email}) password reset; existing console sessions revoked.`);
        } else {
            const rows = await admin
                .table("platform_users")
                .insert({
                    email,
                    password_hash: passwordHash,
                    name: this.name?.trim() || email.split("@")[0],
                    role: this.role ?? "owner",
                    created_at: now,
                    updated_at: now,
                })
                .returning(["id"]);
            this.logger.success(`Operator #${rows[0].id} (${email}) created.`);
        }
        if (this.generate) this.logger.info(`Password (shown once, store it now): ${password}`);
    }

    /** Generated (`--generate`) or prompted-twice password; `null` after reporting a rejection. */
    private async resolvePassword(email: string): Promise<string | null> {
        const { generateOperatorPassword, operatorPasswordProblems } =
            await import("#services/platform/operator_password_policy");
        if (this.generate) return generateOperatorPassword(email);

        const password = await this.prompt.secure("Password");
        const problems = operatorPasswordProblems(password, email);
        if (problems.length > 0) {
            this.fail(`Password rejected: ${problems.join("; ")}`);
            return null;
        }
        const confirmation = await this.prompt.secure("Confirm password");
        if (confirmation !== password) {
            this.fail("Passwords do not match");
            return null;
        }
        return password;
    }

    private fail(message: string): void {
        this.logger.error(message);
        this.exitCode = 1;
    }
}
