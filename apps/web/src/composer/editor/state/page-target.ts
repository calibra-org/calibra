import {
    CONTENT_PAGE,
    type DesignDocument,
    type Issue,
    mergeRefs,
    type PageComposition,
    type PageDocument,
    splitPageComposition,
    withPageComposition,
} from "@calibra/composer";
import { type DesignTarget, formatDesignTarget, parseDesignTarget } from "@calibra/shared/composer-target";

import type { ResolvedRefs } from "#/composer/runtime/types";

import { emptyHistory, type History } from "./history";

/**
 * The editor's page target (docs/pages.md §7.4), pure. The editor edits ONE view document: on a
 * fixed page (home, product, listing) the design itself; on a merchant's content page the design
 * with the page's body shown as the `content` page ({@link withPageComposition}) and both refs
 * joined ({@link mergeRefs}). Commands, the outline, frame patches and hints then run unchanged; the
 * autosaver splits the view back ({@link splitView}) and writes each part to its own endpoint, with
 * its own revision. Undo stacks are kept per target, so a step recorded on page A is never replayed
 * onto page B.
 */

/** The meta the editor shows for a content page (`ComposerPageDraft.page`). */
export interface PageMeta {
    id: number;
    slug: string;
    title: { fa: string; en?: string };
    visible: boolean;
    display_status: "draft" | "published" | "hidden" | "scheduled" | "trashed";
    has_unpublished_changes: boolean;
    scheduled_publish_at: string | null;
    updated_at: string;
    preset: string | null;
    seo: { fa: { title: string | null; description: string | null }; en: { title: string | null; description: string | null } };
    published_at: string | null;
}

/** A content page draft as `GET composer/pages/{id}/design` returns it. */
export interface PageDraftPayload {
    page: PageMeta;
    document: PageDocument;
    refs: ResolvedRefs;
    revision: number;
    hash: string;
    published_version_id: number | null;
}

/** The content page the editor has open (fixed pages have none). */
export interface PageTarget {
    id: number;
    template: string;
    /** The page draft's revision our next page write is based on. */
    revision: number;
    meta: PageMeta;
    hasUnpublished: boolean;
    publishedVersionId: number | null;
    /** The page's own refs (merged into the view's). */
    refs: ResolvedRefs;
    /** Set when the page was trashed or deleted while open: its writes stop. */
    gone: "trashed" | "deleted" | null;
}

/** The undo-stack key of a target: one stack for the design's fixed pages, one per content page. */
export function historyKey(target: DesignTarget): string {
    return target.kind === "page" ? formatDesignTarget(target) : "design";
}

/** The target the editor opens on from its `page` parameter (`home`, `page:12`; junk → home). */
export function initialTarget(raw: string): DesignTarget {
    return parseDesignTarget(raw) ?? { kind: "fixed", key: "home" };
}

/** The store's page key of a target (`content` for every merchant page). */
export function viewPageOf(target: DesignTarget): string {
    return target.kind === "page" ? CONTENT_PAGE : target.key;
}

/** The view document and refs for a target: the design alone, or the design with the page shown as `content`. */
export function composeView(
    design: DesignDocument,
    designRefs: ResolvedRefs,
    page: { composition: PageComposition; refs: ResolvedRefs } | null,
): { doc: DesignDocument; refs: ResolvedRefs } {
    const base = splitPageComposition(design).design;
    if (!page) return { doc: base, refs: designRefs };
    return { doc: withPageComposition(base, page.composition), refs: mergeRefs(designRefs, page.refs) };
}

/** The view split back into its two stored parts. */
export function splitView(doc: DesignDocument): { design: DesignDocument; page: PageComposition | null } {
    return splitPageComposition(doc);
}

/** The page document a write sends for the view's page part. */
export function pageDocument(template: string, composition: PageComposition): PageDocument {
    return { schema: 1, template, page: composition };
}

/**
 * A page write's issue paths (`["page", "zones", …]`) as paths into the view document
 * (`["pages", "content", "zones", …]`), so hints find their section like any other.
 */
export function viewIssuePath(path: readonly (string | number)[]): (string | number)[] {
    return path[0] === "page" ? ["pages", CONTENT_PAGE, ...path.slice(1)] : [...path];
}

export function viewIssues(issues: readonly Issue[]): Issue[] {
    return issues.map((issue) => ({ ...issue, path: viewIssuePath(issue.path) }));
}

/** An undo stack put aside while another target is open, with the design it was recorded against. */
export interface StashedHistory {
    history: History;
    design: DesignDocument;
}

/**
 * The undo stack a target gets back when it is reopened. Its steps are whole view snapshots, so if
 * the design changed meanwhile (a footer or theme edit on another page), replaying them would undo
 * that other page's work: a content page's steps are rebased onto the current design (only its own
 * body is restored), and the design's stack starts over.
 */
export function reopenHistory(stashed: StashedHistory | undefined, target: DesignTarget, design: DesignDocument): History {
    if (!stashed) return emptyHistory();
    if (stashed.design === design) return stashed.history;
    if (target.kind !== "page") return emptyHistory();
    const base = splitPageComposition(design).design;
    const rebase = <T extends { doc: DesignDocument }>(entry: T): T => {
        const page = splitPageComposition(entry.doc).page;
        return page ? { ...entry, doc: withPageComposition(base, page) } : entry;
    };
    return {
        past: stashed.history.past.map(rebase),
        future: stashed.history.future.map(rebase),
        last: null,
    };
}
