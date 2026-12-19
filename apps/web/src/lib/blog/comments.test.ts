import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
    addComment,
    COMMENT_BODY_MAX,
    commentDate,
    commentInitial,
    commentSort,
    commentTextState,
    mapComment,
    type PostComment,
    type PostCommentPage,
    publicWeight,
} from "./comments";

const NOW = Date.parse("2026-12-19T12:00:00Z");

function comment(id: number, over: Partial<PostComment> = {}): PostComment {
    return {
        id,
        parent_id: null,
        author_name: "سارا",
        is_shop_reply: false,
        body: "متن",
        status: "approved",
        likes_count: 0,
        dislikes_count: 0,
        my_vote: null,
        mine: false,
        can_edit: false,
        edited: false,
        created_at: "2026-12-19T11:00:00Z",
        ...over,
    };
}

function page(data: PostComment[], pending: PostComment[] = [], count = 0): PostCommentPage {
    return {
        data,
        pending,
        meta: {
            page: 1,
            per_page: 10,
            total: data.length,
            last_page: 1,
            comment_count: count,
            comments_enabled: true,
            sort: "newest",
        },
    };
}

describe("blog comments", () => {
    test("the sort falls back to newest", () => {
        assert.equal(commentSort("top"), "top");
        assert.equal(commentSort("random"), "newest");
        assert.equal(commentSort(null), "newest");
    });

    test("the text limits count trimmed characters, not UTF-16 units", () => {
        assert.deepEqual(commentTextState("  ا "), { length: 1, ok: false, over: false });
        assert.equal(commentTextState("سلام").ok, true);
        assert.equal(commentTextState("😀".repeat(COMMENT_BODY_MAX)).ok, true);
        assert.deepEqual(commentTextState("a".repeat(COMMENT_BODY_MAX + 1)), {
            length: COMMENT_BODY_MAX + 1,
            ok: false,
            over: true,
        });
    });

    test("dates read relative for four weeks, then as the calendar date", () => {
        assert.equal(commentDate("2026-12-19T11:59:40Z", NOW, "en"), "now");
        assert.equal(commentDate("2026-12-19T11:55:00Z", NOW, "en"), "5 minutes ago");
        assert.equal(commentDate("2026-12-19T09:00:00Z", NOW, "en"), "3 hours ago");
        assert.equal(commentDate("2026-12-16T12:00:00Z", NOW, "en"), "3 days ago");
        assert.equal(commentDate("2026-12-05T12:00:00Z", NOW, "en"), "2 weeks ago");
        assert.equal(commentDate("2026-11-01T12:00:00Z", NOW, "en"), "1 November 2026");
        assert.equal(commentDate("2026-12-19T13:00:00Z", NOW, "en"), "now", "a skewed clock reads as now");
        assert.match(commentDate("2026-12-19T11:55:00Z", NOW, "fa"), /۵ دقیقه پیش/);
        assert.equal(commentDate("nonsense", NOW, "fa"), "");
    });

    test("the avatar takes the first grapheme", () => {
        assert.equal(commentInitial("  آرش"), "آ");
        assert.equal(commentInitial(""), "؟");
        assert.equal(commentInitial(null), "؟");
    });

    test("a new thread goes to the top (or the viewer's pending list); a reply under its thread", () => {
        const start = page([comment(1)], [], 1);
        const live = addComment(start, comment(2));
        assert.deepEqual(
            live.data.map((c) => c.id),
            [2, 1],
        );
        assert.equal(live.meta.comment_count, 2);
        const held = addComment(start, comment(3, { status: "pending", mine: true }));
        assert.deepEqual(
            held.pending.map((c) => c.id),
            [3],
        );
        assert.equal(held.meta.comment_count, 1, "a waiting comment is not public");
        const replied = addComment(start, comment(4, { parent_id: 1, replies: [] }));
        assert.deepEqual(
            replied.data[0]!.replies!.map((r) => r.id),
            [4],
        );
        assert.equal("replies" in replied.data[0]!.replies![0]!, false);
    });

    test("mapComment finds threads and replies, and removes them", () => {
        const start = page([comment(1, { replies: [{ ...comment(5, { parent_id: 1 }) }] }), comment(2)]);
        const liked = mapComment(start, 5, (c) => ({ ...c, likes_count: 3 }));
        assert.equal(liked.data[0]!.replies![0]!.likes_count, 3);
        assert.equal(liked.data[1], start.data[1], "untouched threads keep their identity");
        const gone = mapComment(start, 1, () => null);
        assert.deepEqual(
            gone.data.map((c) => c.id),
            [2],
        );
        const edited = mapComment(start, 1, (c) => ({ ...c, body: "تازه", replies: undefined }));
        assert.equal(edited.data[0]!.replies!.length, 1, "a thread keeps its replies through an edit");
    });

    test("deleting a thread takes its approved replies off the public count", () => {
        const thread = comment(1, { replies: [comment(5, { parent_id: 1 }), comment(6, { parent_id: 1, status: "pending" })] });
        assert.equal(publicWeight(thread), 2);
        assert.equal(publicWeight(comment(9, { status: "pending" })), 0);
    });
});
