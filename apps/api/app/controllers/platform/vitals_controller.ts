import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";
import vine from "@vinejs/vine";
import { DateTime } from "luxon";

import { AUDIENCE_TZ } from "#services/audience/rollup";
import { computeFleetVitals, computeVitalsReport } from "#services/audience/vitals_report";

/** Console Speed windows, in Tehran days. */
const RANGE_DAYS = { "7d": 7, "28d": 28, "90d": 90 } as const;

const tenantValidator = vine.compile(
    vine.object({
        range: vine.enum(Object.keys(RANGE_DAYS) as Array<keyof typeof RANGE_DAYS>).optional(),
    }),
);

const fleetValidator = vine.compile(
    vine.object({
        days: vine.number().withoutDecimals().min(1).max(30).optional(),
    }),
);

/**
 * Real-user Web Vitals in the console (cross-tenant, `postgres_admin`): one shop's Speed tab and the
 * fleet's Core Web Vitals column. Same computation as the shop's own Audience Speed card
 * (`#services/audience/vitals_report`), with the tenant passed explicitly.
 */
export default class PlatformVitalsController {
    /** GET /tenants/:id/vitals?range=7d|28d|90d — one shop's Speed report (default 28 days). */
    async tenant({ request, params, response }: HttpContext) {
        const { range } = await tenantValidator.validate(request.qs());
        const id = Number(params.id);
        const admin = db.connection("postgres_admin");
        const exists = Number.isSafeInteger(id)
            ? await admin.from("tenants").where("id", id).whereNull("deleted_at").first()
            : null;
        if (!exists) {
            return response.status(404).send({ errors: [{ message: "Tenant not found", code: "E_TENANT_NOT_FOUND" }] });
        }
        const key = range ?? "28d";
        const today = DateTime.now().setZone(AUDIENCE_TZ).startOf("day");
        const window = { from: today.minus({ days: RANGE_DAYS[key] - 1 }).toISODate()!, to: today.toISODate()! };
        const report = await computeVitalsReport(admin, id, window);
        return { data: { ...report, range: key, generated_at: DateTime.utc().toISO() } };
    }

    /** GET /infrastructure/vitals?days=7 — every shop's Core Web Vitals p75, this window vs the one before. */
    async fleet({ request }: HttpContext) {
        const { days } = await fleetValidator.validate(request.qs());
        const window = days ?? 7;
        return { data: { days: window, items: await computeFleetVitals(db.connection("postgres_admin"), window) } };
    }
}
