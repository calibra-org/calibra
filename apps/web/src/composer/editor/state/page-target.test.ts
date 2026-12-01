import { CONTENT_PAGE, defaultDesign, type DesignDocument, type PageComposition } from "@calibra/composer";
import { BAZAAR_MANIFEST } from "@calibra/composer/bazaar";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { EditorApi, EditorResult } from "./api";
import type { FrameBridge } from "./frame-bridge";
import { composeView, historyKey, initialTarget, reopenHistory, splitView, viewIssuePath } from "./page-target";
import { createEditorStore, type DraftPayload } from "./store";

const NO_REFS = { media: {}, collections: {}, categories: {}, links: {} };
const design = defaultDesign(BAZAAR_MANIFEST);

const body = (id: string): PageComposition => ({
    zones: {
        main: [
            {
                id,
                type: "bazaar.page_heading",
                v: 1,
                settings: { title: null, intro: null, align: "start", show_updated: false },
            },
        ],
    },
    settings: {},
});

function pageDraft(id: number, sectionId: string) {
    return {
        page: {
            id,
            slug: `p${id}`,
            title: { fa: `صفحه ${id}` },
            visible: false,
            display_status: "draft",
            has_unpublished_changes: true,
            scheduled_publish_at: null,
            updated_at: "2026-11-20T10:00:00Z",
            preset: "blank",
            seo: { fa: { title: null, description: null }, en: { title: null, description: null } },
            published_at: null,
        },
        document: { schema: 1, template: "bazaar", page: body(sectionId) },
        refs: NO_REFS,
        revision: 1,
        hash: "h",
        published_version_id: null,
    };
}

/** An in-memory editor API: page drafts by id, every write recorded. */
function fakeApi() {
    const writes: { method: string; path: string; body: unknown }[] = [];
    const pages = new Map([
        [1, pageDraft(1, "s_aaaaaaaaaa")],
        [2, pageDraft(2, "s_bbbbbbbbbb")],
    ]);
    const ok = <T>(data: T): EditorResult<T> => ({ ok: true, status: 200, data });
    const api: EditorApi = {
        tabId: "tab",
        async request<T>(method: string, path: string, payload?: unknown): Promise<EditorResult<T>> {
            if (method !== "GET") writes.push({ method, path, body: payload });
            if (path === "lock") return ok({ held_by_me: true }) as EditorResult<T>;
            const match = /^pages\/(\d+)\/design$/.exec(path);
            if (match && method === "GET") return ok(pages.get(Number(match[1]))) as EditorResult<T>;
            if (match && method === "PUT") {
                const sent = payload as { document: { page: PageComposition } };
                return ok({
                    document: sent.document,
                    revision: 2,
                    warnings: [],
                    has_unpublished_changes: true,
                }) as EditorResult<T>;
            }
            if (path === "design" && method === "PUT") {
                const sent = payload as { document: DesignDocument };
                return ok({
                    document: sent.document,
                    revision: 2,
                    warnings: [],
                    has_unpublished_changes: true,
                }) as EditorResult<T>;
            }
            return ok(undefined) as EditorResult<T>;
        },
        beacon() {},
    };
    return { api, writes };
}

const frame = {
    on: () => () => undefined,
    send: () => undefined,
    rects: () => [],
    attach: () => undefined,
} as unknown as FrameBridge;

const draft: DraftPayload = {
    template: "bazaar",
    document: design,
    revision: 1,
    refs: NO_REFS,
    warnings: [],
    has_unpublished_changes: false,
    published_version: null,
};

describe("page target", () => {
    it("reads the editor's page parameter, junk opening the home page", () => {
        assert.deepEqual(initialTarget("page:12"), { kind: "page", id: 12 });
        assert.deepEqual(initialTarget("listing"), { kind: "fixed", key: "listing" });
        assert.deepEqual(initialTarget("page:012"), { kind: "fixed", key: "home" });
        assert.equal(historyKey({ kind: "fixed", key: "product" }), "design");
        assert.equal(historyKey({ kind: "page", id: 3 }), "page:3");
    });

    it("shows a page as the content page and splits it back", () => {
        const view = composeView(design, NO_REFS, { composition: body("s_cccccccccc"), refs: NO_REFS });
        assert.ok(view.doc.pages[CONTENT_PAGE]);
        const parts = splitView(view.doc);
        assert.deepEqual(parts.page, body("s_cccccccccc"));
        assert.ok(!(CONTENT_PAGE in parts.design.pages));
        assert.deepEqual(viewIssuePath(["page", "zones", "main", 0]), ["pages", CONTENT_PAGE, "zones", "main", 0]);
    });

    it("rebases a page's undo steps onto a design that changed meanwhile, and restarts the design's", () => {
        const before = composeView(design, NO_REFS, { composition: body("s_dddddddddd"), refs: NO_REFS }).doc;
        const stash = { history: { past: [{ doc: before, label: "x", selection: null }], future: [], last: null }, design };
        const changed = { ...design, theme: { ...design.theme } };
        const rebased = reopenHistory(stash, { kind: "page", id: 1 }, changed);
        assert.equal(splitView(rebased.past[0]!.doc).design.theme, changed.theme);
        assert.deepEqual(splitView(rebased.past[0]!.doc).page, body("s_dddddddddd"));
        assert.equal(reopenHistory(stash, { kind: "fixed", key: "home" }, changed).past.length, 0);
        assert.equal(reopenHistory(stash, { kind: "page", id: 1 }, design), stash.history);
    });
});

describe("editor store on content pages", () => {
    it("saves a page edit to the page only, and keeps undo per page (A → B → undo never touches A)", async () => {
        const { api, writes } = fakeApi();
        const store = createEditorStore({ manifest: BAZAAR_MANIFEST, draft, page: "home", api, frame });
        await store.acquireLock();
        assert.equal(await store.openTarget({ kind: "page", id: 1 }), true);
        assert.equal(store.getState().page, CONTENT_PAGE);
        assert.equal(
            store.dispatch(
                { op: "insert", page: CONTENT_PAGE, zone: "main", index: 1, type: "bazaar.spacer", id: "s_spacer0001" },
                "insert",
            ),
            null,
        );
        await store.flush();
        assert.deepEqual(
            writes.filter((write) => write.method === "PUT").map((write) => write.path),
            ["pages/1/design"],
        );

        assert.equal(await store.openTarget({ kind: "page", id: 2 }), true);
        assert.equal(store.getState().history.past.length, 0);
        store.undo();
        assert.deepEqual(
            splitView(store.getState().doc).page?.zones.main?.map((section) => section.id),
            ["s_bbbbbbbbbb"],
        );

        assert.equal(await store.openTarget({ kind: "page", id: 1 }), true);
        assert.equal(store.getState().history.past.length, 1);
        store.undo();
        assert.deepEqual(
            splitView(store.getState().doc).page?.zones.main?.map((section) => section.id),
            ["s_aaaaaaaaaa"],
        );
        store.dispose({ release: false });
    });

    it("returns to a fixed page with the design alone", async () => {
        const { api } = fakeApi();
        const store = createEditorStore({ manifest: BAZAAR_MANIFEST, draft, page: "home", api, frame });
        await store.openTarget({ kind: "page", id: 1 });
        await store.openTarget({ kind: "fixed", key: "listing" });
        assert.equal(store.getState().page, "listing");
        assert.equal(store.getState().pageTarget, null);
        assert.ok(!(CONTENT_PAGE in store.getState().doc.pages));
        store.dispose({ release: false });
    });
});
