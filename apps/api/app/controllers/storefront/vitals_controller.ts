import type { HttpContext } from "@adonisjs/core/http";

import { recordVitals } from "#services/audience/vitals_ingest";
import { maybeTenantId } from "#services/tenant_context";
import { vitalsValidator } from "#validators/storefront/vitals_validator";

/**
 * Real-user Web Vitals for the Audience report's Speed card. Called only by the storefront BFF
 * (`apps/web` `/api/visit`, beacon kind `v`), which classifies the device and forwards the batch.
 *
 * Always `204`: bots, sampled-out visitors and requests with no shop are dropped silently. A
 * malformed payload is a `422` (a BFF bug, not a visitor).
 */
export default class VitalsController {
    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(vitalsValidator);
        if (maybeTenantId() === null) return ctx.response.noContent();
        await recordVitals({
            visitorId: payload.visitor_id,
            device: payload.device,
            connection: payload.connection ?? null,
            userAgent: payload.user_agent ?? null,
            metrics: payload.metrics.map((metric) => ({
                name: metric.name,
                value: metric.value,
                id: metric.id,
                path: metric.path,
                nav: metric.nav ?? null,
                target: metric.target ?? null,
            })),
        });
        return ctx.response.noContent();
    }
}
