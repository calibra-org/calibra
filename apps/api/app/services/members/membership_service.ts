import type { QueryClientContract, TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import { atLeast, MEMBER_ROLES, type MemberRole, ROLE_RANK } from "#authz/roles";
import { TeamErrors } from "#exceptions/team_error";
import type { InvitationRevokeReason } from "#models/invitation";
import { invalidateAccountView } from "#services/accounts/account_profile_service";
import { recordAudit } from "#services/admin_audit_log_service";
import { revokeGrantsInTrx } from "#services/ai/grant_revocation";
import type { GrantRevokeReason } from "#services/ai/grant_types";
import { type RevokeReason, revokeUserSessionsInTrx } from "#services/composer/session_service";
import { lockTenantMemberships, ShopMembers } from "#services/members/shop_members";
import type { TeamActor, TeamScope } from "#services/members/team_actor";

type Id = bigint | number | string;

/** A live membership row as the team writes read it, inside the shop's membership lock. */
export interface LockedMember {
    id: number;
    accountId: number;
    role: MemberRole;
}

/** What a membership write answers: the row after the change, and whether anything changed. */
export interface MembershipChange {
    member: LockedMember;
    changed: boolean;
}

type SessionRevoker = (
    trx: TransactionClientContract,
    tenantId: number | bigint,
    userId: number | bigint,
    reason: RevokeReason,
) => Promise<unknown>;

let revoker: SessionRevoker = revokeUserSessionsInTrx;

type GrantRevoker = (
    trx: TransactionClientContract,
    tenantId: number | bigint,
    userId: number | bigint,
    reason: GrantRevokeReason,
) => Promise<unknown>;

let grantRevoker: GrantRevoker = revokeGrantsInTrx;

/**
 * Test seam: replaces the in-transaction AI grant revoke (`revokeGrantsInTrx`, `docs/mcp.md` §3.5), so
 * a spec can force it to fail and prove the membership change rolls back. Returns a restore function.
 */
export function setGrantRevoker(next: GrantRevoker | null): () => void {
    const previous = grantRevoker;
    grantRevoker = next ?? revokeGrantsInTrx;
    return () => {
        grantRevoker = previous;
    };
}

/**
 * Test seam: replaces the in-transaction editor revoke (`revokeUserSessionsInTrx`), so a spec can
 * force it to fail and prove the removal rolls back. Returns a restore function.
 */
export function setSessionRevoker(next: SessionRevoker | null): () => void {
    const previous = revoker;
    revoker = next ?? revokeUserSessionsInTrx;
    return () => {
        revoker = previous;
    };
}

function nowSql(): string {
    return DateTime.utc().toSQL()!;
}

/**
 * The live membership `userId` of the shop, locked `FOR UPDATE`, or `null`. Every write re-reads its
 * target (and a member actor) here, after {@link lockTenantMemberships}, so it decides on the
 * committed state of the moment, never on a row read before the lock.
 */
export async function lockedMember(client: QueryClientContract, tenantId: Id, userId: Id): Promise<LockedMember | null> {
    const row = (await client
        .from("users")
        .where("tenant_id", String(tenantId))
        .where("id", String(userId))
        .whereIn("role", MEMBER_ROLES as unknown as string[])
        .whereNull("deleted_at")
        .forUpdate()
        .select("id", "role", "account_id")
        .first()) as { id: number | string; role: string; account_id: number | string } | null;
    return row ? { id: Number(row.id), accountId: Number(row.account_id), role: row.role as MemberRole } : null;
}

/**
 * The actor's authority inside the lock: `owner` for an operator, the member's current role for a
 * member. A member that is no longer live has no authority (403 `E_ROLE_REQUIRED`).
 */
async function actorRole(scope: TeamScope): Promise<{ role: MemberRole; userId: number | null }> {
    if (scope.actor.kind === "operator") return { role: "owner", userId: null };
    const self = await lockedMember(scope.client, scope.tenantId, scope.actor.userId);
    if (!self) throw TeamErrors.roleRequired("admin");
    return { role: self.role, userId: self.id };
}

/** An admin never touches an owner row and never hands out the owner role (§4.2). */
function assertMayManage(actor: MemberRole, targetRole: MemberRole, nextRole?: MemberRole): void {
    if (!atLeast(actor, "admin")) throw TeamErrors.roleRequired("admin");
    if (actor !== "owner" && (targetRole === "owner" || nextRole === "owner")) throw TeamErrors.roleRequired("owner");
}

/** 409 `E_LAST_OWNER` when `ownerId` is the shop's only live owner (counted inside the lock). */
async function assertNotLastOwner(scope: TeamScope, ownerId: number): Promise<void> {
    const others = await ShopMembers.countOwners(scope.tenantId, { excludingUserId: ownerId, client: scope.client });
    if (others === 0) throw TeamErrors.lastOwner();
}

/**
 * Withdraws the pending invitations `inviterId` sent that its new role can no longer grant (all of
 * them once removed or demoted to staff, the owner invitations once demoted to admin), §3.5.1.
 * Accept re-checks the inviter anyway (§3.7); this keeps the team screen honest at once.
 */
async function withdrawInvitations(
    scope: TeamScope,
    inviterId: number,
    role: MemberRole | null,
    reason: Extract<InvitationRevokeReason, "inviter_removed" | "inviter_demoted">,
): Promise<number> {
    if (role === "owner") return 0;
    const query = scope.client
        .from("invitations")
        .where("tenant_id", String(scope.tenantId))
        .where("invited_by_user_id", String(inviterId))
        .whereNull("accepted_at")
        .whereNull("revoked_at");
    if (role === "admin") query.where("role", "owner");
    const now = nowSql();
    const affected = await query.update({ revoked_at: now, revoke_reason: reason, updated_at: now });
    return Number(Array.isArray(affected) ? affected.length : affected);
}

/** The audit row of a team write, on the write's own transaction (the actor and the operator, if any). */
async function audit(scope: TeamScope, action: string, entityId: number, payload: Record<string, unknown>): Promise<void> {
    const actor: TeamActor = scope.actor;
    await recordAudit({
        ctx: scope.ctx,
        actorUserId: actor.kind === "member" ? actor.userId : null,
        action,
        entityKind: "membership",
        entityId,
        payload: actor.kind === "operator" ? { ...payload, operator_id: actor.platformUserId } : payload,
        trx: scope.client,
        tenantId: scope.tenantId,
    });
}

/** A targeted membership update: carries `deleted_at IS NULL`, writes only `patch`, checks one row moved. */
async function updateLive(scope: TeamScope, userId: number, patch: Record<string, unknown>): Promise<void> {
    const affected = await scope.client
        .from("users")
        .where("tenant_id", String(scope.tenantId))
        .where("id", String(userId))
        .whereNull("deleted_at")
        .update({ ...patch, updated_at: nowSql() });
    if (Number(Array.isArray(affected) ? affected.length : affected) !== 1) throw TeamErrors.memberNotFound();
}

/** Busts the cached `GET /staff/me` of the accounts a write touched, once the write commits. */
function bustAfterCommit(scope: TeamScope, accountIds: number[]): void {
    scope.client.after("commit", () => invalidateAccountView(accountIds));
}

/**
 * Removes a membership in place (soft: `deleted_at`, the row keeps its role for history, §3.5.1):
 * revoke the member's editor sessions and AI connections on the same transaction (a failure aborts
 * the removal), mark the row removed, withdraw the invitations it sent.
 */
async function softRemove(scope: TeamScope, target: LockedMember, reason: "member_removed" | "member_left"): Promise<void> {
    await revoker(scope.client, scope.tenantId, target.id, "member_removed");
    await grantRevoker(scope.client, scope.tenantId, target.id, reason);
    await updateLive(scope, target.id, { deleted_at: nowSql() });
    await withdrawInvitations(scope, target.id, null, "inviter_removed");
    bustAfterCommit(scope, [target.accountId]);
}

/**
 * Every write to a shop's team (`docs/multi-workspace.md` §3.5.1, §3.6, §4.2): role changes,
 * removal, leaving, ownership transfer, and re-joining. Each runs on the caller's transaction, takes
 * the shop's membership lock (`lockTenantMemberships`), re-reads its target and a member actor
 * `FOR UPDATE`, and only then checks the rules:
 *
 * - **Owner** may set any role and remove anyone; **admin** manages admins and staff only (an owner
 *   row or the owner role → 403 `E_ROLE_REQUIRED` with `required: owner`).
 * - **Nobody changes their own role** (409 `E_CANNOT_CHANGE_OWN_ROLE`) except through a transfer,
 *   and nobody removes themselves (409 `E_CANNOT_REMOVE_SELF`: that is {@link leave}).
 * - **At least one live owner** remains (409 `E_LAST_OWNER`), counted inside the lock, so two
 *   concurrent demotions of the last two owners cannot both pass.
 * - **A same-role change is a no-op**: no write, no audit row (settle-then-persist, root AGENTS.md).
 *
 * Every query names the tenant, so the code is correct on the admin request's RLS transaction and on
 * a `postgres_admin` one (console). Each change writes one `admin_audit_log` row on the same
 * transaction and busts the affected accounts' cached shop list after commit.
 */
export const MembershipService = {
    /** Changes a member's role (admin ↔ staff, or any role by an owner). Demotion withdraws invitations the member can no longer grant, revokes its AI connections and, below admin, ends its editor sessions. */
    async changeRole(scope: TeamScope, targetId: number, role: MemberRole): Promise<MembershipChange> {
        await lockTenantMemberships(scope.client, scope.tenantId);
        const actor = await actorRole(scope);
        const target = await lockedMember(scope.client, scope.tenantId, targetId);
        if (!target) throw TeamErrors.memberNotFound();
        if (actor.userId !== null && actor.userId === target.id) throw TeamErrors.ownRole();
        assertMayManage(actor.role, target.role, role);
        if (target.role === role) return { member: target, changed: false };
        if (target.role === "owner") await assertNotLastOwner(scope, target.id);

        await updateLive(scope, target.id, { role });
        if (ROLE_RANK[role] < ROLE_RANK[target.role]) {
            await withdrawInvitations(scope, target.id, role, "inviter_demoted");
            if (!atLeast(role, "admin")) await revoker(scope.client, scope.tenantId, target.id, "role_changed");
            await grantRevoker(scope.client, scope.tenantId, target.id, "role_changed");
        }
        await audit(scope, "member.role_changed", target.id, { from: target.role, to: role, account_id: target.accountId });
        bustAfterCommit(scope, [target.accountId]);
        return { member: { ...target, role }, changed: true };
    },

    /** Removes another member (soft). The last owner stays; an admin cannot remove an owner. */
    async remove(scope: TeamScope, targetId: number): Promise<LockedMember> {
        await lockTenantMemberships(scope.client, scope.tenantId);
        const actor = await actorRole(scope);
        const target = await lockedMember(scope.client, scope.tenantId, targetId);
        if (!target) throw TeamErrors.memberNotFound();
        if (actor.userId !== null && actor.userId === target.id) throw TeamErrors.removeSelf();
        assertMayManage(actor.role, target.role);
        if (target.role === "owner") await assertNotLastOwner(scope, target.id);

        await softRemove(scope, target, "member_removed");
        await audit(scope, "member.removed", target.id, { role: target.role, account_id: target.accountId });
        return target;
    },

    /** The member leaves the shop (soft removal of its own row), unless it is the last owner. */
    async leave(scope: TeamScope & { actor: { kind: "member"; userId: number } }): Promise<LockedMember> {
        await lockTenantMemberships(scope.client, scope.tenantId);
        const self = await lockedMember(scope.client, scope.tenantId, scope.actor.userId);
        if (!self) throw TeamErrors.memberNotFound();
        if (self.role === "owner") await assertNotLastOwner(scope, self.id);

        await softRemove(scope, self, "member_left");
        await audit(scope, "member.left", self.id, { role: self.role, account_id: self.accountId });
        return self;
    },

    /**
     * Hands the shop to another member: target := owner, the acting owner := admin, in one locked
     * transaction (§4.2). The caller has already consumed a fresh `reauth_token`. The demoted owner's
     * pending owner invitations are withdrawn and its AI connections revoked (`role_changed`).
     */
    async transferOwnership(
        scope: TeamScope & { actor: { kind: "member"; userId: number } },
        targetId: number,
    ): Promise<{ from: LockedMember; to: LockedMember }> {
        await lockTenantMemberships(scope.client, scope.tenantId);
        const self = await lockedMember(scope.client, scope.tenantId, scope.actor.userId);
        if (!self || self.role !== "owner") throw TeamErrors.roleRequired("owner");
        if (targetId === self.id) throw TeamErrors.transferToSelf();
        const target = await lockedMember(scope.client, scope.tenantId, targetId);
        if (!target) throw TeamErrors.memberNotFound();

        if (target.role !== "owner") await updateLive(scope, target.id, { role: "owner" });
        await updateLive(scope, self.id, { role: "admin" });
        await withdrawInvitations(scope, self.id, "admin", "inviter_demoted");
        await grantRevoker(scope.client, scope.tenantId, self.id, "role_changed");
        await audit(scope, "member.ownership_transferred", target.id, {
            from_member_id: self.id,
            to_member_id: target.id,
            to_previous_role: target.role,
        });
        bustAfterCommit(scope, [self.accountId, target.accountId]);
        return { from: { ...self, role: "admin" }, to: { ...target, role: "owner" } };
    },

    /**
     * Adds `accountId` to the shop with `role`, or re-activates its removed row (one row per shop and
     * account forever, so old audit rows and the new ones share the membership id, §3.5.1). Called
     * inside the caller's lock (invitation accept, console attach). A live membership → 409
     * `E_ALREADY_MEMBER`. Returns the membership id.
     */
    async join(
        client: TransactionClientContract,
        input: {
            tenantId: number;
            accountId: number;
            role: MemberRole;
            invitedByUserId: number | null;
            displayName: string | null;
            locale: string;
        },
    ): Promise<{ id: number; reactivated: boolean }> {
        const existing = (await client
            .from("users")
            .where("tenant_id", String(input.tenantId))
            .where("account_id", String(input.accountId))
            .forUpdate()
            .select("id", "deleted_at")
            .first()) as { id: number | string; deleted_at: Date | string | null } | null;
        const now = nowSql();
        if (existing && existing.deleted_at === null) throw TeamErrors.alreadyMember();
        if (existing) {
            await client
                .from("users")
                .where("tenant_id", String(input.tenantId))
                .where("id", existing.id)
                .whereNotNull("deleted_at")
                .update({
                    deleted_at: null,
                    role: input.role,
                    invited_by_user_id: input.invitedByUserId,
                    updated_at: now,
                });
            return { id: Number(existing.id), reactivated: true };
        }
        const [row] = (await client
            .table("users")
            .insert({
                tenant_id: input.tenantId,
                account_id: input.accountId,
                role: input.role,
                display_name: input.displayName,
                locale: input.locale,
                invited_by_user_id: input.invitedByUserId,
                created_at: now,
                updated_at: now,
            })
            .returning(["id"])) as Array<{ id: number | string }>;
        return { id: Number(row.id), reactivated: false };
    },
};
