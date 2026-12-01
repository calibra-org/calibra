import "server-only";
import { defaultDesign, normalizeDesign } from "@calibra/composer";
import { manifestFor } from "@calibra/composer/registry";
import { draftMode, headers } from "next/headers";
import { cache } from "react";

import { getDesignVersion, getDraftDesign, getEditorSession, getPublishedDesign } from "#/lib/data";

import { COMPOSER_FRAME_HEADER, COMPOSER_VERSION_HEADER } from "./editor-cookie";
import type { EditState, ResolvedDesign, ResolvedRefs } from "./types";

const NO_REFS: ResolvedRefs = { media: {}, collections: {}, categories: {}, links: {} };

/**
 * Whether this render is the editor's canvas frame: the proxy marked it (`?_cmp=frame` with an editor
 * cookie present) AND the API accepts the editor session (session, tenant, owner). A forged
 * header without a valid session gets the shopper render.
 */
export const editorContext = cache(async (template: string): Promise<EditState | null> => {
    /**
     * Shopper renders never read a request header here: only a browser in Draft Mode can be the
     * editor's frame (`/__editor/start` turns it on, and the proxy drops the Draft Mode cookie unless
     * an editor cookie rides along), so the shopper render stays a cacheable shell.
     */
    if (!(await draftMode()).isEnabled) return null;
    const store = await headers();
    if (store.get(COMPOSER_FRAME_HEADER) !== "frame") return null;
    const session = await getEditorSession();
    if (!session || session.template !== template) return null;
    return { revision: -1, template };
});

/**
 * The design a page renders, once per request: the editor's DRAFT in the canvas frame (never
 * cached anywhere), else the PUBLISHED version, else the template's default composition from code
 * (exactly the hand-written layout). Always normalized against the current manifest: unknown or
 * invalid sections are dropped, so a stored design can never break a page.
 */
export const resolveDesign = cache(async (template: string): Promise<ResolvedDesign> => {
    const manifest = manifestFor(template);
    if (!manifest) throw new Error(`resolveDesign(): template "${template}" has no Composer manifest`);
    const edit = await editorContext(template);
    /** The editor's read-only preview of a published version (`?_cmp=frame&_cmpv=<id>`). */
    const versionId = edit ? Number((await headers()).get(COMPOSER_VERSION_HEADER) || 0) : 0;
    if (edit && versionId > 0) {
        const version = await getDesignVersion(versionId);
        if (version) {
            return {
                template,
                source: "draft",
                document: normalizeDesign(version.document, manifest),
                refs: version.refs,
                edit: { ...edit, revision: -1 },
            };
        }
    }
    if (edit) {
        const draft = await getDraftDesign();
        if (draft) {
            return {
                template,
                source: "draft",
                document: normalizeDesign(draft.document, manifest),
                refs: draft.refs,
                edit: { ...edit, revision: draft.revision },
            };
        }
    }
    const published = await getPublishedDesign(template);
    if (published) {
        return {
            template,
            source: "published",
            document: normalizeDesign(published.document, manifest),
            refs: published.refs,
            edit: null,
        };
    }
    return { template, source: "default", document: defaultDesign(manifest), refs: NO_REFS, edit: null };
});

/** A page-level setting of the resolved design (listing: `default_sort`, `card_style`). */
export function pageSetting<T = unknown>(design: ResolvedDesign, page: string, key: string): T | undefined {
    return design.document.pages[page]?.settings[key] as T | undefined;
}
