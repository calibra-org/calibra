import logger from "@adonisjs/core/services/logger";
import db from "@adonisjs/lucid/services/db";
import type { QueryClientContract, TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";
import { createHash, randomBytes } from "node:crypto";

import { MEMBER_ROLES, type MemberRole } from "#authz/roles";
import { TeamErrors } from "#exceptions/team_error";
import Account from "#models/account";
import { DEFAULT_INVITATION_TTL_HOURS, type InvitationRevokeReason } from "#models/invitation";
import { invalidateAccountView } from "#services/accounts/account_profile_service";
import { deliverStaffMessage } from "#services/accounts/staff_delivery";
import { shopLogos } from "#services/accounts/staff_me";
import { recordAudit } from "#services/admin_audit_log_service";
import { MembershipService } from "#services/members/membership_service";
import { lockTenantMemberships } from "#services/members/shop_members";
import { canGrant, type TeamScope } from "#services/members/team_actor";
import { maskRecipient } from "#services/messaging/phone";
import { adminOrigin } from "#services/platform/admin_url";
import env from "#start/env";

type Id = bigint | number | string;

/** The raw invitation row the service works with. */
interface InvitationRow {
    id: number | string;
    tenant_id: number | string;
    email: string;
    role: string;
    invited_by_user_id: number | string | null;
    invited_by_platform_user_id: number | string | null;
    accepted_at: Date | string | null;
    revoked_at: Date | string | null;
    expires_at: Date | string;
    last_sent_at: Date | string;
    send_count: number;
    created_at: Date | string;
}

/** An invitation as the shop's team screen and the console list it (never the token or its hash). */
export interface InvitationView {
    id: number;
    email: string;
    role: MemberRole;
    status: "pending" | "expired";
    expires_at: string;
    last_sent_at: string;
    send_count: number;
    invited_by: { kind: "member"; id: number; name: string | null } | { kind: "operator"; id: number | null } | null;
    created_at: string;
}

/** What `POST /staff/invitations/lookup` answers for a live token. */
export interface InvitationLookup {
    status: "pending";
    shop: { name: string; logo: string | null };
    inviter: string | null;
    email: string;
    role: MemberRole;
    expires_at: string;
    account_exists: boolean;
}

/** What an accepted invitation hands back: the shop the person just joined and the membership. */
export interface AcceptedInvitation {
    shop: { id: number; slug: string; name: string };
    membership_id: number;
    role: MemberRole;
}

/** One pending invitation addressed to the signed-in account (the shops picker). */
export interface PendingInvitation {
    id: number;
    shop: { id: number; name: string; logo: string | null };
    role: MemberRole;
    inviter: string | null;
    expires_at: string;
}

const UNIQUE_LIVE = "invitations_one_live";

function admin(): QueryClientContract {
    return db.connection("postgres_admin");
}

function nowSql(): string {
    return DateTime.utc().toSQL()!;
}

function iso(value: Date | string): string {
    return (value instanceof Date ? DateTime.fromJSDate(value) : DateTime.fromISO(String(value))).toUTC().toISO()!;
}

function asDate(value: Date | string): Date {
    return value instanceof Date ? value : new Date(value);
}

/** sha256 hex of an invitation token: the only form the database holds. */
export function invitationTokenHash(token: string): string {
    return createHash("sha256").update(token, "utf8").digest("hex");
}

/** A fresh invitation token (32 random bytes, base64url, 43 characters). Goes only into the mail. */
function mintToken(): string {
    return randomBytes(32).toString("base64url");
}

/** `INVITATION_TTL_HOURS` (default 168 = seven days). */
export function invitationTtlHours(): number {
    const configured = Number(env.get("INVITATION_TTL_HOURS"));
    return Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_INVITATION_TTL_HOURS;
}

/** The accept link on the one admin origin (`docs/multi-workspace.md` §5.2.6). */
export function invitationUrl(token: string): string {
    return `${adminOrigin()}/invite/${token}`;
}

function lowerEmail(raw: string): string {
    return raw.trim().toLowerCase();
}

function isRedeemable(row: InvitationRow, now = new Date()): boolean {
    return row.accepted_at === null && row.revoked_at === null && asDate(row.expires_at) > now;
}

/** 23505 on `invitations_one_live`: a concurrent invite to the same email won the slot. */
function isLiveSlotViolation(error: unknown): boolean {
    const pg = error as { code?: string; constraint?: string } | null;
    return pg?.code === "23505" && pg.constraint === UNIQUE_LIVE;
}

async function retire(client: QueryClientContract, id: Id, reason: InvitationRevokeReason): Promise<void> {
    const now = nowSql();
    await client
        .from("invitations")
        .where("id", String(id))
        .whereNull("accepted_at")
        .whereNull("revoked_at")
        .update({ revoked_at: now, revoke_reason: reason, updated_at: now });
}

/** The actor's role for granting: owner for an operator, the member's live role (or `null`). */
async function granterRole(scope: TeamScope): Promise<MemberRole | null> {
    if (scope.actor.kind === "operator") return "owner";
    const row = (await scope.client
        .from("users")
        .where("tenant_id", String(scope.tenantId))
        .where("id", String(scope.actor.userId))
        .whereIn("role", MEMBER_ROLES as unknown as string[])
        .whereNull("deleted_at")
        .select("role")
        .first()) as { role: string } | null;
    return (row?.role as MemberRole | undefined) ?? null;
}

async function assertMayGrant(scope: TeamScope, role: MemberRole): Promise<MemberRole> {
    const granter = await granterRole(scope);
    if (!canGrant(granter, role)) throw TeamErrors.roleRequired(role === "owner" ? "owner" : "admin");
    return granter as MemberRole;
}

/** The shop's name and slug, read on `client` with an explicit id. */
async function shopOf(
    client: QueryClientContract,
    tenantId: Id,
): Promise<{ id: number; slug: string; name: string; status: string }> {
    const row = (await client
        .from("tenants")
        .where("id", String(tenantId))
        .whereNull("deleted_at")
        .select("id", "slug", "name", "status")
        .first()) as { id: number | string; slug: string; name: string; status: string } | null;
    if (!row) throw TeamErrors.invitationNotFound();
    return { id: Number(row.id), slug: String(row.slug), name: row.name, status: row.status };
}

/** How an inviting member is named in the mail and the accept page. */
async function inviterName(
    client: QueryClientContract,
    row: Pick<InvitationRow, "tenant_id" | "invited_by_user_id">,
): Promise<string | null> {
    if (row.invited_by_user_id === null) return null;
    const found = (await client
        .from("users as u")
        .leftJoin("accounts as a", "a.id", "u.account_id")
        .where("u.tenant_id", String(row.tenant_id))
        .where("u.id", String(row.invited_by_user_id))
        .select(client.raw("coalesce(nullif(trim(u.display_name), ''), nullif(trim(a.display_name), ''), a.email) as label"))
        .first()) as { label: string | null } | null;
    return found?.label ?? null;
}

/**
 * Whether the inviter of a member-sent invitation may still grant its role (§3.7): a live member
 * whose current role can grant it. Operator invitations are exempt. `null` when it still may, else
 * the revoke reason.
 */
async function inviterRefusal(
    client: QueryClientContract,
    row: InvitationRow,
): Promise<Extract<InvitationRevokeReason, "inviter_removed" | "inviter_demoted"> | null> {
    if (row.invited_by_user_id === null) return null;
    const inviter = (await client
        .from("users")
        .where("tenant_id", String(row.tenant_id))
        .where("id", String(row.invited_by_user_id))
        .select("role", "deleted_at")
        .first()) as { role: string; deleted_at: Date | string | null } | null;
    if (!inviter || inviter.deleted_at !== null || !MEMBER_ROLES.includes(inviter.role as MemberRole)) return "inviter_removed";
    return canGrant(inviter.role as MemberRole, row.role as MemberRole) ? null : "inviter_demoted";
}

function toView(row: InvitationRow, inviterLabel: string | null): InvitationView {
    let invitedBy: InvitationView["invited_by"] = null;
    if (row.invited_by_user_id !== null) {
        invitedBy = { kind: "member", id: Number(row.invited_by_user_id), name: inviterLabel };
    } else if (row.invited_by_platform_user_id !== null) {
        invitedBy = { kind: "operator", id: Number(row.invited_by_platform_user_id) };
    }
    return {
        id: Number(row.id),
        email: row.email,
        role: row.role as MemberRole,
        status: asDate(row.expires_at) > new Date() ? "pending" : "expired",
        expires_at: iso(row.expires_at),
        last_sent_at: iso(row.last_sent_at),
        send_count: Number(row.send_count),
        invited_by: invitedBy,
        created_at: iso(row.created_at),
    };
}

const COLUMNS = [
    "id",
    "tenant_id",
    "email",
    "role",
    "invited_by_user_id",
    "invited_by_platform_user_id",
    "accepted_at",
    "revoked_at",
    "expires_at",
    "last_sent_at",
    "send_count",
    "created_at",
];

/**
 * Takes `email` away from another account that holds it **unverified** (the invitation token proved
 * the mailbox, so a squatted, unproven email never blocks the real invitee, §5.1). An account left
 * with no handle is deactivated and signed out. Answers `verified` when a verified holder owns it.
 */
async function claimEmail(
    trx: TransactionClientContract,
    email: string,
    exceptAccountId: number | null,
): Promise<"free" | "verified" | "claimed"> {
    const query = trx.from("accounts").where("email", email).forUpdate().select("id", "phone", "email_verified_at");
    if (exceptAccountId !== null) query.whereNot("id", String(exceptAccountId));
    const holder = (await query.first()) as { id: number | string; phone: string | null; email_verified_at: Date | null } | null;
    if (!holder) return "free";
    if (holder.email_verified_at !== null) return "verified";
    const orphaned = holder.phone === null;
    const now = DateTime.utc().toJSDate();
    await trx
        .from("accounts")
        .where("id", String(holder.id))
        .update({ email: null, ...(orphaned ? { deactivated_at: now } : {}), updated_at: now });
    await trx.from("password_reset_tokens").where("account_id", String(holder.id)).whereNull("used_at").update({ used_at: now });
    if (orphaned) await trx.from("account_access_tokens").where("tokenable_id", String(holder.id)).delete();
    logger.warn(
        { accountId: Number(holder.id), email: maskRecipient(email), deactivated: orphaned },
        "invitation took an unverified email from an account",
    );
    trx.after("commit", () => invalidateAccountView([holder.id]));
    return "claimed";
}

type Redeem = { kind: "ok"; result: AcceptedInvitation } | { kind: "refused"; error: Error };

/**
 * The redeem transaction's state machine (stridge `service.invitation.go`), run after the shop lock
 * and `SELECT … FOR UPDATE` on the invitation: revoked → 404, accepted → 409, expired → 410 (the
 * row is retired and that retirement commits), an inviter who may no longer grant the role → the
 * invitation is revoked and 404. Answers the locked row, or the refusal to throw after commit.
 */
async function lockForRedeem(
    trx: TransactionClientContract,
    find: (query: ReturnType<TransactionClientContract["from"]>) => void,
): Promise<{ row: InvitationRow } | { refused: Error; commit: boolean }> {
    const probe = trx.from("invitations").select("id", "tenant_id");
    find(probe);
    const located = (await probe.first()) as { id: number | string; tenant_id: number | string } | null;
    if (!located) return { refused: TeamErrors.invitationNotFound(), commit: false };
    await lockTenantMemberships(trx, located.tenant_id);
    const row = (await trx.from("invitations").where("id", located.id).forUpdate().select(COLUMNS).first()) as InvitationRow;
    if (row.revoked_at !== null) return { refused: TeamErrors.invitationNotFound(), commit: false };
    if (row.accepted_at !== null) return { refused: TeamErrors.invitationAccepted(), commit: false };
    if (asDate(row.expires_at) <= new Date()) {
        await retire(trx, row.id, "expired");
        return { refused: TeamErrors.invitationExpired(), commit: true };
    }
    const shop = (await trx.from("tenants").where("id", row.tenant_id).select("status", "deleted_at").first()) as {
        status: string;
        deleted_at: Date | null;
    } | null;
    if (!shop || shop.deleted_at !== null || shop.status === "archived") {
        return { refused: TeamErrors.invitationNotFound(), commit: false };
    }
    const refusal = await inviterRefusal(trx, row);
    if (refusal) {
        await retire(trx, row.id, refusal);
        return { refused: TeamErrors.invitationNotFound(), commit: true };
    }
    return { row };
}

/**
 * Makes `account` a member through a locked, redeemable invitation: a live membership retires the
 * invitation (`member_exists`) and answers 409 `E_ALREADY_MEMBER`; a removed one is re-activated with
 * the invitation's role. Stamps `accepted_at` / `accepted_by_account_id` and writes the audit row.
 */
async function redeem(
    trx: TransactionClientContract,
    row: InvitationRow,
    account: { id: number; displayName: string | null; locale: string },
): Promise<Redeem> {
    const tenantId = Number(row.tenant_id);
    let joined: { id: number; reactivated: boolean };
    try {
        joined = await MembershipService.join(trx, {
            tenantId,
            accountId: account.id,
            role: row.role as MemberRole,
            invitedByUserId: row.invited_by_user_id === null ? null : Number(row.invited_by_user_id),
            displayName: account.displayName,
            locale: account.locale,
        });
    } catch (error) {
        if ((error as { code?: string }).code !== "E_ALREADY_MEMBER") throw error;
        await retire(trx, row.id, "member_exists");
        return { kind: "refused", error: TeamErrors.alreadyMember() };
    }
    const now = nowSql();
    await trx
        .from("invitations")
        .where("id", row.id)
        .update({ accepted_at: now, accepted_by_account_id: account.id, updated_at: now });
    await recordAudit({
        actorUserId: joined.id,
        action: "invitation.accepted",
        entityKind: "invitation",
        entityId: Number(row.id),
        payload: { role: row.role, membership_id: joined.id, reactivated: joined.reactivated },
        trx,
        tenantId,
    });
    const shop = await shopOf(trx, tenantId);
    trx.after("commit", () => invalidateAccountView([account.id]));
    return {
        kind: "ok",
        result: {
            shop: { id: shop.id, slug: shop.slug, name: shop.name },
            membership_id: joined.id,
            role: row.role as MemberRole,
        },
    };
}

/** Runs a redeem transaction whose refusals may need to commit first (a retired row), then throws them. */
async function runRedeem(work: (trx: TransactionClientContract) => Promise<Redeem | { refused: Error; commit: boolean }>) {
    let refusal: Error | null = null;
    const outcome = await db.connection("postgres_admin").transaction(async (trx) => {
        const answer = await work(trx);
        if ("refused" in answer) {
            if (!answer.commit) throw answer.refused;
            refusal = answer.refused;
            return null;
        }
        if (answer.kind === "refused") {
            refusal = answer.error;
            return null;
        }
        return answer.result;
    });
    if (refusal) throw refusal;
    return outcome as AcceptedInvitation;
}

/** The account's email decision for an accept (§5.1): match, attach to a phone-only account, or mismatch. */
async function settleEmail(trx: TransactionClientContract, account: Account, invited: string): Promise<void> {
    const current = account.email ? lowerEmail(String(account.email)) : null;
    const now = DateTime.utc().toJSDate();
    if (current === invited) {
        if (!account.emailVerifiedAt) {
            await trx.from("accounts").where("id", String(account.id)).update({ email_verified_at: now, updated_at: now });
        }
        return;
    }
    if (current !== null) throw TeamErrors.emailMismatch();
    if ((await claimEmail(trx, invited, Number(account.id))) === "verified") throw TeamErrors.emailMismatch();
    await trx
        .from("accounts")
        .where("id", String(account.id))
        .update({ email: invited, email_verified_at: now, updated_at: now });
}

/**
 * Team invitations (`docs/multi-workspace.md` §3.7, §5.1). A shop's admins (and console operators)
 * invite by email; the token (32 random bytes) goes only into the mail and the database keeps its
 * sha256; one live invitation per email per shop; seven days by default (`INVITATION_TTL_HOURS`).
 *
 * The team side (`invite`, `resend`, `revoke`, `list`) runs on the caller's transaction (the admin
 * request's RLS one, or a `postgres_admin` one for the console). The person's side (`lookup`,
 * `accept`, `acceptById`, `registerAndAccept`, `decline`, `pendingFor`) is tenant-less and runs on
 * `postgres_admin` with explicit filters. Every accept takes the shop's membership lock and
 * `SELECT … FOR UPDATE` on the invitation, re-checks the inviter's authority and the membership
 * inside the transaction, so two concurrent accepts give one 200 and one 409.
 */
export const InvitationService = {
    /**
     * Invites `email` as `role`. Needs a granter that may hand out the role (owners any, admins admin
     * or staff). A live member with that email → 409 `E_ALREADY_MEMBER`; a redeemable pending
     * invitation → 409 `E_INVITATION_PENDING`; a lapsed one is revoked in the same transaction. The
     * mail goes after commit; a send failure is logged and the team screen offers resend.
     */
    async invite(scope: TeamScope, input: { email: string; role: MemberRole; locale?: string }): Promise<InvitationView> {
        const email = lowerEmail(input.email);
        const role = input.role;
        if (scope.actor.kind === "member") await assertMayGrant(scope, role);

        const member = await scope.client
            .from("users as u")
            .join("accounts as a", "a.id", "u.account_id")
            .where("u.tenant_id", String(scope.tenantId))
            .whereIn("u.role", MEMBER_ROLES as unknown as string[])
            .whereNull("u.deleted_at")
            .where("a.email", email)
            .select("u.id")
            .first();
        if (member) throw TeamErrors.alreadyMember();

        const pending = (await scope.client
            .from("invitations")
            .where("tenant_id", String(scope.tenantId))
            .where("email", email)
            .whereNull("accepted_at")
            .whereNull("revoked_at")
            .forUpdate()
            .select(COLUMNS)
            .first()) as InvitationRow | null;
        if (pending && isRedeemable(pending)) throw TeamErrors.invitationPending(Number(pending.id));
        if (pending) await retire(scope.client, pending.id, "expired");

        const token = mintToken();
        const now = DateTime.utc();
        const expiresAt = now.plus({ hours: invitationTtlHours() });
        let row: InvitationRow;
        try {
            [row] = (await scope.client
                .table("invitations")
                .insert({
                    tenant_id: scope.tenantId,
                    email,
                    role,
                    token_hash: invitationTokenHash(token),
                    invited_by_user_id: scope.actor.kind === "member" ? scope.actor.userId : null,
                    invited_by_platform_user_id: scope.actor.kind === "operator" ? scope.actor.platformUserId : null,
                    expires_at: expiresAt.toJSDate(),
                    last_sent_at: now.toJSDate(),
                    send_count: 1,
                    created_at: now.toJSDate(),
                    updated_at: now.toJSDate(),
                })
                .returning(COLUMNS)) as InvitationRow[];
        } catch (error) {
            if (isLiveSlotViolation(error)) throw TeamErrors.invitationPending();
            throw error;
        }

        await recordAudit({
            ctx: scope.ctx,
            actorUserId: scope.actor.kind === "member" ? scope.actor.userId : null,
            action: "invitation.created",
            entityKind: "invitation",
            entityId: Number(row.id),
            payload: {
                email,
                role,
                ...(scope.actor.kind === "operator" ? { operator_id: scope.actor.platformUserId } : {}),
            },
            trx: scope.client,
            tenantId: scope.tenantId,
        });
        await this.sendAfterCommit(scope, row, token, input.locale);
        return toView(row, await inviterName(scope.client, row));
    },

    /** Re-sends a pending invitation with a fresh token and a fresh expiry (`send_count + 1`). */
    async resend(scope: TeamScope, invitationId: number, locale?: string): Promise<InvitationView> {
        const row = (await scope.client
            .from("invitations")
            .where("tenant_id", String(scope.tenantId))
            .where("id", invitationId)
            .whereNull("accepted_at")
            .whereNull("revoked_at")
            .forUpdate()
            .select(COLUMNS)
            .first()) as InvitationRow | null;
        if (!row) throw TeamErrors.invitationNotFound();
        if (scope.actor.kind === "member") await assertMayGrant(scope, row.role as MemberRole);

        const token = mintToken();
        const now = DateTime.utc();
        const [updated] = (await scope.client
            .from("invitations")
            .where("id", row.id)
            .update({
                token_hash: invitationTokenHash(token),
                expires_at: now.plus({ hours: invitationTtlHours() }).toJSDate(),
                last_sent_at: now.toJSDate(),
                send_count: Number(row.send_count) + 1,
                updated_at: now.toJSDate(),
            })
            .returning(COLUMNS)) as InvitationRow[];
        await recordAudit({
            ctx: scope.ctx,
            actorUserId: scope.actor.kind === "member" ? scope.actor.userId : null,
            action: "invitation.resent",
            entityKind: "invitation",
            entityId: Number(row.id),
            payload: { email: row.email, role: row.role, send_count: updated.send_count },
            trx: scope.client,
            tenantId: scope.tenantId,
        });
        await this.sendAfterCommit(scope, updated, token, locale);
        return toView(updated, await inviterName(scope.client, updated));
    },

    /** Withdraws a pending invitation (`revoke_reason = 'revoked'`). Anything not pending → 404. */
    async revoke(scope: TeamScope, invitationId: number): Promise<void> {
        const row = (await scope.client
            .from("invitations")
            .where("tenant_id", String(scope.tenantId))
            .where("id", invitationId)
            .whereNull("accepted_at")
            .whereNull("revoked_at")
            .forUpdate()
            .select(COLUMNS)
            .first()) as InvitationRow | null;
        if (!row) throw TeamErrors.invitationNotFound();
        if (scope.actor.kind === "member") await assertMayGrant(scope, row.role as MemberRole);
        await retire(scope.client, row.id, "revoked");
        await recordAudit({
            ctx: scope.ctx,
            actorUserId: scope.actor.kind === "member" ? scope.actor.userId : null,
            action: "invitation.revoked",
            entityKind: "invitation",
            entityId: Number(row.id),
            payload: { email: row.email, role: row.role },
            trx: scope.client,
            tenantId: scope.tenantId,
        });
    },

    /** The shop's pending invitations (expired ones included until the sweep retires them), newest first. */
    async list(client: QueryClientContract, tenantId: number): Promise<InvitationView[]> {
        const rows = (await client
            .from("invitations")
            .where("tenant_id", String(tenantId))
            .whereNull("accepted_at")
            .whereNull("revoked_at")
            .orderBy("id", "desc")
            .select(COLUMNS)) as InvitationRow[];
        const out: InvitationView[] = [];
        for (const row of rows) out.push(toView(row, await inviterName(client, row)));
        return out;
    },

    /** Queues the invitation mail once the write commits (the token never leaves this call otherwise). */
    async sendAfterCommit(scope: TeamScope, row: InvitationRow, token: string, locale?: string): Promise<void> {
        const shop = await shopOf(scope.client, scope.tenantId);
        const name = await inviterName(scope.client, row);
        const message = {
            kind: "invitation" as const,
            to: row.email,
            token,
            url: invitationUrl(token),
            shopName: shop.name,
            inviterName: name,
            role: row.role as MemberRole,
            expiresAt: asDate(row.expires_at),
            locale: locale ?? "fa",
        };
        scope.client.after("commit", () => {
            void deliverStaffMessage(message).catch((error: unknown) =>
                logger.warn({ err: error, invitationId: Number(row.id) }, "invitation mail not sent"),
            );
        });
    },

    /**
     * `POST /staff/invitations/lookup`: what the accept page shows for a token. Every unreadable token
     * (unknown, revoked, an archived shop, an inviter who may no longer grant the role) is 404;
     * accepted 409, expired 410. `account_exists` is answered only for a live token.
     */
    async lookup(token: string): Promise<InvitationLookup> {
        const row = (await admin()
            .from("invitations")
            .where("token_hash", invitationTokenHash(token))
            .select(COLUMNS)
            .first()) as InvitationRow | null;
        if (!row || row.revoked_at !== null) throw TeamErrors.invitationNotFound();
        if (row.accepted_at !== null) throw TeamErrors.invitationAccepted();
        if (asDate(row.expires_at) <= new Date()) throw TeamErrors.invitationExpired();
        const shop = await shopOf(admin(), row.tenant_id);
        if (shop.status === "archived" || (await inviterRefusal(admin(), row)) !== null) throw TeamErrors.invitationNotFound();
        const holder = await admin().from("accounts").where("email", row.email).select("id").first();
        const logos = await shopLogos([shop.id]);
        return {
            status: "pending",
            shop: { name: shop.name, logo: logos.get(shop.id) ?? null },
            inviter: await inviterName(admin(), row),
            email: row.email,
            role: row.role as MemberRole,
            expires_at: iso(row.expires_at),
            account_exists: Boolean(holder),
        };
    },

    /**
     * `POST /staff/invitations/accept { token }` by a signed-in account. The account's email must be
     * the invited one (an unverified match becomes verified: the token proves the mailbox), or the
     * account has no email and the invited one is free or held unverified elsewhere (attached and
     * verified). Otherwise 403 `E_INVITATION_EMAIL_MISMATCH`, and the invitation stays usable.
     */
    async accept(token: string, accountId: number): Promise<AcceptedInvitation> {
        const hash = invitationTokenHash(token);
        return runRedeem(async (trx) => {
            const locked = await lockForRedeem(trx, (q) => q.where("token_hash", hash));
            if (!("row" in locked)) return locked;
            const account = await Account.query({ client: trx }).where("id", String(accountId)).forUpdate().firstOrFail();
            await settleEmail(trx, account, lowerEmail(locked.row.email));
            return redeem(trx, locked.row, {
                id: Number(account.id),
                displayName: account.displayName,
                locale: account.locale,
            });
        });
    },

    /**
     * `POST /staff/invitations/:id/accept` from the shops picker: only for an invitation addressed to
     * the account's email **and** only once that email is verified. Anything else is 404 (the picker
     * then offers decline and "use the link in your email").
     */
    async acceptById(invitationId: number, account: Account): Promise<AcceptedInvitation> {
        if (!account.email || !account.emailVerifiedAt) throw TeamErrors.emailUnverified();
        const email = lowerEmail(String(account.email));
        return runRedeem(async (trx) => {
            const locked = await lockForRedeem(trx, (q) => q.where("id", invitationId).where("email", email));
            if (!("row" in locked)) return locked;
            return redeem(trx, locked.row, {
                id: Number(account.id),
                displayName: account.displayName,
                locale: account.locale,
            });
        });
    },

    /**
     * `POST /staff/invitations/register-and-accept`: a new account with the email **taken from the
     * invitation** (never from the client), verified, the password and name given, then the
     * membership. A verified holder of the email → 409 `E_ACCOUNT_EXISTS` (sign in instead); an
     * unverified holder loses it to the invitee. Answers the new account's id with the shop.
     */
    async registerAndAccept(
        token: string,
        input: { password: string; displayName: string; locale?: string },
    ): Promise<AcceptedInvitation & { accountId: number }> {
        const hash = invitationTokenHash(token);
        let accountId = 0;
        const result = await runRedeem(async (trx) => {
            const locked = await lockForRedeem(trx, (q) => q.where("token_hash", hash));
            if (!("row" in locked)) return locked;
            const email = lowerEmail(locked.row.email);
            if ((await claimEmail(trx, email, null)) === "verified")
                return { refused: TeamErrors.accountExists(), commit: false };
            const account = new Account();
            account.useTransaction(trx);
            account.email = email;
            account.emailVerifiedAt = DateTime.utc();
            account.passwordHash = input.password;
            account.displayName = input.displayName.trim() || null;
            account.locale = input.locale === "en" ? "en" : "fa";
            await account.save();
            accountId = Number(account.id);
            return redeem(trx, locked.row, { id: accountId, displayName: account.displayName, locale: account.locale });
        });
        return { ...result, accountId };
    },

    /**
     * `POST /staff/invitations/:id/decline`: only a pending invitation addressed to the account's
     * verified email (anything else → 404, so a squatted address cannot decline someone else's
     * invitation).
     */
    async decline(invitationId: number, account: Account): Promise<void> {
        if (!account.email || !account.emailVerifiedAt) throw TeamErrors.invitationNotFound();
        const row = (await admin()
            .from("invitations")
            .where("id", invitationId)
            .where("email", lowerEmail(String(account.email)))
            .whereNull("accepted_at")
            .whereNull("revoked_at")
            .select(COLUMNS)
            .first()) as InvitationRow | null;
        if (!row) throw TeamErrors.invitationNotFound();
        await admin().transaction(async (trx) => {
            await retire(trx, row.id, "declined");
            await recordAudit({
                actorUserId: null,
                action: "invitation.declined",
                entityKind: "invitation",
                entityId: Number(row.id),
                payload: { account_id: Number(account.id), role: row.role },
                trx,
                tenantId: Number(row.tenant_id),
            });
        });
        await invalidateAccountView([account.id]);
    },

    /**
     * The account's pending, unexpired invitations on live shops, for a **verified** email only
     * (`null` while the email is unverified, so the picker can ask for verification).
     */
    async pendingFor(account: Account): Promise<PendingInvitation[] | null> {
        if (!account.email || !account.emailVerifiedAt) return null;
        const rows = (await admin()
            .from("invitations as i")
            .join("tenants as t", "t.id", "i.tenant_id")
            .where("i.email", lowerEmail(String(account.email)))
            .whereNull("i.accepted_at")
            .whereNull("i.revoked_at")
            .where("i.expires_at", ">", new Date())
            .whereNull("t.deleted_at")
            .whereNot("t.status", "archived")
            .orderBy("i.id", "desc")
            .select(COLUMNS.map((c) => `i.${c}`).concat(["t.name as shop_name"]))) as Array<
            InvitationRow & { shop_name: string }
        >;
        const live: Array<InvitationRow & { shop_name: string }> = [];
        for (const row of rows) if ((await inviterRefusal(admin(), row)) === null) live.push(row);
        const logos = await shopLogos([...new Set(live.map((row) => Number(row.tenant_id)))]);
        const out: PendingInvitation[] = [];
        for (const row of live) {
            out.push({
                id: Number(row.id),
                shop: { id: Number(row.tenant_id), name: row.shop_name, logo: logos.get(Number(row.tenant_id)) ?? null },
                role: row.role as MemberRole,
                inviter: await inviterName(admin(), row),
                expires_at: iso(row.expires_at),
            });
        }
        return out;
    },

    /** The hourly sweep (`invitations:sweep`): revokes every pending invitation past its expiry. */
    async sweep(): Promise<number> {
        const now = nowSql();
        const affected = await admin()
            .from("invitations")
            .whereNull("accepted_at")
            .whereNull("revoked_at")
            .where("expires_at", "<=", now)
            .update({ revoked_at: now, revoke_reason: "expired", updated_at: now });
        return Number(affected);
    },
};
