import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import { isMemberRole, type MemberRole } from "#authz/roles";
import Account from "#models/account";
import User from "#models/user";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

let counter = 0;

export interface MemberInput {
    role?: MemberRole;
    email?: string | null;
    phone?: string | null;
    password?: string | null;
    displayName?: string | null;
    locale?: string;
    tenantId?: number;
}

/**
 * The account behind a test member: the account already holding `email` (else `phone`) when there
 * is one (specs that only truncate tenant tables leave accounts behind), else a new one with both
 * contacts verified and the plaintext password hashed by the model. Without an email or phone the
 * account gets a generated email.
 */
export async function memberAccountId(input: Omit<MemberInput, "role" | "tenantId" | "locale">): Promise<number> {
    const email = input.email?.trim().toLowerCase() || null;
    const phone = input.phone?.trim() || null;
    const existing =
        (email ? await Account.query().where("email", email).first() : null) ??
        (phone ? await Account.query().where("phone", phone).first() : null);
    if (existing) return Number(existing.id);
    counter += 1;
    const now = DateTime.utc();
    const phoneTaken = phone ? await Account.query().where("phone", phone).first() : null;
    const account = await Account.create({
        email: email ?? (phone ? null : `member_${Date.now()}_${counter}@members.test`),
        phone: phoneTaken ? null : phone,
        passwordHash: input.password || "Passw0rd1!",
        displayName: input.displayName ?? null,
        locale: "fa",
        emailVerifiedAt: now,
        phoneVerifiedAt: phone && !phoneTaken ? now : null,
    });
    return Number(account.id);
}

/**
 * A staff membership of a shop (the test shop by default), linked to its account
 * ({@link memberAccountId}). The default role is `owner`. The row carries no email, phone or
 * password: those live on the account.
 */
export async function createMember(input: MemberInput = {}): Promise<User> {
    const accountId = await memberAccountId(input);
    const user = await User.create({
        tenantId: input.tenantId ?? TEST_TENANT_ID,
        accountId,
        role: input.role ?? "owner",
        displayName: input.displayName ?? null,
        locale: input.locale ?? "fa",
    } as Partial<User>);
    await user.refresh();
    return user;
}

type UserAttributes = Partial<Omit<User, "role">> & { role?: string };

/**
 * `User.create` for specs that build both shoppers and staff from one attribute bag: a member role
 * becomes {@link createMember} (the email, phone and `passwordHash` plaintext move to the account), a
 * shopper is created as given.
 */
export async function makeUser(attributes: UserAttributes, options?: { client?: TransactionClientContract }): Promise<User> {
    const role = attributes.role ?? "customer";
    if (isMemberRole(role)) {
        return createMember({
            role,
            email: (attributes.email as string | null | undefined) ?? null,
            phone: (attributes.phone as string | null | undefined) ?? null,
            password: typeof attributes.passwordHash === "string" ? attributes.passwordHash : null,
            displayName: attributes.displayName ?? null,
            locale: attributes.locale ?? "fa",
            tenantId: attributes.tenantId === undefined ? undefined : Number(attributes.tenantId),
        });
    }
    return User.create(attributes as Partial<User>, options);
}

/**
 * A raw global account token (`act_…`) for a membership's account, for specs that set the
 * `Authorization` header by hand (statement budgets, raw concurrency). `abilities` / `options` let a
 * spec mint a console impersonation token (`impersonationAbilities`).
 */
export async function staffBearer(
    member: User,
    abilities?: string[],
    options?: { expiresIn?: string | number },
): Promise<string> {
    if (member.accountId === null || member.accountId === undefined)
        throw new Error("staffBearer: the membership has no account");
    const account = await Account.findOrFail(member.accountId);
    return (await Account.accessTokens.create(account, abilities, options)).value!.release();
}
