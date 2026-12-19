import { test } from "@japa/runner";

import { type PostLiveChange, refusedLiveChanges } from "#services/posts/post_rules";

/**
 * The §3.2.1 live-affecting gate as a decision table: every change × role × post state. Staff are
 * draft-only for what shoppers see; admins and owners hold `posts.publish`.
 */

const LIVE_FIELDS: PostLiveChange[] = [
    "slug",
    "excerpt",
    "seo",
    "noindex",
    "cover_media_id",
    "cover_alt",
    "og_image_id",
    "author_user_id",
    "primary_category_id",
    "category_ids",
    "tag_ids",
    "related_post_ids",
    "trash",
];

test.group("Posts | live-affecting gate (§3.2.1)", () => {
    for (const role of ["owner", "admin"]) {
        test(`${role}: nothing is refused in any state`, ({ assert }) => {
            for (const isLiveAffecting of [true, false]) {
                assert.deepEqual(refusedLiveChanges(role, { isLiveAffecting }, [...LIVE_FIELDS, "focus_keyword", "pinned"]), []);
            }
        });
    }

    test("staff on a live or scheduled post: every live field and the pin are refused, the focus keyword is not", ({
        assert,
    }) => {
        for (const change of LIVE_FIELDS) {
            assert.deepEqual(refusedLiveChanges("staff", { isLiveAffecting: true }, [change]), [change], change);
        }
        assert.deepEqual(refusedLiveChanges("staff", { isLiveAffecting: true }, ["pinned"]), ["pinned"]);
        assert.deepEqual(refusedLiveChanges("staff", { isLiveAffecting: true }, ["focus_keyword"]), []);
    });

    test("staff on a draft or hidden post: only the pin and the first-publish date are refused", ({ assert }) => {
        for (const change of [...LIVE_FIELDS, "focus_keyword"] as PostLiveChange[]) {
            assert.deepEqual(refusedLiveChanges("staff", { isLiveAffecting: false }, [change]), [], change);
        }
        assert.deepEqual(refusedLiveChanges("staff", { isLiveAffecting: false }, ["pinned"]), ["pinned"]);
        assert.deepEqual(refusedLiveChanges("staff", { isLiveAffecting: false }, ["published_at"]), ["published_at"]);
    });

    test("a shopper or unknown role holds no capability", ({ assert }) => {
        assert.deepEqual(refusedLiveChanges("customer", { isLiveAffecting: true }, ["slug", "focus_keyword"]), ["slug"]);
        assert.deepEqual(refusedLiveChanges(null, { isLiveAffecting: false }, ["pinned"]), ["pinned"]);
    });
});
