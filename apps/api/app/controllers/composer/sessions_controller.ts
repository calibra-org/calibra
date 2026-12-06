import type { HttpContext } from "@adonisjs/core/http";
import vine from "@vinejs/vine";

import { ComposerRuleException } from "#exceptions/domain_exceptions";
import ComposerLock from "#models/composer_lock";
import User from "#models/user";
import { composableTemplate } from "#services/composer/design_service";
import { auditComposer, editorOf } from "#services/composer/editor_context";
import { consumeHandoff } from "#services/composer/handoff_service";
import { createSession, revokeSession, sessionExpiresAt } from "#services/composer/session_service";
import { ActorDirectory } from "#services/members/actor_directory";
import { isDesigner } from "#services/members/designer";
import { adminOrigin } from "#services/platform/admin_url";
import { currentTenantId } from "#services/tenant_context";
import { toComposerUser } from "#transformers/composer_transformer";

const exchangeValidator = vine.compile(
    vine.object({ token: vine.string().trim().maxLength(80), origin: vine.string().trim().maxLength(255) }),
);

/** `https://host[:port]` of a URL or origin string, lower-cased; `null` when it is not one. */
function originOf(value: string): string | null {
    try {
        const url = new URL(value);
        return url.protocol === "https:" || url.protocol === "http:" ? url.origin.toLowerCase() : null;
    } catch {
        return null;
    }
}

/**
 * Editor sessions on the shop domain. The shop's `/__editor/start` route handler exchanges the
 * admin's one-time handoff token here SERVER-SIDE (tenant from its own Host) and stores the returned
 * session token in an httpOnly, Secure, SameSite=Strict, host-only cookie.
 */
/** The editor's user with its account label stamped, so the lock and header can name them. */
async function withLabel(user: User): Promise<User> {
    await ActorDirectory.attachUsers([user]);
    return user;
}

export default class ComposerSessionsController {
    /**
     * `POST /api/v1/composer/sessions` — consume a handoff token (single use, 60 seconds, bound to
     * this tenant; another shop's token is unknown here), re-check that the user owns this shop, start
     * an editor session. Unknown → 404, spent or expired → 410, both with one generic message.
     */
    async store(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "no-store");
        const { token, origin } = await ctx.request.validateUsing(exchangeValidator);
        const { template } = await composableTemplate(ctx);
        const tenantId = currentTenantId();
        /**
         * Browser binding: the start request must have come from the admin (its launch page posts
         * the token), never from a link someone forwarded. Every shop's admin is one origin now
         * (`docs/multi-workspace.md` §2.1), so the shop binding is the token's own: it is bound to
         * this tenant and unknown anywhere else. Checked before the token is spent.
         */
        if (originOf(origin) === null || originOf(origin) !== originOf(adminOrigin())) {
            throw new ComposerRuleException(
                "E_COMPOSER_HANDOFF_ORIGIN",
                ctx.i18n.t("messages.errors.composer.handoff_invalid", {}, "This editing link is not valid."),
                403,
            );
        }
        const consumed = await consumeHandoff(token, tenantId, ctx.request.ip());
        if (!consumed.ok) {
            const spent = consumed.reason === "spent";
            throw new ComposerRuleException(
                spent ? "E_COMPOSER_HANDOFF_EXPIRED" : "E_COMPOSER_HANDOFF_INVALID",
                spent
                    ? ctx.i18n.t("messages.errors.composer.handoff_expired", {}, "This editing link has expired.")
                    : ctx.i18n.t("messages.errors.composer.handoff_invalid", {}, "This editing link is not valid."),
                spent ? 410 : 404,
            );
        }
        const user = await User.find(consumed.userId);
        if (!user || !(await isDesigner(user, tenantId))) {
            throw new ComposerRuleException(
                "E_COMPOSER_FORBIDDEN",
                ctx.i18n.t("messages.errors.composer.forbidden", {}, "Only the shop's owners and admins can design this shop."),
                403,
            );
        }
        const { token: sessionToken, session } = await createSession(Number(user.id), template, ctx.request.header("user-agent"));
        await auditComposer(
            ctx,
            "composer.session.start",
            null,
            { session_id: Number(session.id), page: consumed.page },
            Number(user.id),
        );
        ctx.response.status(201);
        return {
            data: {
                session_token: sessionToken,
                expires_at: sessionExpiresAt(session).toISO()!,
                page: consumed.page,
                template,
                user: toComposerUser(await withLabel(user)),
            },
        };
    }

    /** `GET /api/v1/composer/session` — who is editing, until when, which template. */
    async show(ctx: HttpContext) {
        const { session, user } = editorOf(ctx);
        const { shopName } = await composableTemplate(ctx);
        return {
            data: {
                expires_at: sessionExpiresAt(session).toISO()!,
                template: session.templateKey,
                shop_name: shopName,
                user: toComposerUser(await withLabel(user)),
            },
        };
    }

    /** `DELETE /api/v1/composer/session` — exit: revoke the session and release its lock. */
    async destroy(ctx: HttpContext) {
        const { session } = editorOf(ctx);
        await revokeSession(session, "exit");
        await ComposerLock.query().where("session_id", String(session.id)).where("tenant_id", String(session.tenantId)).delete();
        await auditComposer(ctx, "composer.session.end", null, { session_id: Number(session.id) });
        return ctx.response.status(204);
    }
}
