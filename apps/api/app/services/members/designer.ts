import { atLeast } from "#authz/roles";
import type User from "#models/user";
import { currentTrx } from "#services/tenant_context";

/**
 * Whether `user` may open and keep the storefront editor in shop `tenantId`
 * (`docs/multi-workspace.md` §5.1, `design.manage`): a live membership of that shop at `admin` or
 * above whose account is not deactivated. Read on the request transaction (the runtime role may
 * select `accounts.deactivated_at`).
 */
export async function isDesigner(user: User | null | undefined, tenantId: bigint): Promise<boolean> {
    if (!user || user.deletedAt || !atLeast(user.role, "admin") || BigInt(user.tenantId) !== tenantId) return false;
    if (user.accountId === null) return false;
    const account = (await currentTrx()
        .from("accounts")
        .where("id", String(user.accountId))
        .select("deactivated_at")
        .first()) as {
        deactivated_at: Date | null;
    } | null;
    return !!account && account.deactivated_at === null;
}
