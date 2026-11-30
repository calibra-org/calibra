import type { HttpContext } from "@adonisjs/core/http";

import { ComposerRuleException } from "#exceptions/domain_exceptions";
import type ComposerSession from "#models/composer_session";
import type User from "#models/user";
import { recordAudit } from "#services/admin_audit_log_service";
import { assertLockHeld, TAB_ID } from "#services/composer/lock_service";

/** The header carrying the editor tab's id (one browser tab holds the lock, not the session). */
export const TAB_HEADER = "x-composer-tab";

/** The editor session + user the `composerSession` middleware attached. */
export function editorOf(ctx: HttpContext): { session: ComposerSession; user: User } {
    if (!ctx.composer) throw new Error("composerSession middleware is not mounted on this route");
    return ctx.composer;
}

/** The request's tab id; a write without a well-formed one is refused. */
export function tabIdOf(ctx: HttpContext): string {
    const raw = String(ctx.request.header(TAB_HEADER) ?? "");
    if (!TAB_ID.test(raw)) {
        throw new ComposerRuleException("E_COMPOSER_TAB", "A valid X-Composer-Tab header is required.", 400);
    }
    return raw.toLowerCase();
}

/**
 * Every write re-checks the lock under `FOR UPDATE` in its own transaction: taken over → 409
 * `E_COMPOSER_LOCK_LOST` with who has it now; nobody holds it (never acquired, or expired) → 423
 * `E_COMPOSER_NO_LOCK` (the editor re-acquires and retries).
 */
export async function requireLock(ctx: HttpContext, template: string): Promise<void> {
    const { session } = editorOf(ctx);
    const held = await assertLockHeld(template, session, tabIdOf(ctx));
    if (held.ok) return;
    if (held.lost) {
        throw new ComposerRuleException(
            "E_COMPOSER_LOCK_LOST",
            ctx.i18n.t("messages.errors.composer.lock_lost", { name: held.lost.name }, "Someone else took over editing."),
            409,
            { holder: held.lost },
        );
    }
    throw new ComposerRuleException(
        "E_COMPOSER_NO_LOCK",
        ctx.i18n.t("messages.errors.composer.no_lock", {}, "Open the editor again to continue editing."),
        423,
    );
}

/** Audits a Composer action with the editor as the actor (`entity_kind: storefront_design`). */
export async function auditComposer(
    ctx: HttpContext,
    action: string,
    entityId: bigint | number | null,
    payload: Record<string, unknown> = {},
    actorUserId?: bigint | number,
): Promise<void> {
    await recordAudit({
        ctx,
        actorUserId: actorUserId ?? (ctx.composer ? Number(ctx.composer.user.id) : null),
        action,
        entityKind: "storefront_design",
        entityId,
        payload,
    });
}
