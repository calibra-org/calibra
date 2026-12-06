import { BaseTransformer } from "@adonisjs/core/transformers";

import type Account from "#models/account";
import { avatarUrls } from "#services/avatar_storage";

/**
 * A staff account as the account itself (or the admin it signs into) sees it (`StaffAccount` in the
 * admin OpenAPI document). Never picks the password hash, the shop cap or the deactivation stamp.
 * Works on a full row or on the `summary` scope's columns.
 */
export default class StaffAccountTransformer extends BaseTransformer<Account> {
    toObject() {
        return staffAccountObject(this.resource);
    }
}

/** The plain object behind {@link StaffAccountTransformer}, for payloads composed by hand. */
export function staffAccountObject(account: Account) {
    return {
        id: Number(account.id),
        email: (account.email as string | null) ?? null,
        phone: account.phone ?? null,
        display_name: account.displayName ?? null,
        locale: account.locale,
        avatar: avatarUrls(account.avatar),
        email_verified: account.emailVerifiedAt !== null && account.emailVerifiedAt !== undefined,
        phone_verified: account.phoneVerifiedAt !== null && account.phoneVerifiedAt !== undefined,
    };
}

export type StaffAccountObject = ReturnType<typeof staffAccountObject>;
