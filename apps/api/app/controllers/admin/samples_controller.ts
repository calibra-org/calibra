import type { HttpContext } from "@adonisjs/core/http";

import { recordAudit } from "#services/admin_audit_log_service";
import { SampleDataService } from "#services/samples/sample_data_service";
import { adminSamplesValidator } from "#validators/admin/samples_validator";

/** The sample data a new shop starts with (`docs/samples.md`): what is left of it, adding and removing it. */
export default class AdminSamplesController {
    /** `GET /api/v1/admin/samples`. The dashboard polls it while the state is `pending`. */
    async show() {
        return { data: await SampleDataService.status() };
    }

    /** `POST /api/v1/admin/samples`: a pack of the chosen kind, for a shop that has no samples and no order of its own. */
    async store(ctx: HttpContext) {
        const { kind } = await ctx.request.validateUsing(adminSamplesValidator);
        const { status, started } = await SampleDataService.add(kind);
        if (started) await recordAudit({ ctx, action: "samples.add", entityKind: "shop", entityId: null, payload: { kind } });
        return ctx.response.status(202).send({ data: status });
    }

    /**
     * `DELETE /api/v1/admin/samples`: removes everything still marked. What the owner edited, or a real
     * order names, stays. Repeating it removes nothing and answers the same state.
     */
    async destroy(ctx: HttpContext) {
        const result = await SampleDataService.remove();
        const { removed, kept } = result;
        if (Object.values(removed).some((count) => count > 0)) {
            await recordAudit({ ctx, action: "samples.remove", entityKind: "shop", entityId: null, payload: { removed, kept } });
        }
        return { data: result };
    }
}
