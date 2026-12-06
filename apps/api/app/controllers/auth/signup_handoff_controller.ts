import type { HttpContext } from "@adonisjs/core/http";
import vine from "@vinejs/vine";
import { DateTime } from "luxon";

import { isLiveMember } from "#authz/roles";
import User from "#models/user";
import { recordAudit } from "#services/admin_audit_log_service";
import { consumeSignupHandoff, isPrefetchRequest } from "#services/auth/signup_handoff_service";
import { isAccountActive } from "#services/members/account_status";
import { maskRecipient } from "#services/messaging/phone";
import { recordAuthEvent } from "#services/metrics/domain_metrics";
import { tenantRequestStats } from "#services/platform/tenant_request_stats";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { resolveTenantByRef } from "#services/tenant_resolver";
import UserTransformer from "#transformers/user_transformer";

const exchangeValidator = vine.compile(vine.object({ code: vine.string().trim().maxLength(80) }));

/** `{ errors: [{ message, code }] }` with `status`. */
function refuse(ctx: HttpContext, status: number, code: string, key: string, fallback: string) {
    return ctx.response
        .status(status)
        .send({ errors: [{ message: ctx.i18n.t(`messages.errors.auth.${key}`, {}, fallback), code }] });
}

/**
 * The signup handoff exchange (P8.5, E6). Right after self-serve signup the marketing page sends the
 * browser to `<slug>.admin.<domain>/api/signup-handoff?code=sgh_…`; that admin route handler posts
 * the code here SERVER-SIDE with the shop from its own Host and writes the session cookies from the
 * answer. The code is single use, lives 120 seconds and is bound to its shop.
 */
export default class SignupHandoffController {
    /**
     * `POST /api/v1/auth/handoff/exchange` — consume the code on the tenant request transaction (a
     * code of another shop is unknown here: 404), re-check that its membership is still a live owner or
     * admin of this shop whose account is not deactivated (403; P2 replaces this route with the staff handoff), and mint a normal 30-day owner token (no impersonation). A spent or expired code is
     * 410. A request marked as a prefetch is answered 204 and consumes nothing, so a link preview or
     * a speculative load can never burn the one-time code.
     */
    async store(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "no-store");
        if (isPrefetchRequest((name) => ctx.request.header(name))) return ctx.response.noContent();

        const { code } = await ctx.request.validateUsing(exchangeValidator);
        const tenantId = currentTenantId();
        const consumed = await consumeSignupHandoff(code, tenantId, ctx.request.ip());
        if (!consumed.ok) {
            recordAuthEvent("login_fail");
            return consumed.reason === "spent"
                ? refuse(ctx, 410, "E_SIGNUP_HANDOFF_EXPIRED", "signup_handoff_expired", "This sign-in link has expired.")
                : refuse(ctx, 404, "E_SIGNUP_HANDOFF_INVALID", "signup_handoff_invalid", "This sign-in link is not valid.");
        }

        const user = (await User.query()
            .where("id", consumed.userId)
            .where("tenant_id", String(tenantId))
            .first()) as User | null;
        if (!user || !isLiveMember(user, "admin") || !(await isAccountActive(user.accountId))) {
            recordAuthEvent("login_locked");
            return refuse(ctx, 403, "E_FORBIDDEN_ADMIN", "forbidden_admin", "Only the shop's team can use the admin.");
        }

        user.lastLoginAt = DateTime.utc();
        await user.save();
        const token = await User.accessTokens.create(user);
        recordAuthEvent("login_success");
        tenantRequestStats.recordAdminLogin(Number(tenantId));
        await recordAudit({
            ctx,
            actorUserId: Number(user.id),
            action: "auth.signup_handoff",
            entityKind: "user",
            entityId: Number(user.id),
            payload: {},
        });

        const tenant = await resolveTenantByRef(String(tenantId));
        /** The membership carries no phone: the masked one is the account's (a column the runtime role may read). */
        const account = (await currentTrx().from("accounts").where("id", String(user.accountId)).select("phone").first()) as {
            phone: string | null;
        } | null;
        return {
            data: {
                user: new UserTransformer(user).toObject(),
                token: {
                    type: "bearer",
                    value: token.value!.release(),
                    expires_at: token.expiresAt?.toISOString() ?? null,
                },
                shop: { slug: tenant?.slug ?? "", name: tenant?.name ?? "" },
                owner_phone_masked: account?.phone ? maskRecipient(account.phone) : null,
            },
        };
    }
}
