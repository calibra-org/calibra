import { type FieldDefinition, settingsDefaults } from "../../core/fields";
import type { SectionDefinition } from "../../core/manifest";
import type { SectionInstance } from "../../core/types";

/** Every bazaar section type key is namespaced by the template. */
export const bazaarType = (name: string): string => `bazaar.${name}`;

/** Message key helper: `composer.sections.<name>.<part>`. */
export const sectionKey = (name: string, part: "label" | "description"): string => `composer.sections.${name}.${part}`;

/**
 * The common appearance fields: a full-width band before and/or after a section (today's
 * `<Separator variant="band"/>`). Nothing else visual exists for sections beyond a `tone`.
 */
export const dividerFields: FieldDefinition[] = [
    {
        key: "divider_before",
        kind: "segmented",
        label: "composer.fields.divider_before",
        group: "appearance",
        options: [
            { value: "none", label: "composer.options.divider.none" },
            { value: "band", label: "composer.options.divider.band" },
        ],
        default: "none",
    },
    {
        key: "divider_after",
        kind: "segmented",
        label: "composer.fields.divider_after",
        group: "appearance",
        options: [
            { value: "none", label: "composer.options.divider.none" },
            { value: "band", label: "composer.options.divider.band" },
        ],
        default: "none",
    },
];

/** How wide a section is drawn: inside the page container (today's look) or edge to edge. */
export const SECTION_WIDTHS = ["contained", "full"] as const;
export type SectionWidth = (typeof SECTION_WIDTHS)[number];

/**
 * The section width setting, for the sections whose artwork can run edge to edge (the home hero,
 * the single image banner). `contained` is the default, so a document without it keeps today's
 * look. Mirrored on the markup (`data-setting-width`), so the canvas previews a flip without a
 * server render.
 */
export const widthField: FieldDefinition = {
    key: "width",
    kind: "segmented",
    label: "composer.fields.width",
    help: "composer.fields.width_help",
    group: "appearance",
    options: [
        { value: "contained", label: "composer.options.width.contained", icon: "RectangleHorizontal" },
        { value: "full", label: "composer.options.width.full", icon: "StretchHorizontal" },
    ],
    default: "contained",
    preview: "attribute",
};

/** A stored width, read leniently: anything but `full` is the contained default. */
export function sectionWidth(settings: Record<string, unknown>): SectionWidth {
    return settings.width === "full" ? "full" : "contained";
}

/** A section definition with the bazaar defaults filled in (unique, hideable, no hints). */
export function defineSection(
    name: string,
    spec: Partial<Omit<SectionDefinition, "type" | "label" | "description">> &
        Pick<SectionDefinition, "pages" | "zones" | "group" | "icon">,
): SectionDefinition {
    return {
        type: bazaarType(name),
        v: 1,
        label: sectionKey(name, "label"),
        description: sectionKey(name, "description"),
        thumbnail: `/composer/${spec.pages[0]}/${name}.webp`,
        limits: { maxPerPage: 1 },
        deviceVisibility: true,
        presets: [{ key: "default", label: sectionKey(name, "label"), settings: {} }],
        hints: [],
        ...spec,
        settings: spec.settings ?? [...dividerFields],
    };
}

/**
 * A default-composition instance with a stable id (so the shipped default never changes ids) and
 * every setting filled in from the definition's defaults.
 */
export function instance(id: string, definition: SectionDefinition, settings: Record<string, unknown> = {}): SectionInstance {
    return { id, type: definition.type, v: definition.v, settings: { ...settingsDefaults(definition.settings), ...settings } };
}
