import type { HttpContext } from "@adonisjs/core/http";
import hash from "@adonisjs/core/services/hash";
import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import { BusinessRuleException } from "#exceptions/domain_exceptions";
import Account from "#models/account";
import { AccountProfileService, assertCurrentPassword, invalidateAccountView } from "#services/accounts/account_profile_service";
import { AccountService } from "#services/accounts/account_service";
import { staffError, staffThrottled } from "#services/accounts/staff_errors";
import { staffMe } from "#services/accounts/staff_me";
import { ReauthService } from "#services/auth/reauth_service";
import {
    accountAvatarPrefix,
    AVATAR_EXTNAMES,
    AVATAR_MAX_UPLOAD_MB,
    deleteAvatarObjects,
    readStoredAvatar,
    storeAvatar,
    UnsupportedAvatarError,
} from "#services/avatar_storage";
import { OtpThrottledError } from "#services/otp_service";
import { staffAccountObject } from "#transformers/staff_account_transformer";
import {
    staffEmailChangeValidator,
    staffEmailConfirmValidator,
    staffPasswordValidator,
    staffPhoneChangeValidator,
    staffPhoneConfirmValidator,
    staffProfileValidator,
} from "#validators/staff/staff_validator";

function admin() {
    return db.connection("postgres_admin");
}

/** The signed-in account re-read with its credentials (`ctx.account` is the middleware's copy). */
async function freshAccount(ctx: HttpContext): Promise<Account> {
    return Account.query({ client: admin() }).where("id", String(ctx.account!.id)).firstOrFail();
}

/** Runs a code step, answering a throttle as 429. */
async function withThrottle<T>(ctx: HttpContext, run: () => Promise<T>) {
    try {
        return await run();
    } catch (error) {
        if (error instanceof OtpThrottledError) return staffThrottled(ctx, error);
        throw error;
    }
}

/**
 * The signed-in person's account (`/api/v1/staff/me`, `docs/multi-workspace.md` §5.1): one profile
 * for every shop. Every route but `GET` refuses a console impersonation token (403
 * `E_IMPERSONATION_SCOPE`, `accountAuth`). Nothing here takes an id: an account only ever edits itself.
 */
