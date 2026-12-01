import type { DesignDocument, SectionInstance } from "@calibra/composer";
import type { LinkEntities } from "@calibra/links";
import type { ComponentType, ReactNode } from "react";

/**
 * The rendering runtime's contracts (template-agnostic). A composable template registers one
 * {@link SectionRenderer} per section type of its manifest plus a {@link TemplateKit} (the class names
 * and parts the runtime needs, because Tailwind only scans each template's own folders).
 */

/** The design's references resolved for display (media → url, collections / categories → slug + title). */
export interface ResolvedRefs {
    media: Record<string, { url: string; width: number | null; height: number | null; mime: string | null }>;
    collections: Record<string, { id: number; slug: string; title: string }>;
    categories: Record<string, { id: number; slug: string; name: string }>;
    /** Link targets keyed `kind:id`: slug + name in the request locale (renderers build URLs from them). */
    links: LinkEntities;
}

/** Present only while the editor renders the page in its canvas frame. */
export interface EditState {
    /** The draft revision the frame rendered. */
    revision: number;
    template: string;
}

/** What a page renders from: the draft (editor), the published version, or the code default. */
export interface ResolvedDesign {
    template: string;
    source: "draft" | "published" | "default";
    document: DesignDocument;
    refs: ResolvedRefs;
    edit: EditState | null;
}

/**
 * Per-request page facts every section of a page shares. `shell` is the template's own payload
 * (bazaar: brand + category tree), typed by the template's renderers.
 */
export interface PageContext<Shell = unknown> {
    page: string;
    locale: string;
    /**
     * The clock for schedule decisions in the editor's draft renders only (a draft slide's
     * window). Shopper renders leave it out: the API already applied every schedule, countdowns
     * run on the browser's clock, and a cacheable render never reads the server's time.
     */
    now?: number;
    refs: ResolvedRefs;
    edit: EditState | null;
    shell: Shell;
}

export interface SectionProps<S = Record<string, unknown>, Shell = unknown, Data = unknown> {
    section: SectionInstance;
    settings: S;
    context: PageContext<Shell>;
    /** What `load()` resolved to (undefined without a loader). */
    data: Data;
    /** Index among the sections of the same type on the page (the 2nd banner pair takes the next automatic pair). */
    ordinal: number;
    /** The section's zone, in order (neighbours, for hints and layout decisions). */
    zone: SectionInstance[];
}

export interface SectionRenderer<S = Record<string, unknown>, Shell = unknown, Data = unknown> {
    /** Server component. Returns null when there is nothing to show (empty data). */
    Component: (props: SectionProps<S, Shell, Data>) => ReactNode | Promise<ReactNode>;
    /** Data this section needs; started before rendering so nothing waterfalls (memoize with React `cache`). */
    load?: (context: PageContext<Shell>, settings: S, section: SectionInstance) => Promise<Data>;
    /** Shown while a streamed section resolves. */
    Skeleton?: ComponentType;
}

/** A template's registry of renderers keyed by section type. */
export type RendererRegistry<Shell = unknown> = Record<string, SectionRenderer<Record<string, unknown>, Shell, unknown>>;

/** What the runtime needs from a template besides renderers (classes live in the template's tree). */
export interface TemplateKit {
    /** The section wrapper's class (`contents`: the wrapper adds no box, so the page's gaps are unchanged). */
    frameClass: string;
    /** Hide below / from the template's desktop breakpoint. */
    hiddenClass: { mobile: string; desktop: string };
    /** The full-width band a section may put before / after itself (`divider_before` / `divider_after`). */
    Divider: ComponentType;
    /** Edit mode only: shown where a section failed to render. */
    ErrorPlaceholder: ComponentType<{ type: string }>;
}
