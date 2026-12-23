import { errors as authErrors } from "@adonisjs/auth";
import cache from "@adonisjs/cache/services/main";
import hash from "@adonisjs/core/services/hash";
import logger from "@adonisjs/core/services/logger";
import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import { StaffRuleException } from "#exceptions/domain_exceptions";
import Account from "#models/account";
import { AccountOtpService } from "#services/accounts/account_otp_service";
import { canTextStaff, deliverStaffMessage } from "#services/accounts/staff_delivery";
import { ReauthService } from "#services/auth/reauth_service";
import { CacheTags } from "#services/cache_keys";
import { maskRecipient, normalizeIranianMobile } from "#services/messaging/phone";

type Id = bigint | number | string;

export type ContactField = "email" | "phone";

function admin() {
    return db.connection("postgres_admin");
}

/** Busts the cached `GET /staff/me` of each account (§5.1: membership, profile and contact writes). */
export async function invalidateAccountView(accountIds: Iterable<Id | null | undefined>): Promise<void> {
    const tags = [
        ...new Set([...accountIds].filter((id) => id !== null && id !== undefined).map((id) => CacheTags.staffAccount(id!))),
    ];
    if (tags.length === 0) return;
    try {
        await cache.deleteByTag({ tags });
    } catch (error) {
        logger.warn({ err: error }, "staff: account view invalidation failed");
    }
}

function rule(code: string, message: string, status = 422, meta?: Record<string, unknown>): StaffRuleException {
    return new StaffRuleException(code, message, status, meta);
}

/** The normalised destination of a contact, or a 422. */
export function normalizeContact(field: ContactField, raw: string): string {
    if (field === "email") return raw.trim().toLowerCase();
    const phone = normalizeIranianMobile(raw.trim());
    if (!phone) {
        throw rule("E_STAFF_PHONE_INVALID", "That mobile number is not valid.", 422, { field: "phone" });
    }
    return phone;
}

function takenError(field: ContactField): StaffRuleException {
    return field === "email"
        ? rule("E_EMAIL_TAKEN", "That email belongs to another account.", 422, { field })
        : rule("E_PHONE_TAKEN", "That mobile number belongs to another account.", 422, { field });
}

function codeUnavailable(): StaffRuleException {
    return rule("E_ACCOUNT_CODE_UNAVAILABLE", "We cannot send a code right now. Try again later.", 503);
}

/**
 * How the person proves it is them before a contact changes: the current password, or a single-use
 * `rat_` token from `POST /staff/auth/reauth` bound to the calling session (someone who signed up by
 * phone never saw a password).
 */
export type ContactChangeProof = { currentPassword: string } | { reauthToken: string; accessTokenId: string };

async function heldByAnother(field: ContactField, destination: string, accountId: Id): Promise<boolean> {
    const row = await admin().from("accounts").where(field, destination).whereNot("id", String(accountId)).select("id").first();
    return Boolean(row);
}

async function loadWithSecret(accountId: Id): Promise<Account> {
    const account = await Account.query({ client: admin() }).where("id", String(accountId)).first();
    if (!account || account.deactivatedAt)
        throw new authErrors.E_UNAUTHORIZED_ACCESS("Unauthorized access", { guardDriverName: "access_tokens" });
    return account;
}

/** Verifies the account's current password, or a 422 `E_CURRENT_PASSWORD_INVALID` on `current_password`. */
export async function assertCurrentPassword(account: Account, password: string): Promise<void> {
    const ok = await hash.use("scrypt").verify(account.passwordHash, password);
    if (!ok) {
        throw rule("E_CURRENT_PASSWORD_INVALID", "The current password is incorrect.", 422, { field: "current_password" });
    }
}

/**
 * Account-level profile writes behind `/api/v1/staff/me` (`docs/multi-workspace.md` §5.1). Everything
 * runs on `postgres_admin` from tenant-less routes; the account's display name reaches every
 * membership through the `accounts_display_name_sync` trigger.
 */
