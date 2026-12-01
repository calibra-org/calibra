import { BaseTransformer } from "@adonisjs/core/transformers";

import type User from "#models/user";
import { avatarUrls } from "#services/avatar_storage";

/**
 * The signed-in shop admin's own profile. Never picks `password_hash`; carries the editable
 * identity fields (display name, email, phone, locale) plus the read-only session bookkeeping the
 * profile page shows.
 */
export default class AdminProfileTransformer extends BaseTransformer<User> {
    toObject() {
        const user = this.resource;
        return {
            id: Number(user.id),
            email: user.email ?? null,
            phone: user.phone ?? null,
            display_name: user.displayName ?? null,
            locale: user.locale,
            role: user.role,
            avatar: avatarUrls(user.avatar),
            last_login_at: user.lastLoginAt?.toISO() ?? null,
            created_at: user.createdAt?.toISO() ?? null,
            updated_at: user.updatedAt?.toISO() ?? null,
        };
    }
}
