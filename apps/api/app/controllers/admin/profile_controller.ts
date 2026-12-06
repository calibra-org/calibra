import type { HttpContext } from "@adonisjs/core/http";

import { BusinessRuleException } from "#exceptions/domain_exceptions";
import { recordAudit } from "#services/admin_audit_log_service";
import {
    AVATAR_EXTNAMES,
    AVATAR_MAX_UPLOAD_MB,
    deleteAvatarObjects,
    readStoredAvatar,
    storeAvatar,
    UnsupportedAvatarError,
} from "#services/avatar_storage";
import { onCommit } from "#services/cache_invalidation";
import { ActorDirectory, actorEmail } from "#services/members/actor_directory";
import { withTenantTransaction } from "#services/tenant_context";
import AdminProfileTransformer from "#transformers/admin_profile_transformer";
import { resource } from "#transformers/api_envelope";
import { changeAdminPasswordValidator, updateAdminProfileValidator } from "#validators/admin/profile_validator";

/** A contact or password change on a membership row: those live on the global account now. */
function accountManaged(ctx: HttpContext, field: "email" | "phone" | "password"): BusinessRuleException {
    return new BusinessRuleException(
        ctx.i18n.t(
            "messages.errors.profile.account_managed",
            {},
            "Your email, mobile number and password are managed in your account.",
        ),
        "profile.account_managed",
        { field },
    );
}

/**
 * The signed-in member's own profile in this shop: read, edit the membership's display name, locale
 * and photo. Deleted when the account profile (`/staff/me`) lands; until then contacts and the
 * password are refused here because they belong to the account. Every route
 * acts on `ctx.auth.user` only — there is no id in the path, so one admin can never edit another.
 */
export default class AdminProfileController {
    /** GET /api/v1/admin/profile */
    async show(ctx: HttpContext) {
        const user = ctx.auth.getUserOrFail();
        await ActorDirectory.attachUsers([user]);
        return resource(AdminProfileTransformer.transform(user));
    }

    /**
     * PATCH /api/v1/admin/profile — partial update of the membership's own fields (display name,
     * locale). Same-value PATCH is a no-op (no write, no audit row, 200 with the current profile).
     * Email and mobile belong to the global account since the multi-shop cutover, so a change to
     * either is refused (422 `profile.account_managed`) until the account profile replaces this route;
     * an unchanged email and a `null` phone (what the profile reads) are accepted and ignored.
     */
    async update(ctx: HttpContext) {
        const user = ctx.auth.getUserOrFail();
        const payload = await ctx.request.validateUsing(updateAdminProfileValidator);
        await ActorDirectory.attachUsers([user]);

        const next: { displayName?: string | null; locale?: string } = {};
        if (payload.display_name !== undefined) {
            const value = payload.display_name === null || payload.display_name.length === 0 ? null : payload.display_name;
            if (value !== (user.displayName ?? null)) next.displayName = value;
        }
        if (payload.email !== undefined && payload.email.toLowerCase() !== (actorEmail(user) ?? "").toLowerCase()) {
            throw accountManaged(ctx, "email");
        }
        /**
         * The profile reads `phone: null` (a membership row carries none), so a `null` phone is the
         * unchanged value the admin's form echoes back on every save; only a number is a change.
         */
        if (payload.phone !== undefined && payload.phone !== null) throw accountManaged(ctx, "phone");
        if (payload.locale !== undefined && payload.locale !== user.locale) next.locale = payload.locale;

        if (Object.keys(next).length === 0) {
            return resource(AdminProfileTransformer.transform(user));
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
     * POST /api/v1/admin/profile/password — the password belongs to the global account since the
     * multi-shop cutover, so this answers 422 `profile.account_managed` until the account profile
     * replaces the route.
     */
    async changePassword(ctx: HttpContext) {
        await ctx.request.validateUsing(changeAdminPasswordValidator);
        throw accountManaged(ctx, "password");
    }

    /**
     * POST /api/v1/admin/profile/avatar — multipart, field `avatar`. Uploads or replaces the
     * signed-in admin's photo: JPEG / PNG / WebP up to {@link AVATAR_MAX_UPLOAD_MB} MB, center-cropped
     * to 64 / 128 / 256px WebP squares in the media bucket. The previous photo's objects are deleted
     * once the new one is committed; if the request rolls back, the new objects are deleted instead.
     */
    async uploadAvatar(ctx: HttpContext) {
        const user = ctx.auth.getUserOrFail();
        await ActorDirectory.attachUsers([user]);
        const file = ctx.request.file("avatar", { size: `${AVATAR_MAX_UPLOAD_MB}mb`, extnames: AVATAR_EXTNAMES });
        if (file === null) {
            throw new BusinessRuleException(
                ctx.i18n.t("messages.errors.profile.avatar_required", {}, "Choose a photo to upload."),
                "profile.avatar.required",
                { field: "avatar" },
            );
        }
        if (!file.isValid || !file.tmpPath) {
            const tooLarge = (file.errors ?? []).some((error) => error.type === "size");
            throw new BusinessRuleException(
                tooLarge
                    ? ctx.i18n.t("messages.errors.profile.avatar_too_large", {}, "The photo must be 5 MB or smaller.")
                    : ctx.i18n.t("messages.errors.profile.avatar_invalid", {}, "The photo must be a JPEG, PNG or WebP image."),
                tooLarge ? "profile.avatar.too_large" : "profile.avatar.invalid",
                { field: "avatar" },
            );
        }

        let stored;
        try {
            stored = await storeAvatar(file.tmpPath, user.tenantId, user.id);
        } catch (error) {
            if (!(error instanceof UnsupportedAvatarError)) throw error;
            throw new BusinessRuleException(
                ctx.i18n.t("messages.errors.profile.avatar_invalid", {}, "The photo must be a JPEG, PNG or WebP image."),
                "profile.avatar.invalid",
                { field: "avatar" },
            );
        }

        const previous = readStoredAvatar(user.avatar);
        await withTenantTransaction(async (trx) => {
            trx.after("rollback", () => deleteAvatarObjects(stored));
            user.useTransaction(trx);
            user.avatar = stored;
            await user.save();
            await recordAudit({
                ctx,
                actorUserId: Number(user.id),
                action: previous === null ? "admin.profile.avatar_added" : "admin.profile.avatar_replaced",
                entityKind: "user",
                entityId: user.id,
                trx,
            });
            onCommit(() => deleteAvatarObjects(previous), trx);
        });

        return resource(AdminProfileTransformer.transform(user));
    }

    /**
     * DELETE /api/v1/admin/profile/avatar — removes the photo (the panels fall back to initials) and
     * deletes its objects after commit. Removing when there is no photo is a no-op (no audit row).
     */
    async removeAvatar(ctx: HttpContext) {
        const user = ctx.auth.getUserOrFail();
        await ActorDirectory.attachUsers([user]);
        const previous = readStoredAvatar(user.avatar);
        if (previous === null) return resource(AdminProfileTransformer.transform(user));

        await withTenantTransaction(async (trx) => {
            user.useTransaction(trx);
            user.avatar = null;
            await user.save();
            await recordAudit({
                ctx,
                actorUserId: Number(user.id),
                action: "admin.profile.avatar_removed",
                entityKind: "user",
                entityId: user.id,
                trx,
            });
            onCommit(() => deleteAvatarObjects(previous), trx);
        });

        return resource(AdminProfileTransformer.transform(user));
    }
}
