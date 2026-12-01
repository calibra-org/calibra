import { countMissing, TEXT_LOCALES, translatableTexts } from "./i18n";
import { type PageDefinition, pageDefinitionOf, sectionDefinitionOf, type TemplateManifest } from "./manifest";
import { pageView } from "./scope";
import type { DesignDocument, LocalizedText, MessageKey, SectionInstance, TextLocale, ThemeSettings } from "./types";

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
    | { kind: "show_on"; device: "mobile" | "desktop" }
    /** Open the section's translations (texts missing a language the shop serves). */
    | { kind: "translate" };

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

/**
 * "N texts are in one language only": a gentle tip (never a warning) for texts that have a value in
 * one served locale but not another. Shoppers still see something (the storefront falls back), so
 * it only nudges toward the translations view.
 */
export function translationHint(
    section: SectionInstance,
    manifest: TemplateManifest,
    locales: readonly TextLocale[] = TEXT_LOCALES,
): Hint | null {
    if (locales.length < 2) return null;
    const definition = sectionDefinitionOf(manifest, section.type);
    if (!definition) return null;
    const count = countMissing(translatableTexts(definition.settings, section.settings), locales);
    return count > 0
        ? {
              id: "translation_missing",
              level: "tip",
              message: "composer.hints.translation_missing",
              params: { count },
              action: { kind: "translate" },
          }
        : null;
}

export interface RunHintsOptions {
    /** The locales the shop serves (default: every text locale); one locale = no translation tips. */
    locales?: readonly TextLocale[];
    /** A content page's meta, read by the content page's page-wide rules. */
    contentPage?: ContentPageMeta;
}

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
    options: RunHintsOptions = {},
): { sections: SectionHints[]; page: Hint[] } {
    const definition: PageDefinition | undefined = pageDefinitionOf(manifest, page);
    const composition = doc.pages[page];
    if (!definition || !composition) return { sections: [], page: [] };
    /**
     * The page's own zones plus the site-wide ones it shows (the footer). Site sections get only the
     * translation tip for now: their own rules (an empty contact / social / seals block) would flag
     * the untouched default footer on every page.
     */
    const view = pageView(doc, page) ?? composition;
    const sections: SectionHints[] = [];
    for (const zone of definition.zones) {
        const list = view.zones[zone.key] ?? [];
        list.forEach((section, index) => {
            const rules = zone.site ? [] : [...COMMON_RULES, ...(sectionDefinitionOf(manifest, section.type)?.hints ?? [])];
            const ctx: HintContext = { page, zone: zone.key, index, section, sections: list, theme: doc.theme, refs };
            const hints = rules.map((rule) => rule(ctx)).filter((hint): hint is Hint => hint !== null);
            const translation = translationHint(section, manifest, options.locales);
            if (translation) hints.push(translation);
            if (hints.length > 0) sections.push({ sectionId: section.id, hints });
        });
    }
    const pageHints = (definition.hints ?? [])
        .map((rule) => rule({ page, composition, theme: doc.theme, contentPage: options.contentPage }))
        .filter((hint): hint is Hint => hint !== null);
    return { sections, page: pageHints };
}
