import { describe, expect, it } from "vitest";

import { type AdminPostComment, bulkActionsFor, commentTab, postCommentsHref, threadOrder } from "./comments";

const comment = (id: number, parentId: number | null, createdAt: string): AdminPostComment =>
    ({ id, parent_id: parentId, created_at: createdAt }) as AdminPostComment;

describe("blog comments helpers", () => {
    it("reads the status tab from a filter value, anything else is «همه»", () => {
        expect(commentTab("pending")).toBe("pending");
        expect(commentTab("spam")).toBe("spam");
        expect(commentTab("trash")).toBe("any");
        expect(commentTab(undefined)).toBe("any");
    });

    it("offers bulk actions that can change something on the tab, delete everywhere", () => {
        expect(bulkActionsFor("any")).toEqual(["approve", "reject", "spam", "delete"]);
        expect(bulkActionsFor("approved")).toEqual(["reject", "spam", "delete"]);
        expect(bulkActionsFor("rejected")).toEqual(["approve", "spam", "delete"]);
        expect(bulkActionsFor("spam")).toEqual(["approve", "reject", "delete"]);
    });

    it("links one post's comments through the list's own grammar", () => {
        expect(postCommentsHref(42)).toBe("/posts/comments?filter%5B%5D=post_id%3Ain%3A42");
    });

    it("orders a thread root first, then the replies oldest first", () => {
        const ordered = threadOrder([
            comment(5, 1, "2026-12-03T10:00:00Z"),
            comment(1, null, "2026-12-01T10:00:00Z"),
            comment(3, 1, "2026-12-02T10:00:00Z"),
            comment(4, 1, "2026-12-02T10:00:00Z"),
        ]);
        expect(ordered.map((item) => item.id)).toEqual([1, 3, 4, 5]);
    });
});
