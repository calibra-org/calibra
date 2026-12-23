import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";

import { isMemberRole } from "#authz/roles";
import { issueStaffSession } from "#controllers/staff/session_controller";
import Account from "#models/account";
import { recordAudit } from "#services/admin_audit_log_service";
import { consumeSignupHandoff, isPrefetchRequest } from "#services/auth/signup_handoff_service";
import { maskRecipient } from "#services/messaging/phone";
import { recordAuthEvent } from "#services/metrics/domain_metrics";
import { staffHandoffValidator } from "#validators/staff/staff_validator";

/** `{ errors: [{ message, code }] }` with `status`, from the auth catalog (the codes predate P2). */
function refuse(ctx: HttpContext, status: number, code: string, key: string, fallback: string) {
    return ctx.response
        .status(status)
        .send({ errors: [{ message: ctx.i18n.t(`messages.errors.auth.${key}`, {}, fallback), code }] });
}

/** A shop this young was just made by the signup that sent the person here (its token lives 20 minutes). */
const NEW_SHOP_MS = 30 * 60_000;

/**
 * The signup handoff exchange (P8.5 E6, moved to the staff surface in P2-auth, §5.1). After
 * self-serve signup (or after choosing a shop the phone already belongs to) the marketing page sends the browser to `<ADMIN_ORIGIN>/api/signup-handoff?code=`;
 * that admin route posts the code here server-side and writes the session from the answer.
 */
export default class StaffHandoffController {
    /**
     * `POST /api/v1/staff/auth/handoff/exchange` — consumes the `sgh_` code on `postgres_admin` (the code
     * names its shop and membership), re-checks that the membership is still a live one of a
     * live account, and mints a normal account token. Unknown → 404 `E_SIGNUP_HANDOFF_INVALID`, spent or
     * expired → 410 `E_SIGNUP_HANDOFF_EXPIRED`, membership gone → 403. A prefetch is `204`
     * and consumes nothing. Safe because signup resolves the account by a verified phone only
     * (`AccountService.resolveForSignup`, `SignupService.enter`): the code can only ever yield the account that proved it.
     */
    async exchange(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "no-store");
        if (isPrefetchRequest((name) => ctx.request.header(name))) return ctx.response.noContent();

        const { code } = await ctx.request.validateUsing(staffHandoffValidator);
        const consumed = await consumeSignupHandoff(code, ctx.request.ip());
        if (!consumed.ok) {
            recordAuthEvent("login_fail");
            return consumed.reason === "spent"
                ? refuse(ctx, 410, "E_SIGNUP_HANDOFF_EXPIRED", "signup_handoff_expired", "This sign-in link has expired.")
                : refuse(ctx, 404, "E_SIGNUP_HANDOFF_INVALID", "signup_handoff_invalid", "This sign-in link is not valid.");
        }

        const admin = db.connection("postgres_admin");
        const membership = (await admin
            .from("users as u")
            .join("tenants as t", "t.id", "u.tenant_id")
            .where("u.id", String(consumed.userId))
            .where("u.tenant_id", String(consumed.tenantId))
            .whereNull("u.deleted_at")
            .whereNull("t.deleted_at")
            .select("u.id", "u.role", "u.account_id", "t.slug", "t.name", "t.created_at")
            .first()) as {
            id: number | string;
            role: string;
            account_id: number | string | null;
            slug: string;
            name: string;
            created_at: Date;
        } | null;
        const account = membership?.account_id ? await Account.find(membership.account_id) : null;
        if (!membership || !isMemberRole(membership.role) || !account || account.deactivatedAt) {
            recordAuthEvent("login_locked");
            return refuse(ctx, 403, "E_FORBIDDEN_ADMIN", "forbidden_admin", "Only the shop's team can use the admin.");
        }

        await admin.transaction(async (trx) => {
            await recordAudit({
                ctx,
                actorUserId: Number(membership.id),
                action: "auth.signup_handoff",
                entityKind: "user",
                entityId: Number(membership.id),
                payload: {},
                tenantId: consumed.tenantId,
                trx,
            });
        });

        return issueStaffSession(account, {
            shop: { slug: membership.slug, name: membership.name },
            new_shop: Date.now() - new Date(membership.created_at).getTime() < NEW_SHOP_MS,
            owner_phone_masked: account.phone ? maskRecipient(account.phone) : null,
        });
    }
}
