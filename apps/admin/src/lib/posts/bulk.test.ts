import { describe, expect, it } from "vitest";

import type { AdminPostSummary } from "#/lib/queries/posts";

import { bulkActionsForTab, bulkTone, inTab, type ListPage, patchListForBulk, summarizeBulk, tabOfListKey } from "./bulk";

const row = (id: number, overrides: Partial<AdminPostSummary> = {}): AdminPostSummary => ({
    id,
    slug: `post-${id}`,
    url_path: `/blog/post-${id}`,
    title: { fa: `نوشته ${id}` },
    visible: true,
    display_status: "published",
    has_unpublished_changes: false,
    noindex: false,
    comments_enabled: true,
    comments_count: 0,
    pinned: false,
    pin_position: null,
    author_user_id: null,
    author_name: null,
    primary_category_id: null,
    category_ids: [],
    tag_ids: [],
    cover_media_id: null,
    cover_url: null,
    reading_minutes: 3,
    readiness: { passed: 6, total: 6, missing: [] },
    published_at: "2026-11-01T00:00:00.000Z",
    content_updated_at: "2026-11-01T00:00:00.000Z",
    scheduled_publish_at: null,
    draft_saved_at: null,
    updated_at: "2026-11-01T00:00:00.000Z",
    deleted_at: null,
    ...overrides,
});

const list = (rows: AdminPostSummary[], total = rows.length): ListPage => ({
    data: rows,
    meta: { page: 1, limit: 25, total, lastPage: 1 },
});

const NOW = "2026-12-01T10:00:00.000Z";

describe("bulkActionsForTab", () => {
    it.each([
        ["all", ["publish", "unpublish", "add_category", "add_tag", "trash"]],
        ["published", ["unpublish", "add_category", "add_tag", "trash"]],
        ["draft", ["publish", "add_category", "add_tag", "trash"]],
        ["hidden", ["publish", "add_category", "add_tag", "trash"]],
        ["scheduled", ["add_category", "add_tag", "trash"]],
        ["pinned", []],
        ["trash", ["restore", "delete"]],
    ] as const)("%s offers %j to a publisher", (tab, actions) => {
        expect(bulkActionsForTab(tab, true)).toEqual(actions);
    });

    it("never offers publish or unpublish without posts.publish", () => {
        expect(bulkActionsForTab("all", false)).toEqual(["add_category", "add_tag", "trash"]);
        expect(bulkActionsForTab("draft", false)).toEqual(["add_category", "add_tag", "trash"]);
        expect(bulkActionsForTab("trash", false)).toEqual(["restore", "delete"]);
    });
});

describe("inTab", () => {
    it("buckets by display status, pins across states, and the trash apart", () => {
        const pinnedDraft = row(1, { display_status: "draft", pinned: true });
        expect(inTab(pinnedDraft, "draft")).toBe(true);
        expect(inTab(pinnedDraft, "pinned")).toBe(true);
        expect(inTab(pinnedDraft, "published")).toBe(false);
        const trashed = row(2, { deleted_at: NOW, display_status: "trashed", pinned: true });
        expect(inTab(trashed, "trash")).toBe(true);
        expect(inTab(trashed, "all")).toBe(false);
        expect(inTab(trashed, "pinned")).toBe(false);
    });
});

describe("patchListForBulk", () => {
    it("trash drops the rows from an active tab, clears pin and schedule, and lowers the total", () => {
        const before = list([row(1), row(2), row(3)], 30);
        const after = patchListForBulk(before, "all", "trash", new Set([1, 3]), NOW);
        expect(after.data.map((post) => post.id)).toEqual([2]);
        expect(after.meta?.total).toBe(28);
    });

    it("unpublish keeps a published row in All as hidden, and drops it from Published", () => {
        const before = list([row(1)]);
        const all = patchListForBulk(before, "all", "unpublish", new Set([1]), NOW);
        expect(all.data[0]).toMatchObject({ display_status: "hidden", visible: false });
        expect(patchListForBulk(before, "published", "unpublish", new Set([1]), NOW).data).toEqual([]);
    });

    it("publish makes a draft live with no pending changes, and leaves a scheduled post alone", () => {
        const draft = row(1, { display_status: "draft", visible: false, published_at: null, has_unpublished_changes: true });
        const scheduled = row(2, { display_status: "scheduled", scheduled_publish_at: NOW });
        const after = patchListForBulk(list([draft, scheduled]), "all", "publish", new Set([1, 2]), NOW);
        expect(after.data[0]).toMatchObject({ display_status: "published", has_unpublished_changes: false, published_at: NOW });
        expect(after.data[1]).toBe(scheduled);
    });

    it("restore and delete empty the trash tab", () => {
        const trashed = row(1, { deleted_at: NOW, display_status: "trashed" });
        expect(patchListForBulk(list([trashed]), "trash", "restore", new Set([1]), NOW).data).toEqual([]);
        expect(patchListForBulk(list([trashed]), "trash", "delete", new Set([1]), NOW).data).toEqual([]);
    });

    it("taxonomy additions and unselected rows change nothing (same reference)", () => {
        const before = list([row(1), row(2)]);
        expect(patchListForBulk(before, "all", "add_category", new Set([1]), NOW)).toBe(before);
        expect(patchListForBulk(before, "all", "trash", new Set([9]), NOW)).toBe(before);
    });
});

describe("tabOfListKey", () => {
    it("reads the wire status of a cached list key, All when absent or unknown", () => {
        expect(tabOfListKey(["admin", "posts", "list", { sdkQuery: { status: "scheduled" } }])).toBe("scheduled");
        expect(tabOfListKey(["admin", "posts", "list", { sdkQuery: {} }])).toBe("all");
        expect(tabOfListKey(["admin", "posts", "list", { sdkQuery: { status: "bogus" } }])).toBe("all");
    });
});

describe("summarizeBulk / bulkTone", () => {
    const item = (id: number, ok: boolean, code: string | null = null) => ({ id, ok, changed: ok, code });

    it("counts no-ops as done and groups refusals by reason in first-seen order", () => {
        const summary = summarizeBulk([
            item(1, true),
            item(2, false, "E_FORBIDDEN_CAPABILITY"),
            item(3, false, "E_POST_TOO_MANY_TAGS"),
            item(4, false, "E_FORBIDDEN_CAPABILITY"),
            item(5, false, "E_SOMETHING_NEW"),
        ]);
        expect(summary.done).toBe(1);
        expect(summary.skippedCount).toBe(4);
        expect(summary.skipped).toEqual([
            { reason: "needsAdmin", ids: [2, 4] },
            { reason: "tooManyTags", ids: [3] },
            { reason: "other", ids: [5] },
        ]);
    });

    it("tones a full, partial and empty run", () => {
        expect(bulkTone(summarizeBulk([item(1, true)]))).toBe("success");
        expect(bulkTone(summarizeBulk([item(1, true), item(2, false, "E_POST_REFERENCED")]))).toBe("warning");
        expect(bulkTone(summarizeBulk([item(2, false, "E_POST_NOT_TRASHED")]))).toBe("error");
    });
});
