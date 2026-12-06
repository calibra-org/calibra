import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";
import type { QueryClientContract, TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import { MEMBER_ROLES, type MemberRole } from "#authz/roles";
import { PlatformError } from "#exceptions/platform_error";
import { TeamErrors } from "#exceptions/team_error";
import { invalidateAccountView } from "#services/accounts/account_profile_service";
import { recordAudit } from "#services/admin_audit_log_service";
import { InvitationService, type InvitationView } from "#services/members/invitation_service";
import { MembershipService } from "#services/members/membership_service";
import { lockTenantMemberships } from "#services/members/shop_members";
import type { TeamScope } from "#services/members/team_actor";
import { PlatformAudit } from "#services/platform/platform_audit";

function admin(): QueryClientContract {
    return db.connection("postgres_admin");
}

function iso(value: Date | string | null): string | null {
    if (value === null) return null;
    return (value instanceof Date ? DateTime.fromJSDate(value) : DateTime.fromISO(String(value))).toUTC().toISO();
}

/** `PlatformShopMember`: one live membership of a shop as the console's Members panel lists it. */
export interface PlatformShopMember {
    id: number;
    account_id: number;
    role: MemberRole;
    display_name: string | null;
    email: string | null;
    phone: string | null;
    email_verified: boolean;
    phone_verified: boolean;
    deactivated: boolean;
    last_login_at: string | null;
    joined_at: string;
}

interface MemberRow {
    id: number | string;
    account_id: number | string;
    role: string;
    display_name: string | null;
    email: string | null;
    phone: string | null;
    email_verified_at: Date | string | null;
    phone_verified_at: Date | string | null;
    deactivated_at: Date | string | null;
    last_login_at: Date | string | null;
    created_at: Date | string;
}

function toMember(row: MemberRow): PlatformShopMember {
    return {
        id: Number(row.id),
        account_id: Number(row.account_id),
        role: row.role as MemberRole,
        display_name: row.display_name,
        email: row.email,
        phone: row.phone,
        email_verified: row.email_verified_at !== null,
        phone_verified: row.phone_verified_at !== null,
        deactivated: row.deactivated_at !== null,
        last_login_at: iso(row.last_login_at),
        joined_at: iso(row.created_at)!,
    };
}

async function memberRows(client: QueryClientContract, tenantId: number, onlyId?: number): Promise<PlatformShopMember[]> {
    const query = client
        .from("users as u")
        .join("accounts as a", "a.id", "u.account_id")
        .where("u.tenant_id", String(tenantId))
        .whereIn("u.role", MEMBER_ROLES as unknown as string[])
        .whereNull("u.deleted_at")
        .orderByRaw("CASE u.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, u.id")
        .select(
            "u.id",
            "u.account_id",
            "u.role",
            client.raw("coalesce(nullif(trim(u.display_name), ''), a.display_name) as display_name"),
            "a.email",
            "a.phone",
            "a.email_verified_at",
            "a.phone_verified_at",
            "a.deactivated_at",
            "u.last_login_at",
            "u.created_at",
        );
    if (onlyId !== undefined) query.where("u.id", onlyId);
    return ((await query) as MemberRow[]).map(toMember);
}

/** 404 `E_TENANT_NOT_FOUND` unless the shop exists (archived shops stay manageable: their owners still read invoices). */
async function liveTenant(client: QueryClientContract, tenantId: number): Promise<void> {
    if (!Number.isSafeInteger(tenantId) || tenantId <= 0) throw new PlatformError(404, "E_TENANT_NOT_FOUND", "Tenant not found");
    const row = await client.from("tenants").where("id", tenantId).whereNull("deleted_at").select("id").first();
    if (!row) throw new PlatformError(404, "E_TENANT_NOT_FOUND", "Tenant not found");
}

function operatorScope(ctx: HttpContext, trx: TransactionClientContract, tenantId: number): TeamScope {
    return { client: trx, tenantId, actor: { kind: "operator", platformUserId: Number(ctx.platformUser!.id) }, ctx };
}

/**
 * A shop's team from the console (`docs/multi-workspace.md` §5.1, "Console → Shop → Members"). The
 * operator acts with owner authority through the same `MembershipService` / `InvitationService` the
 * shop admin uses, so the rules hold everywhere: at least one owner under the membership lock, soft
 * removal with editor sessions revoked in the same transaction, invitations hashed with one live per
 * email. Runs on `postgres_admin` with explicit tenant filters. Every write also leaves a platform
 * audit row; the shop's own audit log names the operator (`operator_id`).
 */
export const PlatformShopMembersService = {
    /** The shop's live members (owners first) and pending invitations. */
    async list(tenantId: number): Promise<{ members: PlatformShopMember[]; invitations: InvitationView[] }> {
        await liveTenant(admin(), tenantId);
        return {
            members: await memberRows(admin(), tenantId),
            invitations: await InvitationService.list(admin(), tenantId),
        };
    },

    /**
     * Adds a person. `attach`: the account whose email is **verified** joins at once (unverified match
     * → 409 `E_ACCOUNT_UNVERIFIED`, none → 404 `E_ACCOUNT_NOT_FOUND`, deactivated → 409
     * `E_ACCOUNT_DEACTIVATED`; a removed membership is restored); a pending invitation to the same email
     * is retired. `invite`: an invitation mail sent by the operator, accepted like any other.
     */
    async add(
        ctx: HttpContext,
        tenantId: number,
        input: { email: string; role: MemberRole; mode: "attach" | "invite" },
    ): Promise<{ member: PlatformShopMember | null; invitation: InvitationView | null }> {
        await liveTenant(admin(), tenantId);
        const email = input.email.trim().toLowerCase();
        if (input.mode === "invite") {
            const invitation = await admin().transaction(async (trx) => {
                const view = await InvitationService.invite(operatorScope(ctx, trx, tenantId), {
                    email,
                    role: input.role,
                    locale: ctx.i18n.locale,
                });
                await PlatformAudit.record(
                    ctx,
                    {
                        action: "tenant.member_invite",
                        entityKind: "tenant",
                        entityId: tenantId,
                        tenantId,
                        payload: { invitation_id: view.id, email, role: input.role },
                    },
                    trx,
                );
                return view;
            });
            return { member: null, invitation };
        }

        const account = (await admin()
            .from("accounts")
            .where("email", email)
            .select("id", "display_name", "locale", "email_verified_at", "deactivated_at")
            .first()) as {
            id: number | string;
            display_name: string | null;
            locale: string;
            email_verified_at: Date | null;
            deactivated_at: Date | null;
        } | null;
        if (!account) throw TeamErrors.accountNotFound();
        if (!account.email_verified_at) throw TeamErrors.accountUnverified();
        if (account.deactivated_at) throw TeamErrors.accountDeactivated();

        const memberId = await admin().transaction(async (trx) => {
            await lockTenantMemberships(trx, tenantId);
            const joined = await MembershipService.join(trx, {
                tenantId,
                accountId: Number(account.id),
                role: input.role,
                invitedByUserId: null,
                displayName: account.display_name,
                locale: account.locale,
            });
            const now = DateTime.utc().toJSDate();
            await trx
                .from("invitations")
                .where("tenant_id", String(tenantId))
                .where("email", email)
                .whereNull("accepted_at")
                .whereNull("revoked_at")
                .update({ revoked_at: now, revoke_reason: "member_exists", updated_at: now });
            await recordAudit({
                ctx,
                actorUserId: null,
                action: "member.added",
                entityKind: "membership",
                entityId: joined.id,
                payload: {
                    role: input.role,
                    account_id: Number(account.id),
                    reactivated: joined.reactivated,
                    operator_id: Number(ctx.platformUser!.id),
                },
                trx,
                tenantId,
            });
            await PlatformAudit.record(
                ctx,
                {
                    action: "tenant.member_add",
                    entityKind: "tenant",
                    entityId: tenantId,
                    tenantId,
                    payload: { user_id: joined.id, account_id: Number(account.id), role: input.role },
                },
                trx,
            );
            return joined.id;
        });
        await invalidateAccountView([account.id]);
        const [member] = await memberRows(admin(), tenantId, memberId);
        return { member, invitation: null };
    },

    /** Changes a member's role (owner authority). Same role → `changed: false`, nothing written. */
    async changeRole(
        ctx: HttpContext,
        tenantId: number,
        userId: number,
        role: MemberRole,
    ): Promise<{ member: PlatformShopMember; changed: boolean }> {
        await liveTenant(admin(), tenantId);
        const changed = await admin().transaction(async (trx) => {
            const result = await MembershipService.changeRole(operatorScope(ctx, trx, tenantId), userId, role);
            if (result.changed) {
                await PlatformAudit.record(
                    ctx,
                    {
                        action: "tenant.member_role",
                        entityKind: "tenant",
                        entityId: tenantId,
                        tenantId,
                        payload: { user_id: userId, role },
                    },
                    trx,
                );
            }
            return result.changed;
        });
        const [member] = await memberRows(admin(), tenantId, userId);
        return { member, changed };
    },

    /** Removes a member (soft); the last owner stays (409 `E_LAST_OWNER`). */
    async remove(ctx: HttpContext, tenantId: number, userId: number): Promise<void> {
        await liveTenant(admin(), tenantId);
        await admin().transaction(async (trx) => {
            const removed = await MembershipService.remove(operatorScope(ctx, trx, tenantId), userId);
            await PlatformAudit.record(
                ctx,
                {
                    action: "tenant.member_remove",
                    entityKind: "tenant",
                    entityId: tenantId,
                    tenantId,
                    payload: { user_id: removed.id, account_id: removed.accountId, role: removed.role },
                },
                trx,
            );
        });
    },

    /** Re-sends a pending invitation of the shop. */
    async resendInvitation(ctx: HttpContext, tenantId: number, invitationId: number): Promise<InvitationView> {
        await liveTenant(admin(), tenantId);
        return admin().transaction((trx) =>
            InvitationService.resend(operatorScope(ctx, trx, tenantId), invitationId, ctx.i18n.locale),
        );
    },

    /** Withdraws a pending invitation of the shop. */
    async revokeInvitation(ctx: HttpContext, tenantId: number, invitationId: number): Promise<void> {
        await liveTenant(admin(), tenantId);
        await admin().transaction((trx) => InvitationService.revoke(operatorScope(ctx, trx, tenantId), invitationId));
    },
};
