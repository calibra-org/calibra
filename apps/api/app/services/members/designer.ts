import { atLeast } from "#authz/roles";
import type User from "#models/user";
import { isAccountActive } from "#services/members/account_status";

/**
 * Whether `user` may open and keep the storefront editor in shop `tenantId`
 * (`docs/multi-workspace.md` §5.1, `design.manage`): a live membership of that shop at `admin` or
 * above whose account is not deactivated ({@link isAccountActive}).
 */
export async function isDesigner(user: User | null | undefined, tenantId: bigint): Promise<boolean> {
    if (!user || user.deletedAt || !atLeast(user.role, "admin") || BigInt(user.tenantId) !== tenantId) return false;
    return isAccountActive(user.accountId);
}
