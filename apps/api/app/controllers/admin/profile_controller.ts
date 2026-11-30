import type { HttpContext } from "@adonisjs/core/http";
import hash from "@adonisjs/core/services/hash";

import { BusinessRuleException, ResourceConflictException } from "#exceptions/domain_exceptions";
import User from "#models/user";
import { recordAudit } from "#services/admin_audit_log_service";
import { revokeUserSessions } from "#services/composer/session_service";
import phoneService, { PhoneNormalizationError } from "#services/phone_service";
import { withTenantTransaction } from "#services/tenant_context";
import AdminProfileTransformer from "#transformers/admin_profile_transformer";
import { resource } from "#transformers/api_envelope";
import { changeAdminPasswordValidator, updateAdminProfileValidator } from "#validators/admin/profile_validator";

/** Default country for normalising a phone typed without a `+` prefix. */
const PHONE_DEFAULT_COUNTRY = "IR";

/**
 * The signed-in shop admin's own profile: read, edit identity fields, change password. Every route
 * acts on `ctx.auth.user` only — there is no id in the path, so one admin can never edit another.
 */
export default class AdminProfileController {
    /** GET /api/v1/admin/profile */
    async show(ctx: HttpContext) {
        const user = ctx.auth.getUserOrFail();
        return resource(AdminProfileTransformer.transform(user));
    }

    /**
     * PATCH /api/v1/admin/profile — partial update. Same-value PATCH is a no-op (no write, no audit
     * row, 200 with the current profile). Email + phone stay unique within the shop (409 on clash).
     */
    async update(ctx: HttpContext) {
        const user = ctx.auth.getUserOrFail();
        const payload = await ctx.request.validateUsing(updateAdminProfileValidator);

        const next: { displayName?: string | null; email?: string; phone?: string | null; locale?: string } = {};
        if (payload.display_name !== undefined) {
            const value = payload.display_name === null || payload.display_name.length === 0 ? null : payload.display_name;
            if (value !== (user.displayName ?? null)) next.displayName = value;
        }
        if (payload.email !== undefined) {
            const value = payload.email.toLowerCase();
            if (value !== String(user.email ?? "").toLowerCase()) next.email = value;
        }
        if (payload.phone !== undefined) {
            const value = payload.phone === null || payload.phone.length === 0 ? null : this.normalizePhone(ctx, payload.phone);
            if (value !== (user.phone ?? null)) next.phone = value;
        }
        if (payload.locale !== undefined && payload.locale !== user.locale) next.locale = payload.locale;

        if (Object.keys(next).length === 0) {
            return resource(AdminProfileTransformer.transform(user));
        }

        if (next.email !== undefined && (await this.taken("email", next.email, user))) {
            throw new ResourceConflictException(
                ctx.i18n.t("messages.errors.profile.email_taken", {}, "That email is already in use"),
                {
                    field: "email",
                },
            );
        }
        if (next.phone !== undefined && next.phone !== null && (await this.taken("phone", next.phone, user))) {
            throw new ResourceConflictException(
                ctx.i18n.t("messages.errors.profile.phone_taken", {}, "That phone number is already in use"),
                {
                    field: "phone",
                },
            );
        }

        await withTenantTransaction(async (trx) => {
            user.useTransaction(trx);
            user.merge(next);
            await user.save();
            await recordAudit({
                ctx,
                actorUserId: Number(user.id),
                action: "admin.profile.updated",
                entityKind: "user",
                entityId: user.id,
                payload: { fields: Object.keys(next) },
                trx,
            });
        });

        return resource(AdminProfileTransformer.transform(user));
    }

    /**
     * POST /api/v1/admin/profile/password — verifies the current password, stores the new one, and
     * (unless `revoke_other_sessions: false`) deletes every other access token of this admin so
     * other devices are signed out. The token making this request stays valid.
     */
    async changePassword(ctx: HttpContext) {
        const user = ctx.auth.getUserOrFail();
        const payload = await ctx.request.validateUsing(changeAdminPasswordValidator);

        if (!(await hash.verify(user.passwordHash, payload.current_password))) {
            throw new BusinessRuleException(
                ctx.i18n.t("messages.errors.profile.current_password_invalid", {}, "The current password is incorrect"),
                "profile.current_password.invalid",
                { field: "current_password" },
            );
        }
        if (payload.current_password === payload.password) {
            throw new BusinessRuleException(
                ctx.i18n.t("messages.errors.profile.password_unchanged", {}, "The new password must differ from the current one"),
                "profile.password.unchanged",
                { field: "password" },
            );
        }

        let revoked = 0;
        await withTenantTransaction(async (trx) => {
            user.useTransaction(trx);
            /** `withAuthFinder`'s beforeSave hook hashes the dirty password column. */
            user.passwordHash = payload.password;
            await user.save();
            await recordAudit({
                ctx,
                actorUserId: Number(user.id),
                action: "admin.profile.password_changed",
                entityKind: "user",
                entityId: user.id,
                trx,
            });
        });

        if (payload.revoke_other_sessions !== false) {
            const currentId = user.currentAccessToken?.identifier;
            const tokens = await User.accessTokens.all(user);
            for (const token of tokens) {
                if (currentId !== undefined && String(token.identifier) === String(currentId)) continue;
                revoked += await User.accessTokens.delete(user, token.identifier);
            }
            /** Other devices are signed out, so are the Composer editor sessions opened from them. */
            await revokeUserSessions(user.tenantId, user.id, "password");
        }

        return { data: { revoked_sessions: revoked } };
    }

    /** Whether another user of this shop already holds `value` in `column` (RLS scopes to the shop). */
    private async taken(column: "email" | "phone", value: string, self: User): Promise<boolean> {
        const clash = await User.query().where(column, value).whereNot("id", Number(self.id)).whereNull("deleted_at").first();
        return clash !== null;
    }

    private normalizePhone(ctx: HttpContext, raw: string): string {
        try {
            return phoneService.normalize(raw, PHONE_DEFAULT_COUNTRY);
        } catch (error) {
            if (error instanceof PhoneNormalizationError) {
                throw new BusinessRuleException(
                    ctx.i18n.t("messages.errors.profile.phone_invalid", {}, "That phone number is not valid"),
                    "profile.phone.invalid",
                    { field: "phone" },
                );
            }
            throw error;
        }
    }
}
