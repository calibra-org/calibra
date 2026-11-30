import type { HttpContext } from "@adonisjs/core/http";

import Media from "#models/media";
import SettingsService from "#services/settings_service";
import { BRANDING_GROUP } from "#services/storefront_branding_service";
import { type BrandingMediaRef, toBrandingSettings } from "#transformers/branding_settings_transformer";

export default class AdminSettingsBrandingController {
    private settings = new SettingsService();

    /**
     * GET /api/v1/admin/settings/branding — the shop's PUBLISHED branding (name, tagline, font,
     * logo/favicon, OKLCH palette), read-only. It is written only by a Composer publish
     * (`theme_projection.ts`), which projects the theme into this settings group. The logo/favicon
     * media ids are resolved to `{ id, url }` (the order print views show the logo).
     */
    async show() {
        return { data: await this.load() };
    }

    /**
     * PATCH /api/v1/admin/settings/branding — RETIRED: the shop's look is edited in the storefront
     * Composer's theme panel (draft → publish → versions), so nothing may bypass draft and publish.
     * Answers 410 `E_MOVED_TO_COMPOSER` and writes nothing.
     */
    async update(ctx: HttpContext) {
        return ctx.response.status(410).json({
            errors: [
                {
                    code: "E_MOVED_TO_COMPOSER",
                    message: ctx.i18n.t(
                        "messages.errors.composer.branding_moved",
                        {},
                        "Branding moved to the shop customizer: open “Customize shop” to change it.",
                    ),
                },
            ],
        });
    }

    /**
     * Resolve a branding media id to `{ id, url }` via the tenant-scoped `media` table (RLS, so a
     * tenant can only resolve its own media). Returns `null` when unset or the row is missing.
     */
    private async resolveMedia(value: unknown): Promise<BrandingMediaRef | null> {
        if (typeof value !== "number" || !Number.isFinite(value)) return null;
        const row = await Media.find(value);
        return row ? { id: value, url: row.url } : null;
    }

    private async load() {
        const group = await this.settings.all(BRANDING_GROUP);
        const [logo, favicon] = await Promise.all([
            this.resolveMedia(group.logo_media_id),
            this.resolveMedia(group.favicon_media_id),
        ]);
        return toBrandingSettings(group, { logo, favicon });
    }
}
