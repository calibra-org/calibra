import { isComposable } from "@raayti/composer/registry";

import env from "#start/env";

/**
 * The storefront templates a shop can pick (`tenants.template_key`). The storefront app
 * (`apps/web/src/lib/templates/registry.ts`, `TEMPLATES`) implements each one as a route tree; this
 * list is the API's copy of those keys plus what an owner needs to choose between them. A unit spec
 * (`tests/unit/storefront/storefront_templates.spec.ts`) keeps both lists, the Composer manifests
 * and the admin's preview images in step.
 *
 * Copy (name, pitch, feature lines) lives in `resources/lang/{fa,en}/messages.json` under
 * `messages.templates.*`; the order here is the order owners see.
 */
export const STOREFRONT_TEMPLATE_KEYS = ["bazaar", "default"] as const;
export type StorefrontTemplateKey = (typeof STOREFRONT_TEMPLATE_KEYS)[number];

/** The template a new shop gets (`TenantProvisioningService`) and the console preselects. */
export const DEFAULT_STOREFRONT_TEMPLATE: StorefrontTemplateKey = "bazaar";

/** One feature line on a template card; the copy is `messages.templates.features.<key>`. */
export type StorefrontTemplateFeature =
    | "composer"
    | "mega_menu"
    | "deals"
    | "content_pages"
    | "mobile_first"
    | "simple_layout"
    | "lightweight"
    | "essentials";

export interface StorefrontTemplateEntry {
    key: StorefrontTemplateKey;
    features: readonly StorefrontTemplateFeature[];
    /** The card's screenshot, a path on the admin panel's own origin (`apps/admin/public`). */
    previewImage: string;
}

const ENTRIES: Record<StorefrontTemplateKey, StorefrontTemplateEntry> = {
    bazaar: {
        key: "bazaar",
        features: ["composer", "mega_menu", "deals", "content_pages", "mobile_first"],
        previewImage: "/template-previews/bazaar.webp",
    },
    default: {
        key: "default",
        features: ["essentials", "simple_layout", "lightweight"],
        previewImage: "/template-previews/default.webp",
    },
};

/** Every registered template, in display order. */
export function storefrontTemplates(): StorefrontTemplateEntry[] {
    return STOREFRONT_TEMPLATE_KEYS.map((key) => ENTRIES[key]);
}

/** Whether `key` names a registered template. */
export function isStorefrontTemplateKey(key: unknown): key is StorefrontTemplateKey {
    return typeof key === "string" && (STOREFRONT_TEMPLATE_KEYS as readonly string[]).includes(key);
}

/**
 * The templates this deployment's storefront serves: the same rule as the web's `allowedTemplates`
 * over the shared `TEMPLATE_KEYS` variable (comma list; empty → every registered template; a list
 * naming none of them → `default` only). An owner or operator can only pick from these, so a shop
 * is never switched to a template its storefront would answer with "misrouted".
 */
export function availableTemplateKeys(raw: string | null | undefined = env.get("TEMPLATE_KEYS")): StorefrontTemplateKey[] {
    const names = (raw ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    if (names.length === 0) return [...STOREFRONT_TEMPLATE_KEYS];
    const listed = STOREFRONT_TEMPLATE_KEYS.filter((key) => names.includes(key));
    return listed.length > 0 ? listed : ["default"];
}

/**
 * Whether the storefront honours `?template=<key>` previews: always outside production, and in
 * production only with `TEMPLATE_PREVIEW=1` (the web reads the same variable).
 */
export function templatePreviewAllowed(): boolean {
    return env.get("NODE_ENV") !== "production" || env.get("TEMPLATE_PREVIEW") === "1";
}

/** Whether the template is customized in the storefront Composer (it registers a manifest). */
export function templateIsComposable(key: string): boolean {
    return isComposable(key);
}
