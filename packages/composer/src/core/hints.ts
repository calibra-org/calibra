import { type PageDefinition, pageDefinitionOf, sectionDefinitionOf, type TemplateManifest } from "./manifest";
import type { DesignDocument, LocalizedText, MessageKey, SectionInstance, ThemeSettings } from "./types";

/**
 * Best-practice guidance. Hints run only in the editor (never on the server, never for shoppers)
 * and never block anything: they are tips and warnings with an optional one-click fix.
 */
export interface HintContext {
    page: string;
    zone: string;
    index: number;
    section: SectionInstance;
    /** The zone, in order. */
    sections: SectionInstance[];
    theme: ThemeSettings;
    refs: HintRefs;
}

/** What the editor knows about referenced data (undefined = not loaded yet). */
export interface HintRefs {
    collectionEmpty(id: number): boolean | undefined;
    mediaAspect(id: number): [number, number] | undefined;
}

export type HintAction =
    | { kind: "move_first" }
    | { kind: "open_field"; field: string }
    | { kind: "show_on"; device: "mobile" | "desktop" };

export interface Hint {
    /** Stable per rule; the editor stores dismissals by `(section id, hint id)`. */
    id: string;
    level: "tip" | "warning";
    message: MessageKey;
    params?: Record<string, string | number>;
    action?: HintAction;
}

export type HintRule = (ctx: HintContext) => Hint | null;

/** The display status of a content page (`shop_pages`), as the API derives it. */
export type PageDisplayStatus = "draft" | "published" | "hidden" | "scheduled" | "trashed";

/** What the editor knows about the content page it has open (its meta lives on the page row). */
export interface ContentPageMeta {
    title: LocalizedText;
    /** The SEO description per locale (`fa: ""` when none). */
    seoDescription: LocalizedText;
    /** The preset the page was created from (`terms`…), or `null`. */
    preset: string | null;
    displayStatus: PageDisplayStatus;
}

export interface PageHintContext {
    page: string;
    composition: DesignDocument["pages"][string];
    theme: ThemeSettings;
    /** Set when the page is a merchant content page (`CONTENT_PAGE`). */
    contentPage?: ContentPageMeta;
}

export type PageHintRule = (ctx: PageHintContext) => Hint | null;

const NO_REFS: HintRefs = { collectionEmpty: () => undefined, mediaAspect: () => undefined };

/** Rules every section gets, whatever its type. */
const COMMON_RULES: HintRule[] = [
    ({ section }) =>
        section.hidden?.mobile && section.hidden?.desktop
            ? {
                  id: "hidden_everywhere",
                  level: "warning",
                  message: "composer.hints.hidden_everywhere",
                  action: { kind: "show_on", device: "mobile" },
              }
            : null,
];

/** A section that prefers the first slot ("a hero works best first"). */
export const preferFirst =
    (message: MessageKey): HintRule =>
    ({ index, sections }) => {
        const visibleBefore = sections.slice(0, index).some((s) => !(s.hidden?.mobile && s.hidden?.desktop));
        return visibleBefore ? { id: "prefer_first", level: "tip", message, action: { kind: "move_first" } } : null;
    };

/** "A very long page tires shoppers" past `max` sections in the page. */
export const pageTooLong =
    (max: number): PageHintRule =>
    ({ composition }) => {
        const count = Object.values(composition.zones).reduce((sum, zone) => sum + zone.length, 0);
        return count > max
            ? { id: "page_too_long", level: "tip", message: "composer.hints.page_too_long", params: { max } }
            : null;
    };

export interface SectionHints {
    sectionId: string;
    hints: Hint[];
}

/** Every hint of one page: per section (common + the type's own rules) and page-wide. */
export function runHints(
    doc: DesignDocument,
    manifest: TemplateManifest,
    page: string,
    refs: HintRefs = NO_REFS,
    context: { contentPage?: ContentPageMeta } = {},
): { sections: SectionHints[]; page: Hint[] } {
    const definition: PageDefinition | undefined = pageDefinitionOf(manifest, page);
    const composition = doc.pages[page];
    if (!definition || !composition) return { sections: [], page: [] };
    const sections: SectionHints[] = [];
    for (const zone of definition.zones) {
        const list = composition.zones[zone.key] ?? [];
        list.forEach((section, index) => {
            const rules = [...COMMON_RULES, ...(sectionDefinitionOf(manifest, section.type)?.hints ?? [])];
            const ctx: HintContext = { page, zone: zone.key, index, section, sections: list, theme: doc.theme, refs };
            const hints = rules.map((rule) => rule(ctx)).filter((hint): hint is Hint => hint !== null);
            if (hints.length > 0) sections.push({ sectionId: section.id, hints });
        });
    }
    const pageHints = (definition.hints ?? [])
        .map((rule) => rule({ page, composition, theme: doc.theme, contentPage: context.contentPage }))
        .filter((hint): hint is Hint => hint !== null);
    return { sections, page: pageHints };
}
