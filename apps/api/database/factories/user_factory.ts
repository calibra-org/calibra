import factory from "@adonisjs/lucid/factories";

import type { MemberRole } from "#authz/roles";
import User from "#models/user";
import { memberAccountId } from "#tests/helpers/members";
import { testTenantId } from "#tests/helpers/tenant";

let counter = 0;

/**
 * Turns the row being built into a staff membership: the email, phone and password merged onto it
 * move to a global account (found by email, else created), and the row keeps only the link.
 */
async function asMember(user: User, role: MemberRole): Promise<void> {
    user.accountId = await memberAccountId({
        email: user.email ?? null,
        phone: user.phone ?? null,
        password: typeof user.passwordHash === "string" ? user.passwordHash : null,
        displayName: user.displayName ?? null,
    });
    user.role = role;
    user.email = null;
    user.phone = null;
    user.passwordHash = null;
}

/**
 * Shoppers by default. The `owner`, `admin` and `staff` states build a membership linked to an
 * account instead (`docs/multi-workspace.md` §3.5: a staff row never carries credentials).
 */
export const UserFactory = factory
    .define(User, async () => {
        counter += 1;
        return {
            tenantId: await testTenantId(),
            email: `user_${Date.now()}_${counter}@example.test`,
            passwordHash: "Passw0rd!",
            locale: "fa" as const,
            role: "customer" as const,
        };
    })
    .state("owner", (user) => asMember(user, "owner"))
    .state("admin", (user) => asMember(user, "admin"))
    .state("staff", (user) => asMember(user, "staff"))
    .build();
