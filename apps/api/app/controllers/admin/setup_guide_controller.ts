import type { HttpContext } from "@adonisjs/core/http";

import { SetupGuideService } from "#services/setup_guide/setup_guide_service";
import { setupGuideValidator } from "#validators/admin/setup_guide_validator";

/** The first steps of a new shop, on top of the dashboard (`apps/api/AGENTS.md`, "Setup guide"). */
export default class AdminSetupGuideController {
    /** `GET /api/v1/admin/setup-guide`: the caller's steps, what is left of the samples, and the shop's state. */
    async show(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "private, no-store");
        return { data: await SetupGuideService.read(ctx) };
    }

    /** `PATCH /api/v1/admin/setup-guide { dismissed }`: hide it or bring it back; answers the guide. */
    async update(ctx: HttpContext) {
        const { dismissed } = await ctx.request.validateUsing(setupGuideValidator);
        await SetupGuideService.setDismissed(dismissed);
        return { data: await SetupGuideService.read(ctx) };
    }
}
