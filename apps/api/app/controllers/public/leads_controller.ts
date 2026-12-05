import type { HttpContext } from "@adonisjs/core/http";

import { LeadService } from "#services/platform/lead_service";
import { leadStoreValidator } from "#validators/public/lead_validator";

/**
 * `POST /api/v1/leads`: the raayti.com "leave your number" form. Public and tenant-less (the tenant
 * middleware skips it); only the marketing server calls it, over the internal network, forwarding the
 * browser's IP. The answer is the same 200 whether the lead is new, a repeat, or a silently dropped
 * bot, so a script learns nothing from it; a non-Iranian number is a localized 422.
 */
export default class PublicLeadsController {
    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(leadStoreValidator);
        const result = await LeadService.submit({
            phone: payload.phone,
            shopName: payload.shop_name,
            ref: payload.ref,
            website: payload.website,
            formStartedAt: payload.form_started_at,
            ip: ctx.request.ip(),
            userAgent: ctx.request.header("user-agent") ?? null,
        });
        return { data: { received: true, phone_masked: result.phoneMasked } };
    }
}
