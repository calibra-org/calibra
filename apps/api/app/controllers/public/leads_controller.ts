import type { HttpContext } from "@adonisjs/core/http";

import { LeadService } from "#services/platform/lead_service";
import { leadStoreValidator } from "#validators/public/lead_validator";

/**
 * `POST /api/v1/leads`: the raayti.com "leave your number" form. Public and tenant-less (the tenant
 * middleware skips it); only the marketing server calls it, over the internal network, forwarding the
 * browser's IP. The answer is the same 200 whether the lead is new, a repeat, or a silently dropped
 * bot, a phone over its daily budget, so a script learns nothing from it; a non-Iranian number is a
 * localized 422, and only the per-IP budget answers 429.
 *
 * Caller contract (the marketing server action): forward the browser's IP as `X-Forwarded-For`
 * (trusted through `TRUST_PROXY`) and the browser's user agent as `X-Client-User-Agent`. Without the
 * latter, `ua_hash` falls back to the request's own `User-Agent`, which for a server-side call is the
 * marketing container's constant Node UA and makes the "one source behind many numbers" signal useless.
 * The header is accepted as is because the route is internal-only (the public host answers it 404),
 * and it only ever feeds a hash.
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
            userAgent: ctx.request.header("x-client-user-agent") || ctx.request.header("user-agent") || null,
        });
        return { data: { received: true, phone_masked: result.phoneMasked } };
    }
}
