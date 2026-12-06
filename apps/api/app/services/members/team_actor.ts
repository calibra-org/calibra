import type { HttpContext } from "@adonisjs/core/http";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";

import type { MemberRole } from "#authz/roles";

/**
 * Who changes a shop's team (`docs/multi-workspace.md` §4.2):
 *
 * - `member`: a membership acting from the shop admin (`/admin/team/*`). Its authority is its role,
 *   re-read inside the shop's membership lock before anything is written, so a role that changed a
 *   moment earlier decides, not the one the request started with.
 * - `operator`: a console operator (`/platform/tenants/:id/members`). Owner-level authority in the
 *   shop, subject to the same invariants (the last owner stays).
 */
export type TeamActor = { kind: "member"; userId: number } | { kind: "operator"; platformUserId: number };

/**
 * One team write: the transaction it runs on (the admin request's RLS transaction, or a
 * `postgres_admin` one for the console and the tenant-less staff routes), the shop, the actor, and
 * the request for the audit row's IP and impersonation marker.
 */
export interface TeamScope {
    client: TransactionClientContract;
    tenantId: number;
    actor: TeamActor;
    ctx?: HttpContext;
}

/** The role `role` may hand out: owners grant any role, admins grant admin or staff, staff grant none. */
export function canGrant(granter: MemberRole | null, role: MemberRole): boolean {
    if (granter === "owner") return true;
    if (granter === "admin") return role !== "owner";
    return false;
}
