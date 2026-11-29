import type { HttpContext } from "@adonisjs/core/http";

import { PlanService } from "#services/platform/plan_service";
import { adminReorderValidator } from "#validators/admin/reorder_validator";
import { createPlanValidator, plansIndexValidator, updatePlanValidator } from "#validators/platform/plan_validator";

/**
 * Control-plane plan catalogue (thin — rules live in `PlanService`). Plans are global reference
 * data (no RLS). Every mutation writes `platform_audit_log`. Guarded by `platformAuth`.
 */
export default class PlatformPlansController {
    /** All plans ordered by `sort_order, id`, each with shop counts. Archived plans only with `?include_archived=1`. */
    async index(ctx: HttpContext) {
        const { include_archived: includeArchived } = await plansIndexValidator.validate(ctx.request.qs());
        return { data: await new PlanService().list(includeArchived === true) };
    }

    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(createPlanValidator);
        const plan = await new PlanService().create(ctx, payload);
        ctx.response.status(201);
        return { data: plan };
    }

    async update(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(updatePlanValidator);
        return { data: await new PlanService().update(ctx, Number(ctx.params.id), payload) };
    }

    /** Drag-and-drop display order: every active plan id in its new order. Returns the active list. */
    async reorder(ctx: HttpContext) {
        const { ids } = await ctx.request.validateUsing(adminReorderValidator);
        return { data: await new PlanService().reorder(ctx, ids) };
    }

    async archive(ctx: HttpContext) {
        return { data: await new PlanService().archive(ctx, Number(ctx.params.id)) };
    }

    async unarchive(ctx: HttpContext) {
        return { data: await new PlanService().unarchive(ctx, Number(ctx.params.id)) };
    }

    async destroy(ctx: HttpContext) {
        return { data: await new PlanService().destroy(ctx, Number(ctx.params.id)) };
    }
}
