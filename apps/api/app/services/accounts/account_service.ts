import logger from "@adonisjs/core/services/logger";
import db from "@adonisjs/lucid/services/db";
import type { QueryClientContract, TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import { AccountUnverified } from "#exceptions/provisioning_errors";
import { TeamErrors } from "#exceptions/team_error";
import Account from "#models/account";
import { generateTemporaryPassword } from "#services/accounts/temporary_password";
import { revokeAccountGrantsInTrx } from "#services/ai/grant_revocation";
import { revokeUserSessions, type RevokeReason } from "#services/composer/session_service";
import { maskRecipient, normalizeIranianMobile } from "#services/messaging/phone";

type Id = bigint | number | string;

/** The account a resolver settled on, and whether it minted it (with the generated password, once). */
export interface ResolvedAccount {
    accountId: number;
    created: boolean;
    displayName: string | null;
    locale: string;
    /** Set only when a new account got a generated password; hand it over once, never log it. */
    generatedPassword: string | null;
}

export interface SignupAccountInput {
    /** The phone the signup proved by OTP (normalised `09…`). */
    verifiedPhone: string;
    email?: string | null;
    password?: string | null;
    displayName?: string | null;
}

export interface OperatorAccountInput {
    email?: string | null;
    phone?: string | null;
    password?: string | null;
    displayName?: string | null;
}

export interface SeedAccountInput {
    email: string;
    phone?: string | null;
    password: string;
    displayName?: string | null;
}

function admin(): QueryClientContract {
    return db.connection("postgres_admin");
}

/**
 * Deletes the `oat_` membership tokens (`auth_access_tokens`) of every staff membership of the
 * account, in every shop. Until the staff guard lands those are still live admin sessions (the signup
 * handoff's 30-day token, console impersonation), so anything that signs an account out must kill
 * them next to its `act_` tokens. Runs on a `postgres_admin` transaction (the membership read crosses
 * shops).
 */
async function deleteMembershipTokens(trx: TransactionClientContract, accountId: Id): Promise<void> {
    await trx
        .from("auth_access_tokens")
        .whereIn(
            "tokenable_id",
            trx.from("users").select("id").where("account_id", String(accountId)).whereNot("role", "customer"),
        )
        .delete();
}

function lowerEmail(value: string | null | undefined): string | null {
    const trimmed = value?.trim().toLowerCase();
    return trimmed ? trimmed : null;
}

function normalPhone(value: string | null | undefined): string | null {
    const trimmed = value?.trim();
    if (!trimmed) return null;
    return normalizeIranianMobile(trimmed) ?? trimmed.slice(0, 20);
}

function resolved(account: Account, created: boolean, generatedPassword: string | null): ResolvedAccount {
    return {
        accountId: Number(account.id),
        created,
        displayName: account.displayName,
        locale: account.locale,
        generatedPassword,
    };
}

/** The live memberships of an account across shops, for session revocation (`postgres_admin`). */
async function membershipsOf(accountId: Id, client: QueryClientContract): Promise<Array<{ tenantId: number; userId: number }>> {
    const rows = (await client
        .from("users")
        .where("account_id", String(accountId))
        .whereNot("role", "customer")
        .select("id", "tenant_id")) as Array<{ id: number | string; tenant_id: number | string }>;
    return rows.map((row) => ({ tenantId: Number(row.tenant_id), userId: Number(row.id) }));
}

async function revokeComposerSessions(accountId: Id, reason: RevokeReason): Promise<void> {
    for (const membership of await membershipsOf(accountId, admin())) {
        await revokeUserSessions(membership.tenantId, membership.userId, reason);
    }
}

/**
 * Every read and write of `accounts` (`docs/multi-workspace.md` §3.1, §5.1). Runs on `postgres_admin`
 * only and is called only from tenant-less code (signup, provisioning, console, seeders, the future
 * `/staff/*` routes); a tenant request never touches a credential.
 *
 * **Verified contacts are the only authority.** Signup attaches a shop by a phone the account has
 * verified; operator paths attach by a verified email or phone; an unverified contact never attaches a
 * shop or a membership. Passwords are written only by {@link AccountService.setPassword} (and the
 * create paths here, which pass plaintext through `Account.save()`).
 */
export const AccountService = {
    /**
     * Self-serve signup (`resolveForSignup`, §5.1). Matches **only** an account whose phone equals the
     * OTP-verified phone **and** has `phone_verified_at`: the new shop is attached to it, and its
     * password and email are never touched. An account holding the phone unverified loses it (logged)
     * and the signup gets a new account: an unproven phone never attaches a shop. When that phone was
     * the holder's only handle, the holder is also deactivated (it has no way left to sign in; its
     * tokens die and its memberships stay for an operator to reassign; see the plan's review notes).
     * It never matches by email: the email is attached, unverified, only when no account holds it.
     */
    async resolveForSignup(trx: TransactionClientContract, input: SignupAccountInput): Promise<ResolvedAccount> {
        const phone = normalPhone(input.verifiedPhone);
        if (!phone) throw new Error("resolveForSignup needs a verified phone");
        const now = DateTime.utc();

        const holder = await Account.query({ client: trx }).where("phone", phone).forUpdate().first();
        if (holder?.phoneVerifiedAt) return resolved(holder, false, null);
        if (holder) {
            const orphaned = holder.email === null;
            await trx
                .from("accounts")
                .where("id", String(holder.id))
                .update({
                    phone: null,
                    ...(orphaned ? { deactivated_at: now.toJSDate() } : {}),
                    updated_at: now.toJSDate(),
                });
            if (orphaned) {
                await trx.from("account_access_tokens").where("tokenable_id", String(holder.id)).delete();
                await deleteMembershipTokens(trx, holder.id);
            }
            logger.warn(
                { accountId: Number(holder.id), phone: maskRecipient(phone), deactivated: orphaned },
                "signup took an unverified phone from an account",
            );
        }

        const email = lowerEmail(input.email);
        const emailTaken = email ? await trx.from("accounts").where("email", email).select("id").first() : null;
        const generatedPassword = input.password ? null : generateTemporaryPassword();
        const account = new Account();
        account.useTransaction(trx);
        account.phone = phone;
        account.phoneVerifiedAt = now;
        account.email = emailTaken ? null : email;
        account.passwordHash = input.password || (generatedPassword as string);
        account.displayName = input.displayName?.trim() || null;
        account.locale = "fa";
        await account.save();
        return resolved(account, true, generatedPassword);
    },

    /**
     * Console and CLI provisioning, console attach (`resolveForOperator`, §5.1). Matches an account by
     * email only when `email_verified_at` is set, else by phone only when `phone_verified_at` is set.
     * An account whose contact matches but is unverified → {@link AccountUnverified} (409
     * `E_ACCOUNT_UNVERIFIED`; the console offers an invitation). Otherwise a new account is created
     * with both contacts unverified (the operator typed them) and, without a password, a generated one.
     */
    async resolveForOperator(trx: TransactionClientContract, input: OperatorAccountInput): Promise<ResolvedAccount> {
        const email = lowerEmail(input.email);
        const phone = normalPhone(input.phone);

        const byEmail = email ? await Account.query({ client: trx }).where("email", email).first() : null;
        if (byEmail?.emailVerifiedAt) return resolved(byEmail, false, null);
        const byPhone = phone ? await Account.query({ client: trx }).where("phone", phone).first() : null;
        if (byPhone?.phoneVerifiedAt && !byEmail) return resolved(byPhone, false, null);
        if (byEmail) throw new AccountUnverified("email");
        if (byPhone) throw new AccountUnverified("phone");

        const generatedPassword = input.password ? null : generateTemporaryPassword();
        const account = new Account();
        account.useTransaction(trx);
        account.email = email;
        account.phone = phone;
        account.passwordHash = input.password || (generatedPassword as string);
        account.displayName = input.displayName?.trim() || null;
        account.locale = "fa";
        await account.save();
        return resolved(account, true, generatedPassword);
    },

    /**
     * Dev seeders only: upserts an account by email with both contacts marked verified (so
     * invitations and shop creation can be exercised). The password is set when the account is
     * created and left alone afterwards, so a re-seed keeps working sessions.
     */
    async upsertForSeed(input: SeedAccountInput, client?: TransactionClientContract): Promise<ResolvedAccount> {
        const email = lowerEmail(input.email) as string;
        const phone = normalPhone(input.phone);
        const run = async (trx: TransactionClientContract) => {
            const now = DateTime.utc();
            const existing = await Account.query({ client: trx }).where("email", email).first();
            if (existing) {
                const patch: Record<string, unknown> = {};
                if (!existing.emailVerifiedAt) patch.email_verified_at = now.toJSDate();
                if (phone && existing.phone === null) {
                    const taken = await trx.from("accounts").where("phone", phone).whereNot("id", String(existing.id)).first();
                    if (!taken) patch.phone = phone;
                }
                if ((patch.phone ?? existing.phone) && !existing.phoneVerifiedAt) patch.phone_verified_at = now.toJSDate();
                if (input.displayName && existing.displayName !== input.displayName) patch.display_name = input.displayName;
                if (Object.keys(patch).length > 0) {
                    await trx
                        .from("accounts")
                        .where("id", String(existing.id))
                        .update({ ...patch, updated_at: now.toJSDate() });
                }
                return { ...resolved(existing, false, null), displayName: input.displayName ?? existing.displayName };
            }
            const phoneTaken = phone ? await trx.from("accounts").where("phone", phone).first() : null;
            const account = new Account();
            account.useTransaction(trx);
            account.email = email;
            account.emailVerifiedAt = now;
            account.phone = phoneTaken ? null : phone;
            account.phoneVerifiedAt = account.phone ? now : null;
            account.passwordHash = input.password;
            account.displayName = input.displayName ?? null;
            account.locale = "fa";
            await account.save();
            return resolved(account, true, null);
        };
        return client ? run(client) : db.connection("postgres_admin").transaction(run);
    },

    /**
     * The only writer of `accounts.password_hash` after creation (§3.5). In one `postgres_admin`
     * transaction: hashes once (through `Account.save()`), deletes every `act_` token of the account
     * except `keepTokenId` and every `oat_` token of its memberships, revokes every AI connection of
     * the account (`password_changed`, `docs/mcp.md` §3.5), and marks every unused account reset token
     * used. After commit it revokes the Composer editor sessions of every membership.
     */
    async setPassword(
        accountId: Id,
        plaintext: string,
        opts: { reason?: RevokeReason; keepTokenId?: Id | null } = {},
    ): Promise<void> {
        await admin().transaction(async (trx) => {
            const account = await Account.query({ client: trx }).where("id", String(accountId)).forUpdate().firstOrFail();
            account.passwordHash = plaintext;
            await account.save();
            const tokens = trx.from("account_access_tokens").where("tokenable_id", String(accountId));
            if (opts.keepTokenId !== undefined && opts.keepTokenId !== null) tokens.whereNot("id", String(opts.keepTokenId));
            await tokens.delete();
            await deleteMembershipTokens(trx, accountId);
            await revokeAccountGrantsInTrx(trx, accountId, "password_changed");
            await trx
                .from("password_reset_tokens")
                .where("account_id", String(accountId))
                .whereNull("used_at")
                .update({ used_at: DateTime.utc().toJSDate() });
        });
        await revokeComposerSessions(accountId, opts.reason ?? "password");
    },

    /**
     * Deactivates an account: `deactivated_at` set, every `act_` token and every `oat_` token of its
     * memberships deleted, every AI connection revoked (`account_deactivated`), every Composer session
     * of its memberships revoked. The staff guard, the
     * admin middleware and the signup handoff refuse a deactivated account.
     */
    async deactivate(accountId: Id): Promise<void> {
        await admin().transaction(async (trx) => {
            const now = DateTime.utc().toJSDate();
            await trx.from("accounts").where("id", String(accountId)).update({ deactivated_at: now, updated_at: now });
            await trx.from("account_access_tokens").where("tokenable_id", String(accountId)).delete();
            await deleteMembershipTokens(trx, accountId);
            await revokeAccountGrantsInTrx(trx, accountId, "account_deactivated");
        });
        await revokeComposerSessions(accountId, "user_disabled");
    },

    /**
     * Lifts a deactivation (console). An account left with neither an email nor a phone (its last
     * handle was taken by a verified holder) stays deactivated: nobody could sign in to it, 409
     * `E_ACCOUNT_DEACTIVATED`. Its tokens are gone; the person signs in again.
     */
    async reactivate(accountId: Id): Promise<void> {
        await admin().transaction(async (trx) => {
            const row = (await trx
                .from("accounts")
                .where("id", String(accountId))
                .forUpdate()
                .select("email", "phone")
                .first()) as {
                email: string | null;
                phone: string | null;
            } | null;
            if (!row) throw TeamErrors.accountNotFound();
            if (!row.email && !row.phone) throw TeamErrors.accountDeactivated();
            const now = DateTime.utc().toJSDate();
            await trx.from("accounts").where("id", String(accountId)).update({ deactivated_at: null, updated_at: now });
        });
    },

    /** Revokes the Composer editor sessions of every membership of the account (a staff logout). */
    async revokeComposerSessions(accountId: Id, reason: RevokeReason): Promise<void> {
        await revokeComposerSessions(accountId, reason);
    },

    /** The account's contacts and profile, without a credential (`postgres_admin`). */
    async find(accountId: Id, client?: QueryClientContract): Promise<Account | null> {
        return Account.query({ client: client ?? admin() })
            .apply((scopes) => scopes.summary())
            .where("id", String(accountId))
            .first();
    },
};
