import hash from "@adonisjs/core/services/hash";
import { DateTime } from "luxon";

import { DevOnlySeeder } from "#database/seed_modules/dev/dev_only_seeder";

/** Known local control-plane login. Documented in `apps/api/AGENTS.md`; never valid in production. */
export const DEV_PLATFORM_OPERATOR = { email: "platform@calibra.dev", password: "Passw0rd1!" } as const;

/**
 * DEV seed — the platform operator with a known password (`platform@calibra.dev` / `Passw0rd1!`) so a
 * fresh spin can sign in to the console straight away. Production creates its first operator with
 * `node ace platform:operator:create` instead. Idempotent upsert on `email`; a re-seed keeps the
 * existing password hash.
 */
export default class PlatformOperatorSeeder extends DevOnlySeeder {
    async run() {
        const now = DateTime.utc().toSQL()!;
        const passwordHash = await hash.make(DEV_PLATFORM_OPERATOR.password);
        await this.client
            .table("platform_users")
            .insert({
                email: DEV_PLATFORM_OPERATOR.email,
                password_hash: passwordHash,
                name: "Platform Owner",
                role: "owner",
                created_at: now,
                updated_at: now,
            })
            .onConflict("email")
            .merge(["name", "role", "updated_at"]);
    }
}
