import type { I18n } from "@adonisjs/i18n";

import { DEFAULT_STOREFRONT_TEMPLATE, type StorefrontTemplateEntry, templateIsComposable } from "#services/storefront_templates";

/** A storefront template as the console and the admin picker list it (`StorefrontTemplate`). */
export interface StorefrontTemplateView {
    key: string;
    name: string;
    pitch: string;
    features: string[];
    composable: boolean;
    preview_image: string;
    is_default: boolean;
}

/** The admin picker's card: the template plus where to preview it (`AdminStorefrontTemplate`). */
export interface AdminStorefrontTemplateView extends StorefrontTemplateView {
    is_current: boolean;
    preview_url: string | null;
}

/** The admin picker payload (`AdminStorefrontTemplates`). */
export interface AdminStorefrontTemplatesView {
    current: string;
    preview_allowed: boolean;
    templates: AdminStorefrontTemplateView[];
}

/** The template's localized copy from `messages.templates.*` (request locale). */
export function toStorefrontTemplate(entry: StorefrontTemplateEntry, i18n: I18n): StorefrontTemplateView {
    return {
        key: entry.key,
        name: i18n.t(`messages.templates.${entry.key}.name`, {}, entry.key),
        pitch: i18n.t(`messages.templates.${entry.key}.pitch`, {}, ""),
        features: entry.features.map((feature) => i18n.t(`messages.templates.features.${feature}`, {}, feature)),
        composable: templateIsComposable(entry.key),
        preview_image: entry.previewImage,
        is_default: entry.key === DEFAULT_STOREFRONT_TEMPLATE,
    };
}

/**
 * The picker for one shop. `storefrontUrl` is the shop's live origin; a preview link is
 * `<origin>/?template=<key>` while previews are allowed, and the current template's link clears any
 * preview the owner left on (`?template=`), so "view shop" always shows what shoppers see.
 */
export function toAdminStorefrontTemplates(input: {
    entries: StorefrontTemplateEntry[];
    current: string;
    storefrontUrl: string;
    previewAllowed: boolean;
    i18n: I18n;
}): AdminStorefrontTemplatesView {
    const { entries, current, storefrontUrl, previewAllowed, i18n } = input;
    return {
        current,
        preview_allowed: previewAllowed,
        templates: entries.map((entry) => {
            const isCurrent = entry.key === current;
            const param = isCurrent ? "" : entry.key;
            return {
                ...toStorefrontTemplate(entry, i18n),
                is_current: isCurrent,
                preview_url: previewAllowed ? `${storefrontUrl}/?template=${encodeURIComponent(param)}` : null,
            };
        }),
    };
}
