import type { HttpContext } from "@adonisjs/core/http";

import { BillingSettingsService, toBillingSettings } from "#services/platform/billing_settings_service";
import { updateBillingSettingsValidator } from "#validators/platform/billing_validator";

/** Billing rules, invoice numbering and the seller profile (the `billing_settings` singleton). */
export default class PlatformBillingSettingsController {
    async show() {
        return { data: toBillingSettings(await BillingSettingsService.get()) };
    }

    async update(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(updateBillingSettingsValidator);
        return { data: toBillingSettings(await BillingSettingsService.update(ctx, payload)) };
    }
}
