import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import { BusinessRuleException } from "#exceptions/domain_exceptions";
import PlatformUser from "#models/platform_user";
import {
    AVATAR_EXTNAMES,
    AVATAR_MAX_UPLOAD_MB,
    avatarUrls,
    deleteAvatarObjects,
    operatorAvatarPrefix,
    readStoredAvatar,
    storeAvatar,
    UnsupportedAvatarError,
} from "#services/avatar_storage";

/** `PlatformOperatorProfile`: the operator's identity, role and photo renditions. */
function profileOf(user: PlatformUser) {
    return {
        id: Number(user.id),
        email: user.email,
        name: user.name,
        role: user.role,
        avatar: avatarUrls(user.avatar),
    };
}

/** The operator the token belongs to, re-read so a photo written a moment ago is in it. */
async function freshOperator(ctx: HttpContext): Promise<PlatformUser> {
    return PlatformUser.query({ connection: "postgres_admin" }).where("id", String(ctx.platformUser!.id)).firstOrFail();
}

/** A 422 `E_BUSINESS_RULE` on the `avatar` field (`rule: profile.avatar.<rule>`), with the profile catalog's photo messages. */
function avatarError(ctx: HttpContext, key: string, fallback: string, rule: string): BusinessRuleException {
    return new BusinessRuleException(ctx.i18n.t(`messages.errors.profile.${key}`, {}, fallback), `profile.avatar.${rule}`, {
        field: "avatar",
    });
}

/**
 * The signed-in console operator's own profile (`/api/v1/platform/me`): who they are and their photo,
 * which shops see beside the operator's name on support tickets. Same pipeline as a staff account's
 * photo (`#services/avatar_storage`): WebP renditions in object storage, metadata stripped, the
 * previous set deleted once the row points at the new one.
 */
export default class PlatformMeController {
    /** `GET /api/v1/platform/me`. */
    async show(ctx: HttpContext) {
        return { data: profileOf(await freshOperator(ctx)) };
    }

    /** `PUT /api/v1/platform/me/avatar` — multipart field `avatar` (JPEG, PNG or WebP up to 5 MB). */
    async putAvatar(ctx: HttpContext) {
        const file = ctx.request.file("avatar", { size: `${AVATAR_MAX_UPLOAD_MB}mb`, extnames: AVATAR_EXTNAMES });
        if (!file || !file.tmpPath) throw avatarError(ctx, "avatar_required", "Choose a photo to upload.", "required");
        if (!file.isValid) {
            const tooLarge = file.errors.some((e) => e.type === "size");
            throw tooLarge
                ? avatarError(ctx, "avatar_too_large", "The photo must be 5 MB or smaller.", "too_large")
                : avatarError(ctx, "avatar_invalid", "The photo must be a JPEG, PNG or WebP image.", "invalid");
        }
        const operator = await freshOperator(ctx);
        let stored;
        try {
            stored = await storeAvatar(file.tmpPath, operatorAvatarPrefix(operator.id));
        } catch (error) {
            if (!(error instanceof UnsupportedAvatarError)) throw error;
            throw avatarError(ctx, "avatar_invalid", "The photo must be a JPEG, PNG or WebP image.", "invalid");
        }
        const previous = readStoredAvatar(operator.avatar);
        try {
            await db
                .connection("postgres_admin")
                .from("platform_users")
                .where("id", String(operator.id))
                .update({ avatar: JSON.stringify(stored), updated_at: DateTime.utc().toJSDate() });
        } catch (error) {
            await deleteAvatarObjects(stored);
            throw error;
        }
        await deleteAvatarObjects(previous);
        return { data: profileOf(await freshOperator(ctx)) };
    }

    /** `DELETE /api/v1/platform/me/avatar` — removes the photo (shops see initials again). */
    async deleteAvatar(ctx: HttpContext) {
        const operator = await freshOperator(ctx);
        const previous = readStoredAvatar(operator.avatar);
        if (previous !== null) {
            await db
                .connection("postgres_admin")
                .from("platform_users")
                .where("id", String(operator.id))
                .update({ avatar: null, updated_at: DateTime.utc().toJSDate() });
            await deleteAvatarObjects(previous);
        }
        return { data: profileOf(await freshOperator(ctx)) };
    }
}
