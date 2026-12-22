import { isBrandColor } from "@raayti/composer";
import type { TemplateManifest, ThemeSettings } from "@raayti/composer";

import SettingsService from "#services/settings_service";
import { BRANDING_GROUP } from "#services/storefront_branding_service";

/**
 * The bridge between the Composer theme and the shop's `branding` settings group, which stays the
 * PUBLIC projection: `GET /storefront/tenant` (read by the storefront proxy before first paint) and
 * the default template keep reading it. Owned by the theme builder after Foundation.
 *
 * - {@link themeFromBranding}: the first draft's theme is today's branding, so nothing changes until
 *   the merchant edits.
 * - {@link projectTheme}: on publish (inside the publish transaction) the theme is written back into
 *   `branding`. Palette keys other than the accent are left untouched.
 */
export async function themeFromBranding(manifest: TemplateManifest, fallbackName: string): Promise<ThemeSettings> {
    const defaults = manifest.theme.defaults();
    const group = await new SettingsService().all(BRANDING_GROUP);
    const str = (value: unknown, fallback: string) => (typeof value === "string" && value.length > 0 ? value : fallback);
    const media = (value: unknown) =>
        typeof value === "number" && Number.isInteger(value) && value > 0 ? { media_id: value } : null;
    const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
        typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
    return {
        preset: null,
        brand_color: isBrandColor(group.palette_accent) ? (group.palette_accent as string) : defaults.brand_color,
        neutral: pick(group.neutral, manifest.theme.neutrals, defaults.neutral),
        corners: pick(group.corners, manifest.theme.corners, defaults.corners),
        fonts: pick(
            group.font,
            manifest.theme.fonts.map((font) => font.key),
            defaults.fonts,
        ),
        login_layout: pick(group.login_layout, manifest.theme.loginLayouts, defaults.login_layout),
        identity: {
            name: str(group.name, fallbackName).slice(0, 120),
            tagline: str(group.tagline, "").slice(0, 240),
            logo: media(group.logo_media_id),
            favicon: media(group.favicon_media_id),
        },
    };
}

/** Writes a published theme into the `branding` settings group (request transaction). */
export async function projectTheme(theme: ThemeSettings): Promise<void> {
    const settings = new SettingsService();
    const rows: Array<[string, unknown, "string" | "json"]> = [
        ["name", theme.identity.name, "string"],
        ["tagline", theme.identity.tagline, "string"],
        ["logo_media_id", theme.identity.logo?.media_id ?? null, "json"],
        ["favicon_media_id", theme.identity.favicon?.media_id ?? null, "json"],
        ["font", theme.fonts, "string"],
        ["palette_accent", theme.brand_color, "string"],
        ["corners", theme.corners, "string"],
        ["neutral", theme.neutral, "string"],
        ["login_layout", theme.login_layout, "string"],
    ];
    const current = await settings.all(BRANDING_GROUP);
    for (const [key, value, type] of rows) {
        if (current[key] === value) continue;
        await settings.set(BRANDING_GROUP, key, value, type);
    }
}
