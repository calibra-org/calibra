import type { HttpContext } from "@adonisjs/core/http";
import { manifestFor } from "@calibra/composer/registry";
import vine from "@vinejs/vine";

import { loadPublishedDesign } from "#services/composer/published_design";
import { currentTenantId } from "#services/tenant_context";
import { resolveTenantByRef } from "#services/tenant_resolver";

const queryValidator = vine.compile(vine.object({ template: vine.string().trim().maxLength(48).optional() }));

export default class StorefrontDesignController {
    /**
     * `GET /api/v1/storefront/design?template=bazaar` — the shop's PUBLISHED Composer design for its
     * template (never the draft): `{ data: null }` when nothing was ever published or the template is
     * not composable (the storefront then renders the template's default composition). Cached per
     * shop, template and locale; slide schedules are applied per request.
     */
    async show(ctx: HttpContext) {
        const { template: requested } = await ctx.request.validateUsing(queryValidator, { data: ctx.request.qs() });
        const tenant = await resolveTenantByRef(String(currentTenantId()));
        const template = requested ?? tenant?.templateKey ?? "";
        const manifest = manifestFor(template);
        if (!manifest || !tenant) return { data: null };
        return { data: await loadPublishedDesign(template, manifest, ctx.i18n.locale, new Date()) };
    }
}
