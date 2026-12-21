import type { HttpContext } from "@adonisjs/core/http";

import { PlatformError } from "#exceptions/platform_error";
import * as incidents from "#services/support/console_incidents";
import { pathId } from "#services/support/operator_context";
import { supportReport } from "#services/support/support_reports";
import {
    featureListValidator,
    featureValidator,
    incidentListValidator,
    incidentUpdateValidator,
    incidentValidator,
    reportValidator,
} from "#validators/platform/support_validator";

const DAY_MS = 86_400_000;

/**
 * Console → Support: incidents (create, edit, post an update that reaches every affected shop,
 * delete an unused one), the feature-request tracker with its +1 count, and the reports
 * (`docs/support.md` §3). Writes are audited on the platform log by the services.
 */
export default class PlatformSupportIncidentsController {
    async incidents(ctx: HttpContext) {
        const q = await incidentListValidator.validate(ctx.request.qs());
        return { data: await incidents.listIncidents(q) };
    }

    async showIncident(ctx: HttpContext) {
        return { data: await incidents.incidentPayload(pathId(ctx.params.id, "E_INCIDENT_NOT_FOUND")) };
    }

    async storeIncident(ctx: HttpContext) {
        const body = await ctx.request.validateUsing(incidentValidator);
        if (!body.title) throw new PlatformError(422, "E_VALIDATION_ERROR", "Required", { field: "title", rule: "required" });
        ctx.response.status(201);
        return {
            data: await incidents.createIncident(ctx, {
                title: body.title,
                body: body.body,
                status: body.status,
                affectedCategories: body.affected_categories,
            }),
        };
    }

    async updateIncident(ctx: HttpContext) {
        const body = await ctx.request.validateUsing(incidentValidator);
        return incidents.updateIncident(ctx, pathId(ctx.params.id, "E_INCIDENT_NOT_FOUND"), {
            title: body.title,
            body: body.body,
            affectedCategories: body.affected_categories,
        });
    }

    async destroyIncident(ctx: HttpContext) {
        await incidents.deleteIncident(ctx, pathId(ctx.params.id, "E_INCIDENT_NOT_FOUND"));
        return ctx.response.noContent();
    }

    /** `POST /support/incidents/:id/updates` — records the update and broadcasts it (201). */
    async postUpdate(ctx: HttpContext) {
        const body = await ctx.request.validateUsing(incidentUpdateValidator);
        ctx.response.status(201);
        return incidents.postIncidentUpdate(ctx, pathId(ctx.params.id, "E_INCIDENT_NOT_FOUND"), body);
    }

    async features(ctx: HttpContext) {
        const q = await featureListValidator.validate(ctx.request.qs());
        return { data: await incidents.listFeatureRequests(q) };
    }

    async storeFeature(ctx: HttpContext) {
        const body = await ctx.request.validateUsing(featureValidator);
        if (!body.title) throw new PlatformError(422, "E_VALIDATION_ERROR", "Required", { field: "title", rule: "required" });
        ctx.response.status(201);
        return {
            data: await incidents.createFeatureRequest(ctx, {
                title: body.title,
                body: body.body,
                status: body.status,
                categoryKey: body.category_key,
            }),
        };
    }

    async updateFeature(ctx: HttpContext) {
        const body = await ctx.request.validateUsing(featureValidator);
        return incidents.updateFeatureRequest(ctx, pathId(ctx.params.id, "E_FEATURE_REQUEST_NOT_FOUND"), {
            title: body.title,
            body: body.body,
            status: body.status,
            categoryKey: body.category_key,
        });
    }

    async destroyFeature(ctx: HttpContext) {
        await incidents.deleteFeatureRequest(ctx, pathId(ctx.params.id, "E_FEATURE_REQUEST_NOT_FOUND"));
        return ctx.response.noContent();
    }

    /** `GET /support/reports?from&to` — defaults to the last 30 days; at most a year. */
    async reports(ctx: HttpContext) {
        const q = await reportValidator.validate(ctx.request.qs());
        const to = q.to ? new Date(q.to.getTime() + DAY_MS) : new Date();
        const from = q.from ?? new Date(to.getTime() - 30 * DAY_MS);
        if (from >= to || to.getTime() - from.getTime() > 366 * DAY_MS) {
            throw new PlatformError(422, "E_SUPPORT_REPORT_RANGE", "Pick a range of at most a year");
        }
        return { data: await supportReport({ from, to }) };
    }
}
