import type { HttpContext } from "@adonisjs/core/http";

import { ComposerRuleException } from "#exceptions/domain_exceptions";
import { composableTemplate } from "#services/composer/design_service";
import { auditComposer, editorOf, tabIdOf } from "#services/composer/editor_context";
import { acquireLock, assertLockHeld, lockView, releaseLock, takeOverLock } from "#services/composer/lock_service";

/**
 * The soft edit lock (one editor tab at a time per shop template). The tab is named by the
 * `X-Composer-Tab` header. A second editor is told who holds it (423) and opens read-only; taking
 * over is explicit and audited; the previous holder learns on its next heartbeat or save (409).
 */
export default class ComposerLockController {
    /** `POST /api/v1/composer/lock` — acquire (or refresh our own). 423 `E_COMPOSER_LOCKED` when held. */
    async acquire(ctx: HttpContext) {
        const { session } = editorOf(ctx);
        const tab = tabIdOf(ctx);
        const { template } = await composableTemplate(ctx);
        const outcome = await acquireLock(template, session, tab);
        if (!outcome.ok) {
            throw new ComposerRuleException(
                "E_COMPOSER_LOCKED",
                ctx.i18n.t("messages.errors.composer.locked", { name: outcome.holder.name }, "Someone else is editing."),
                423,
                { holder: outcome.holder },
            );
        }
        return { data: await lockView(outcome.lock, session, tab) };
    }

    /** `POST /api/v1/composer/lock/heartbeat` — keep it; 409 `E_COMPOSER_LOCK_LOST` after a takeover. */
    async heartbeat(ctx: HttpContext) {
        const { session } = editorOf(ctx);
        const tab = tabIdOf(ctx);
        const { template } = await composableTemplate(ctx);
        const held = await assertLockHeld(template, session, tab);
        if (held.ok) return { data: await lockView(held.lock, session, tab) };
        if (held.lost) {
            throw new ComposerRuleException(
                "E_COMPOSER_LOCK_LOST",
                ctx.i18n.t("messages.errors.composer.lock_lost", { name: held.lost.name }, "Someone else took over editing."),
                409,
                { holder: held.lost },
            );
        }
        /** Expired with nobody else on it (a sleeping laptop): take it back quietly. */
        const outcome = await acquireLock(template, session, tab);
        if (!outcome.ok)
            throw new ComposerRuleException("E_COMPOSER_LOCKED", "Someone else is editing.", 423, { holder: outcome.holder });
        return { data: await lockView(outcome.lock, session, tab) };
    }

    /** `POST /api/v1/composer/lock/takeover` — move the lock to this tab (audited when someone held it). */
    async takeover(ctx: HttpContext) {
        const { session } = editorOf(ctx);
        const tab = tabIdOf(ctx);
        const { template } = await composableTemplate(ctx);
        const { lock, previous } = await takeOverLock(template, session, tab);
        if (previous) {
            await auditComposer(ctx, "composer.lock.takeover", null, { from_user_id: previous.user_id, template });
        }
        return { data: await lockView(lock, session, tab) };
    }

    /** `DELETE /api/v1/composer/lock` — release when this tab holds it (exit, page hide). */
    async release(ctx: HttpContext) {
        const { session } = editorOf(ctx);
        const tab = tabIdOf(ctx);
        const { template } = await composableTemplate(ctx);
        await releaseLock(template, session, tab);
        return ctx.response.status(204);
    }
}
