import type { HttpContext } from "@adonisjs/core/http";

import { availableTemplateKeys, storefrontTemplates } from "#services/storefront_templates";
import { toStorefrontTemplate } from "#transformers/storefront_template_transformer";

/** The storefront templates an operator can give a shop (the console's template select). */
export default class PlatformTemplatesController {
    /** `GET /api/v1/platform/templates`: the templates this deployment serves, localized, in display order. */
    async index(ctx: HttpContext) {
        const available = new Set<string>(availableTemplateKeys());
        return {
            data: storefrontTemplates()
                .filter((entry) => available.has(entry.key))
                .map((entry) => toStorefrontTemplate(entry, ctx.i18n)),
        };
    }
}
