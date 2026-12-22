import type { HttpContext } from "@adonisjs/core/http";

import { AccountShopService } from "#services/accounts/account_shop_service";
import { staffShopsSummary } from "#services/accounts/staff_shops_summary";
import { spendSignupBucket } from "#services/platform/signup_verification_service";
import { createShopValidator } from "#validators/team/team_validator";

/**
 * `POST /api/v1/staff/shops { name, slug }` (`docs/multi-workspace.md` §3.9, §5.1): a signed-in
 * account with a verified phone opens another shop from the shop switcher, under the per-account cap,
 * on the same 14-day trial as signup. The rules live in `AccountShopService`. Besides `shopCreate`
 * (3 an hour per account, on the route) it spends signup's per-IP create budgets (5 an hour, 10 a
 * day), after validation, so a malformed form costs nothing.
 */
export default class StaffShopsController {
    async store(ctx: HttpContext) {
        const input = await ctx.request.validateUsing(createShopValidator);
        await spendSignupBucket("signupCreate", ctx.request.ip());
        await spendSignupBucket("signupCreateDay", ctx.request.ip());
        const created = await AccountShopService.createShop(ctx.account!.id, {
            name: input.name,
            slug: input.slug,
            shopKind: input.shop_kind,
            withSamples: input.with_samples,
        });
        ctx.response.status(201);
        return { data: created };
    }

    /**
     * `GET /api/v1/staff/shops/summary`: every shop of the account with its address, status, plan and
     * headline numbers, each number blanked where the member's role can't read it in that shop.
     */
    async summary(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "private, no-store");
        return staffShopsSummary(Number(ctx.account!.id), ctx.accountImpersonation ?? null);
    }
}
