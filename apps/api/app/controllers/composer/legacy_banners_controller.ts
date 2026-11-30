import type { HttpContext } from "@adonisjs/core/http";

import { legacySlides } from "#services/composer/banner_adoption";
import { composableTemplate } from "#services/composer/design_service";
import { editorOf } from "#services/composer/editor_context";

/**
 * Banner adoption for the editor (spec §10.2): the retired Banners settings' banners as slides. Read
 * only — the editor writes them into the draft itself, as an undoable step, the first time a banner
 * section that still reads a legacy placement is opened.
 */
export default class ComposerLegacyBannersController {
    /** `GET /api/v1/composer/legacy-slides` — every legacy placement's adoptable banners. */
    async index(ctx: HttpContext) {
        editorOf(ctx);
        const { shopName } = await composableTemplate(ctx);
        return { data: await legacySlides(ctx.i18n.locale, shopName, new Date()) };
    }
}
