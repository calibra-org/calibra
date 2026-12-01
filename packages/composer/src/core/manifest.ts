import type { FieldDefinition } from "./fields";
import type { HintRule, PageHintRule } from "./hints";
import type { CornerStyle, MessageKey, NeutralMode, PageComposition, ThemeSettings, Tone } from "./types";

/**
 * The registry contract: what a template registers so the Composer can edit it. Code owns
 * rendering; the manifest owns what a merchant may change. Only templates with a manifest are
 * composable (v1: `bazaar`).
 */
export interface TemplateManifest {
    template: string;
    theme: ThemeDefinition;
    pages: Record<string, PageDefinition>;
    sections: Record<string, SectionDefinition>;
    /**
     * The site-wide regions (the footer): zones whose sections live once in `document.site` and
     * render on every page. A page shows such a zone by listing it with `site: true` (same key).
     * Absent = the template has no site-wide region.
     */
    site?: SiteDefinition;
    /** Hard caps the validator enforces for every page / the whole document. */
    limits: { maxSectionsPerPage: number; maxDocumentBytes: number };
}

/**
 * The pseudo page key site-wide sections name in their `pages` (`SectionDefinition.pages`), and the
 * scope the validator and the commands use for `document.site`.
 */
export const SITE_SCOPE = "site";

/** The site-wide regions of a template. */
export interface SiteDefinition {
    label: MessageKey;
    /** The site zones (dynamic or locked), in render order. */
    zones: ZoneDefinition[];
    /** Site-level settings (none in v1). */
    settings: FieldDefinition[];
    /** At most this many sections across every site zone. */
    maxSections: number;
    /** What a shop renders before any edit: MUST equal the template's fixed chrome. */
    defaultComposition(): PageComposition;
}

/** The site zone a page shows under `zone`, or `undefined` when `zone` is the page's own. */
export function siteZoneOf(manifest: TemplateManifest, zone: string): ZoneDefinition | undefined {
    return manifest.site?.zones.find((z) => z.key === zone);
}

/**
 * The section definition registered under `type`, or `undefined`. Merchant input names the type, so
 * the lookup is an own-property check: `constructor`, `__proto__` or `toString` must never resolve
 * to a built-in object member.
 */
export function sectionDefinitionOf(manifest: TemplateManifest, type: string): SectionDefinition | undefined {
    return Object.hasOwn(manifest.sections, type) ? manifest.sections[type] : undefined;
}

/** The page definition registered under `key`, or `undefined` (own properties only, like `sectionDefinitionOf`). */
export function pageDefinitionOf(manifest: TemplateManifest, key: string): PageDefinition | undefined {
    return Object.hasOwn(manifest.pages, key) ? manifest.pages[key] : undefined;
}

/**
 * Copies a key → value map onto a prototype-less object, so an indexed lookup with an untrusted key
 * (`map["constructor"]`) yields `undefined` instead of an inherited member. Manifests build their
 * `pages` and `sections` maps with it.
 */
export function ownMap<T>(entries: Iterable<readonly [string, T]>): Record<string, T> {
    const out = Object.create(null) as Record<string, T>;
    for (const [key, value] of entries) out[key] = value;
    return out;
}

export interface PageDefinition {
    key: string;
    label: MessageKey;
    /** Which sample the canvas frame opens for this page. */
    sample: "home" | "product" | "category";
    /** In render order, locked zones included (the outline shows them with a lock). */
    zones: ZoneDefinition[];
    /** Page-level settings (listing: default sort, card style). */
    settings: FieldDefinition[];
    /** MUST equal the template's fixed layout before the Composer existed. */
    defaultComposition(): PageComposition;
    /** Page-wide hints ("a very long page tires shoppers"). */
    hints?: PageHintRule[];
}

export interface ZoneDefinition {
    key: string;
    label: MessageKey;
    /** A static area rendered by the template; never editable. */
    locked: boolean;
    /** Section types this zone accepts (ignored when locked). */
    accepts: string[];
    min?: number;
    max?: number;
    /**
     * A site-wide zone shown on this page: its sections live in `document.site.zones[key]` (shared
     * by every page), never in the page's own composition. The definition must be the site's own.
     */
    site?: boolean;
}

/** Gallery grouping of a section type. */
export type SectionGroup = "banners" | "products" | "navigation" | "trust" | "content";

export interface SectionDefinition {
    type: string;
    v: number;
    label: MessageKey;
    description: MessageKey;
    /** A lucide icon name the editor resolves through its allowlist. */
    icon: string;
    group: SectionGroup;
    /** Static asset path for the gallery card (`/composer/<page>/<type>.webp`). */
    thumbnail: string;
    pages: string[];
    zones: string[];
    limits: {
        /** At most this many per page (unique = 1). */
        maxPerPage?: number;
        /** Cannot be deleted (it can be hidden). */
        required?: boolean;
        /** The duplicate action is allowed. */
        duplicable?: boolean;
        /** Hidden from the gallery: it can only exist where the default composition put it. */
        insertable?: boolean;
    };
    /** Soft position preference: hints and the gallery's default insert slot. */
    position?: "first" | "last";
    /** Per-device hide allowed. */
    deviceVisibility: boolean;
    settings: FieldDefinition[];
    /** Gallery entries; the first is the default. */
    presets: SectionPreset[];
    hints: HintRule[];
    /** Upgrades settings written by an older `v`. */
    migrate?: (from: number, settings: Record<string, unknown>) => Record<string, unknown>;
}

export interface SectionPreset {
    key: string;
    label: MessageKey;
    settings: Record<string, unknown>;
}

/** The curated theme options of a template. */
export interface ThemeDefinition {
    tones: Tone[];
    neutrals: NeutralMode[];
    corners: CornerStyle[];
    fonts: { key: string; label: MessageKey }[];
    /** Vetted brand swatches the panel offers first (any valid colour is accepted). */
    swatches: string[];
    presets: ThemePreset[];
    defaults(): ThemeSettings;
}

export interface ThemePreset {
    key: string;
    label: MessageKey;
    values: Pick<ThemeSettings, "brand_color" | "neutral" | "corners" | "fonts">;
}
