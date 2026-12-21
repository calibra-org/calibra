import type { HttpContext } from "@adonisjs/core/http";

import { BillingOverviewService } from "#services/platform/billing_overview_service";
import FleetMetricsService from "#services/platform/fleet_metrics_service";
import { HealthOverviewService } from "#services/platform/health_overview_service";
import { SignupConsoleService } from "#services/platform/signup_console_service";
import { supportAttention } from "#services/support/console_tickets";
import { toOverview } from "#transformers/platform/metrics_transformer";

/**
 * GET /api/v1/platform/overview — fleet rollup for the console home (shop status counts, 30-day GMV
 * per currency, 30-day orders, total customers, total storage, the self-serve signup tiles and funnel). Cross-tenant; runs on the admin
 * connection (RULE A). Guarded by `platformAuth`.
 */
export default class PlatformOverviewController {
    async show(_ctx: HttpContext) {
        const overview = await new FleetMetricsService().overview();
        return {
            data: {
                ...toOverview(overview),
                billing: await BillingOverviewService.kpis(),
                health: await HealthOverviewService.distribution(),
                signup: await SignupConsoleService.overview(),
            },
        };
    }

    /** GET /overview/attention — what needs an operator today (billing, certificates, quiet shops, maintenance). */
    async attention(_ctx: HttpContext) {
        const billing = await BillingOverviewService.attention();
        return {
            data: {
                ...billing,
                certs: await HealthOverviewService.certs(),
                going_quiet: await HealthOverviewService.goingQuiet(),
                support: await supportAttention(),
            },
        };
    }
}
