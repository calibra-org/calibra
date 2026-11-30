import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { pressVote, projectVote, reviewAnchor, reviewIdFromHash } from "#/lib/review-votes";

describe("pressVote", () => {
    it("votes, switches, and takes back on a second press", () => {
        assert.equal(pressVote(null, 1), 1);
        assert.equal(pressVote(null, -1), -1);
        assert.equal(pressVote(1, -1), -1);
        assert.equal(pressVote(-1, 1), 1);
        assert.equal(pressVote(1, 1), null);
        assert.equal(pressVote(-1, -1), null);
    });
});

describe("projectVote", () => {
    const base = { likes: 5, dislikes: 2, mine: null } as const;

    it("adds the new vote to the server counts", () => {
        assert.deepEqual(projectVote(base, 1), { likes: 6, dislikes: 2, mine: 1 });
        assert.deepEqual(projectVote(base, -1), { likes: 5, dislikes: 3, mine: -1 });
        assert.deepEqual(projectVote(base, null), base);
    });

    it("moves or removes a vote the server already counted", () => {
        const mine = { likes: 5, dislikes: 2, mine: 1 } as const;
        assert.deepEqual(projectVote(mine, -1), { likes: 4, dislikes: 3, mine: -1 });
        assert.deepEqual(projectVote(mine, null), { likes: 4, dislikes: 2, mine: null });
        assert.deepEqual(projectVote(mine, 1), mine);
    });

    it("never shows a negative count", () => {
        assert.deepEqual(projectVote({ likes: 0, dislikes: 0, mine: 1 }, null), { likes: 0, dislikes: 0, mine: null });
    });
});

describe("review anchors", () => {
    it("round-trips a review id through the hash", () => {
        assert.equal(reviewAnchor(12), "review-12");
        assert.equal(reviewIdFromHash("#review-12"), 12);
        assert.equal(reviewIdFromHash("review-7"), 7);
        for (const hash of ["", "#", "#review-", "#review-0", "#review-x", "#reviews"]) {
            assert.equal(reviewIdFromHash(hash), null);
        }
    });
});