export const AccountProfileService = {
    /**
     * Email + password login (§2.5): the account by email, verified in constant time against a dummy
     * hash when nothing matches (`withAuthFinder`). A deactivated account fails like a wrong password.
     * Returns the account or `null`; never says which part was wrong.
     */
    async verifyLogin(email: string, password: string): Promise<Account | null> {
        try {
            const account = await Account.verifyCredentials(email.trim().toLowerCase(), password);
            return account.deactivatedAt ? null : account;
        } catch (error) {
            if (error instanceof authErrors.E_INVALID_CREDENTIALS) return null;
            throw error;
        }
    },

    /** Stamps `accounts.last_login_at` (a successful login, OTP or handoff). */
    async touchLogin(accountId: Id): Promise<void> {
        await admin().from("accounts").where("id", String(accountId)).update({ last_login_at: DateTime.utc().toJSDate() });
    },

    /**
     * Display name and locale. Fields left out are untouched; a same-value write changes nothing and
     * answers `changed: false` (settle-then-persist, root `AGENTS.md`).
     */
    async updateProfile(accountId: Id, input: { displayName?: string | null; locale?: string }): Promise<{ changed: string[] }> {
        const account = await loadWithSecret(accountId);
        const next: Record<string, unknown> = {};
        const changed: string[] = [];
        if (input.displayName !== undefined) {
            const value = input.displayName === null || input.displayName.trim() === "" ? null : input.displayName.trim();
            if (value !== (account.displayName ?? null)) {
                next.display_name = value;
                changed.push("display_name");
            }
        }
        if (input.locale !== undefined && input.locale !== account.locale) {
            next.locale = input.locale;
            changed.push("locale");
        }
        if (changed.length === 0) return { changed };
        await admin()
            .from("accounts")
            .where("id", String(accountId))
            .update({ ...next, updated_at: DateTime.utc().toJSDate() });
        await invalidateAccountView([accountId]);
        return { changed };
    },

    /**
     * Step one of an email or phone change (§5.1): the proof ({@link ContactChangeProof}), a new address
     * no other account holds, then a code to the **new** address (15 minutes). The account changes only on
     * {@link confirmContactChange}.
     *
     * What the person can mend without a new proof (their own current address, a phone nothing can be
     * texted to) is refused first, so a single-use token is not spent on it. Whether another account
     * holds the address is only ever told after the proof.
     *
     * The account's **current** address is accepted while it is unverified, so the same two steps
     * verify it in place (a console-provisioned or converted account starts with unverified contacts,
     * and phone sign-in, the other stamp, may be off). A verified current address answers
     * `E_CONTACT_UNCHANGED`.
     */
    async requestContactChange(
        accountId: Id,
        field: ContactField,
        input: { value: string; proof: ContactChangeProof },
    ): Promise<{ destination: string; expiresIn: number }> {
        const account = await loadWithSecret(accountId);
        const destination = normalizeContact(field, input.value);
        const current = field === "email" ? (account.email as string | null) : account.phone;
        const verifiedAt = field === "email" ? account.emailVerifiedAt : account.phoneVerifiedAt;
        if (current && current.toLowerCase() === destination && verifiedAt) {
            throw rule("E_CONTACT_UNCHANGED", "That is already your account's address.", 422, { field });
        }
        if (field === "phone" && !canTextStaff(destination)) throw codeUnavailable();
        if ("reauthToken" in input.proof) {
            await ReauthService.consume(input.proof.reauthToken, account.id, input.proof.accessTokenId);
        } else {
            await assertCurrentPassword(account, input.proof.currentPassword);
        }
        if (await heldByAnother(field, destination, accountId)) throw takenError(field);

        const purpose = field === "email" ? "email_change" : "phone_change";
        const channel = field === "email" ? "email" : "sms";
        const issued = await AccountOtpService.issue({ purpose, channel, destination, accountId });
        try {
            await deliverStaffMessage({
                kind: "code",
                channel,
                to: destination,
                code: issued.code!,
                ttlMinutes: Math.round(issued.expiresIn / 60),
                locale: account.locale,
            });
        } catch (error) {
            logger.warn({ err: error, field }, "staff: contact-change code not sent");
            throw codeUnavailable();
        }
        return { destination: maskRecipient(destination), expiresIn: issued.expiresIn };
    },

    /**
     * Step two: the code sent to the new address. Swaps the contact, stamps its verified time, tells the
     * old address, and busts the account view. An email change also burns every unused reset and
     * owner-invite link of the account in the same transaction, since those were mailed to the old
     * inbox. A race on the address answers `E_*_TAKEN`. Confirming the current (unverified) address
     * only stamps its verified time: nothing moved, so no link is burned and no notice goes out.
     */
    async confirmContactChange(accountId: Id, field: ContactField, input: { value: string; code: string }): Promise<void> {
        const account = await loadWithSecret(accountId);
        const destination = normalizeContact(field, input.value);
        const purpose = field === "email" ? "email_change" : "phone_change";
        const ok = await AccountOtpService.verify({ purpose, destination, accountId }, input.code);
        if (!ok) throw rule("E_ACCOUNT_CODE_INVALID", "The code is wrong or has expired.", 422, { field: "code" });
        if (await heldByAnother(field, destination, accountId)) throw takenError(field);

        const previous = field === "email" ? (account.email as string | null) : account.phone;
        const moved = previous?.toLowerCase() !== destination;
        const now = DateTime.utc().toJSDate();
        try {
            await admin().transaction(async (trx) => {
                await trx
                    .from("accounts")
                    .where("id", String(accountId))
                    .update(
                        field === "email"
                            ? { email: destination, email_verified_at: now, updated_at: now }
                            : { phone: destination, phone_verified_at: now, updated_at: now },
                    );
                /**
                 * Reset and console owner-invite links went to the previous inbox; redeeming one after
                 * the move would hand the account to whoever still reads it.
                 */
                if (field === "email" && moved) {
                    await trx
                        .from("password_reset_tokens")
                        .where("account_id", String(accountId))
                        .whereNull("used_at")
                        .update({ used_at: now, updated_at: now });
                }
            });
        } catch (error) {
            if ((error as { code?: string }).code === "23505") throw takenError(field);
            throw error;
        }
        await invalidateAccountView([accountId]);
        if (previous && moved) {
            await deliverStaffMessage({
                kind: "contact_notice",
                channel: field === "email" ? "email" : "sms",
                to: previous,
                field,
                masked: maskRecipient(destination),
                locale: account.locale,
            }).catch((error) => logger.warn({ err: error, field }, "staff: contact-change notice not sent"));
        }
    },
};
