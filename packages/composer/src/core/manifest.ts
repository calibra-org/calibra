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
    /** Hard caps the validator enforces for every page / the whole document. */
    limits: { maxSectionsPerPage: number; maxDocumentBytes: number };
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
