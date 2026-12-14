import { describe, expect, it } from "vitest";

import type { AdminPageSummary, PageReference } from "#/lib/queries/pages";

import {
    blockedForDelete,
    bulkActionsForTab,
    bulkTone,
    type ListPage,
    patchListForBulk,
    summarizeBulk,
    tabOfListKey,
} from "./bulk";

const row = (id: number, overrides: Partial<AdminPageSummary> = {}): AdminPageSummary => ({
    id,
    slug: `page-${id}`,
    url_path: `/pages/page-${id}`,
    title: { fa: `صفحه ${id}` },
    visible: true,
    display_status: "published",
    has_unpublished_changes: false,
    noindex: false,
    template_key: "bazaar",
    preset: "blank",
    published_at: "2026-11-01T00:00:00.000Z",
    scheduled_publish_at: null,
    updated_at: "2026-11-01T00:00:00.000Z",
    deleted_at: null,
    ...overrides,
});

const list = (rows: AdminPageSummary[], total = rows.length): ListPage => ({
    data: rows,
    meta: { page: 1, limit: 25, total, lastPage: 1 },
});

const NOW = "2026-12-01T10:00:00.000Z";

const footerRef: PageReference = {
    surface: "design_published",
    page_id: null,
    post_id: null,
    page_key: "footer",
    section_id: "d_footer_links",
    label: { fa: "طراحی فروشگاه" },
};
const pageRef = (pageId: number): PageReference => ({
    surface: "page_draft",
    page_id: pageId,
    post_id: null,
    page_key: "content",
    section_id: "s_1",
    label: { fa: `صفحه ${pageId}` },
});

describe("bulkActionsForTab", () => {
    it.each([
        ["trash", ["restore", "delete"]],
        ["published", ["hide", "duplicate", "trash"]],
        ["hidden", ["show", "duplicate", "trash"]],
        ["draft", ["duplicate", "trash"]],
        ["all", ["show", "hide", "duplicate", "trash"]],
    ] as const)("%s offers %j and never publish", (tab, actions) => {
        expect(bulkActionsForTab(tab)).toEqual(actions);
    });
});

describe("patchListForBulk", () => {
    it("trash drops the rows from an active tab and lowers the total", () => {
        const before = list([row(1), row(2), row(3)], 30);
        const after = patchListForBulk(before, "all", "trash", new Set([1, 3]), NOW);
        expect(after.data.map((r) => r.id)).toEqual([2]);
        expect(after.meta?.total).toBe(28);
    });

    it("restore drops the rows from the trash tab", () => {
        const before = list([row(1, { deleted_at: NOW, display_status: "trashed" }), row(2, { deleted_at: NOW })]);
        const after = patchListForBulk(before, "trash", "restore", new Set([2]), NOW);
        expect(after.data.map((r) => r.id)).toEqual([1]);
        expect(after.meta?.total).toBe(1);
    });

    it("delete drops trashed rows and never predicts deleting a page outside the trash (the API refuses it)", () => {
        const trashed = list([row(1, { deleted_at: NOW, display_status: "trashed" }), row(3, { deleted_at: NOW })]);
        expect(patchListForBulk(trashed, "trash", "delete", new Set([1]), NOW).data.map((r) => r.id)).toEqual([3]);
        const live = list([row(2)]);
        expect(patchListForBulk(live, "all", "delete", new Set([2]), NOW)).toBe(live);
    });

    it("hide flips a published row in place on All and moves it out of Published", () => {
        const before = list([row(1), row(2, { display_status: "scheduled" })]);
        const all = patchListForBulk(before, "all", "hide", new Set([1, 2]), NOW);
        expect(all.data.map((r) => [r.display_status, r.visible])).toEqual([
            ["hidden", false],
            ["scheduled", false],
        ]);
        const published = patchListForBulk(list([row(1), row(3)]), "published", "hide", new Set([1]), NOW);
        expect(published.data.map((r) => r.id)).toEqual([3]);
    });

    it("show never predicts a draft going live, and moves a hidden row out of Hidden", () => {
        const draft = row(1, { visible: false, display_status: "draft", published_at: null });
        const hidden = row(2, { visible: false, display_status: "hidden" });
        const all = patchListForBulk(list([draft, hidden]), "all", "show", new Set([1, 2]), NOW);
        expect(all.data[0]).toBe(draft);
        expect(all.data[1]?.display_status).toBe("published");
        const hiddenTab = patchListForBulk(list([hidden]), "hidden", "show", new Set([2]), NOW);
        expect(hiddenTab.data).toEqual([]);
    });

    it("returns the same object when nothing changes (duplicate, or no selected row on the page)", () => {
        const before = list([row(1)]);
        expect(patchListForBulk(before, "all", "duplicate", new Set([1]), NOW)).toBe(before);
        expect(patchListForBulk(before, "all", "trash", new Set([9]), NOW)).toBe(before);
    });
});

describe("tabOfListKey", () => {
    it("reads the status from the list query key, All when absent", () => {
        expect(tabOfListKey(["admin", "pages", "list", { locale: "fa", sdkQuery: { status: "trash" } }])).toBe("trash");
        expect(tabOfListKey(["admin", "pages", "list", { locale: "fa", sdkQuery: {} }])).toBe("all");
        expect(tabOfListKey(["admin", "pages", "list", { sdkQuery: { status: "bogus" } }])).toBe("all");
    });
});

describe("blockedForDelete", () => {
    it("blocks every page something still links to, with its references", () => {
        const refs = new Map<number, PageReference[]>([
            [1, [footerRef]],
            [2, [pageRef(9)]],
            [3, []],
        ]);
        const blocked = blockedForDelete([1, 2, 3], refs);
        expect([...blocked.keys()]).toEqual([1, 2]);
        expect(blocked.get(1)).toEqual([footerRef]);
        expect(blocked.get(2)).toEqual([pageRef(9)]);
    });

    it("treats references still loading as none", () => {
        expect(blockedForDelete([1], new Map([[1, undefined]])).size).toBe(0);
    });
});

describe("summarizeBulk", () => {
    it("counts applied pages (no-ops included) and groups skips by reason", () => {
        const summary = summarizeBulk([
            { id: 1, ok: true, changed: true, code: null, references: [] },
            { id: 2, ok: true, changed: false, code: null, references: [] },
            { id: 3, ok: false, changed: false, code: "E_PAGE_REFERENCED", references: [footerRef] },
            { id: 4, ok: false, changed: false, code: "E_PAGE_NEVER_PUBLISHED", references: [] },
            { id: 5, ok: false, changed: false, code: "E_PAGE_REFERENCED", references: [footerRef] },
            { id: 6, ok: false, changed: false, code: "E_SOMETHING", references: [] },
        ]);
        expect(summary.done).toBe(2);
        expect(summary.skippedCount).toBe(4);
        expect(summary.skipped.map((group) => [group.reason, group.ids])).toEqual([
            ["linked", [3, 5]],
            ["neverPublished", [4]],
            ["other", [6]],
        ]);
        expect(summary.skipped[0]?.references).toHaveLength(2);
        expect(bulkTone(summary)).toBe("warning");
    });

    it("tones: all done is success, nothing done is error", () => {
        expect(bulkTone(summarizeBulk([{ id: 1, ok: true, changed: true, code: null, references: [] }]))).toBe("success");
        expect(bulkTone(summarizeBulk([{ id: 1, ok: false, changed: false, code: "E_PAGE_NOT_FOUND", references: [] }]))).toBe(
            "error",
        );
    });
});