export default class StaffMeController {
    /** `GET /api/v1/staff/me` — the account, its shops (the switcher), pending invitations and the cap meter. */
    async show(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "private, no-store");
        return { data: await staffMe(ctx.account!, ctx.accountImpersonation ?? null) };
    }

    /** `PATCH /api/v1/staff/me` — display name and locale; a same-value write is a no-op. */
    async update(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(staffProfileValidator);
        await AccountProfileService.updateProfile(ctx.account!.id, {
            displayName: payload.display_name,
            locale: payload.locale,
        });
        return { data: staffAccountObject(await freshAccount(ctx)) };
    }

    /**
     * `POST /api/v1/staff/me/password` — the current password (or a fresh single-use `reauth_token`
     * from `POST /staff/auth/reauth`, which is how a phone-only owner sets a first password), then
     * `AccountService.setPassword` with this token kept: every other device of the account is signed
     * out and its editors closed. A missing, spent or foreign proof is 403 `E_REAUTH_REQUIRED`.
     */
    async password(ctx: HttpContext) {
        const {
            current_password: current,
            reauth_token: reauthToken,
            password,
        } = await ctx.request.validateUsing(staffPasswordValidator);
        const account = await freshAccount(ctx);
        if (reauthToken !== undefined) {
            await ReauthService.consume(reauthToken, account.id, String(ctx.accountToken!.identifier));
        } else {
            await assertCurrentPassword(account, current ?? "");
        }
        if (await hash.use("scrypt").verify(account.passwordHash, password)) {
            throw staffError(
                ctx,
                "E_PASSWORD_UNCHANGED",
                "password_unchanged",
                "The new password must differ from the current one.",
                422,
                {
                    field: "password",
                },
            );
        }
        await AccountService.setPassword(account.id, password, {
            reason: "password",
            keepTokenId: String(ctx.accountToken!.identifier),
        });
        return { data: { changed: true } };
    }

    /**
     * `PUT /api/v1/staff/me/avatar` — multipart field `avatar` (JPEG, PNG or WebP up to 5 MB), stored as
     * WebP renditions under `accounts/{id}/avatar/`; the previous photo's objects are deleted after the
     * row points at the new ones.
     */
    async putAvatar(ctx: HttpContext) {
        const file = ctx.request.file("avatar", { size: `${AVATAR_MAX_UPLOAD_MB}mb`, extnames: AVATAR_EXTNAMES });
        if (!file || !file.tmpPath) {
            throw staffAvatarError(ctx, "avatar_required", "Choose a photo to upload.", "required");
        }
        if (!file.isValid) {
            const tooLarge = file.errors.some((e) => e.type === "size");
            throw tooLarge
                ? staffAvatarError(ctx, "avatar_too_large", "The photo must be 5 MB or smaller.", "too_large")
                : staffAvatarError(ctx, "avatar_invalid", "The photo must be a JPEG, PNG or WebP image.", "invalid");
        }
        const account = await freshAccount(ctx);
        let stored;
        try {
            stored = await storeAvatar(file.tmpPath, accountAvatarPrefix(account.id));
        } catch (error) {
            if (!(error instanceof UnsupportedAvatarError)) throw error;
            throw staffAvatarError(ctx, "avatar_invalid", "The photo must be a JPEG, PNG or WebP image.", "invalid");
        }
        const previous = readStoredAvatar(account.avatar);
        try {
            await admin()
                .from("accounts")
                .where("id", String(account.id))
                .update({ avatar: JSON.stringify(stored), updated_at: DateTime.utc().toJSDate() });
        } catch (error) {
            await deleteAvatarObjects(stored);
            throw error;
        }
        await deleteAvatarObjects(previous);
        await invalidateAccountView([account.id]);
        return { data: staffAccountObject(await freshAccount(ctx)) };
    }

    /** `DELETE /api/v1/staff/me/avatar` — removes the photo (the panels fall back to initials). */
    async deleteAvatar(ctx: HttpContext) {
        const account = await freshAccount(ctx);
        const previous = readStoredAvatar(account.avatar);
        if (previous !== null) {
            await admin()
                .from("accounts")
                .where("id", String(account.id))
                .update({ avatar: null, updated_at: DateTime.utc().toJSDate() });
            await deleteAvatarObjects(previous);
            await invalidateAccountView([account.id]);
        }
        return { data: staffAccountObject(await freshAccount(ctx)) };
    }

    /**
     * `POST /api/v1/staff/me/email` — the new address with the current password or a fresh `reauth_token`
     * (like {@link password}); a code goes to the new address.
     */
    async requestEmail(ctx: HttpContext) {
        const {
            email,
            current_password: currentPassword,
            reauth_token: reauthToken,
        } = await ctx.request.validateUsing(staffEmailChangeValidator);
        const proof =
            reauthToken === undefined
                ? { currentPassword: currentPassword ?? "" }
                : { reauthToken, accessTokenId: String(ctx.accountToken!.identifier) };
        return withThrottle(ctx, async () => {
            const sent = await AccountProfileService.requestContactChange(ctx.account!.id, "email", { value: email, proof });
            return ctx.response.status(202).send({ data: { destination: sent.destination, expires_in: sent.expiresIn } });
        });
    }

    /** `POST /api/v1/staff/me/email/confirm` — the code; the email changes and is marked verified. */
    async confirmEmail(ctx: HttpContext) {
        const { email, code } = await ctx.request.validateUsing(staffEmailConfirmValidator);
        return withThrottle(ctx, async () => {
            await AccountProfileService.confirmContactChange(ctx.account!.id, "email", { value: email, code });
            return { data: staffAccountObject(await freshAccount(ctx)) };
        });
    }

    /** `POST /api/v1/staff/me/phone` — current password + new mobile number; a code goes to it by SMS. */
    async requestPhone(ctx: HttpContext) {
        const { phone, current_password: currentPassword } = await ctx.request.validateUsing(staffPhoneChangeValidator);
        return withThrottle(ctx, async () => {
            const sent = await AccountProfileService.requestContactChange(ctx.account!.id, "phone", {
                value: phone,
                proof: { currentPassword },
            });
            return ctx.response.status(202).send({ data: { destination: sent.destination, expires_in: sent.expiresIn } });
        });
    }

    /** `POST /api/v1/staff/me/phone/confirm` — the code; the phone changes and is marked verified. */
    async confirmPhone(ctx: HttpContext) {
        const { phone, code } = await ctx.request.validateUsing(staffPhoneConfirmValidator);
        return withThrottle(ctx, async () => {
            await AccountProfileService.confirmContactChange(ctx.account!.id, "phone", { value: phone, code });
            return { data: staffAccountObject(await freshAccount(ctx)) };
        });
    }
}

/** A 422 `E_BUSINESS_RULE` on the `avatar` field (`rule: profile.avatar.<rule>`), with the profile catalog's photo messages. */
function staffAvatarError(ctx: HttpContext, key: string, fallback: string, rule: string): BusinessRuleException {
    return new BusinessRuleException(ctx.i18n.t(`messages.errors.profile.${key}`, {}, fallback), `profile.avatar.${rule}`, {
        field: "avatar",
    });
}
