import type { HttpContext } from "@adonisjs/core/http";
import vine from "@vinejs/vine";

import type Account from "#models/account";
import { AccountAdminService, applyAccountSearch, consoleAccountQuery } from "#services/platform/account_admin_service";
import { platformAccountsView } from "#table_views/platform/accounts";
import { platformResetAccountValidator, platformUpdateAccountValidator } from "#validators/team/team_validator";

const accountsListValidator = platformAccountsView.compileStrict({
    extras: {
        q: vine.string().trim().maxLength(120).optional(),
    },
});

/**
 * Console → Accounts (`docs/multi-workspace.md` §5.1): the global accounts behind every shop
 * membership. Thin: the rules live in `AccountAdminService`. Guarded by `platformAuth`; responses
 * are `no-store` (contacts, and once a one-time password).
 */
export default class PlatformAccountsController {
    /** `GET /api/v1/platform/accounts` — TableView + `q` (email, phone digits or name). */
    async index(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "private, no-store");
        const parsed = await accountsListValidator.validate(ctx.request.qs());
        const q = (parsed as { q?: string }).q?.trim() || undefined;
        const builder = consoleAccountQuery();
        applyAccountSearch(builder as never, q);
        const { data, meta } = await platformAccountsView.run(builder, parsed);
        return { data: await AccountAdminService.rows(data as Account[]), meta };
    }

    /** `GET /api/v1/platform/accounts/:id` — the account, its memberships and its shop usage. */
    async show(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "private, no-store");
        return { data: await AccountAdminService.show(ctx.params.id) };
    }

    /** `PATCH /api/v1/platform/accounts/:id` — `max_shops`, `deactivated`; same values write nothing. */
    async update(ctx: HttpContext) {
        const input = await ctx.request.validateUsing(platformUpdateAccountValidator);
        return { data: await AccountAdminService.update(ctx, ctx.params.id, input) };
    }

    /** `POST /api/v1/platform/accounts/:id/reset-credentials` — a one-time password; signs out everywhere. */
    async resetCredentials(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "no-store");
        const { reason } = await ctx.request.validateUsing(platformResetAccountValidator);
        return { data: await AccountAdminService.resetCredentials(ctx, ctx.params.id, reason) };
    }
}
