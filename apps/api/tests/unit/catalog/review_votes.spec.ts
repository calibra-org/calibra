import { test } from "@japa/runner";

import { asVoteValue, type ReviewVoteValue, voteDelta } from "#services/review_votes";

test.group("review votes / voteDelta", () => {
    const cases: Array<[ReviewVoteValue | null, ReviewVoteValue | null, { likes: number; dislikes: number }]> = [
        [null, 1, { likes: 1, dislikes: 0 }],
        [null, -1, { likes: 0, dislikes: 1 }],
        [1, -1, { likes: -1, dislikes: 1 }],
        [-1, 1, { likes: 1, dislikes: -1 }],
        [1, null, { likes: -1, dislikes: 0 }],
        [-1, null, { likes: 0, dislikes: -1 }],
        [1, 1, { likes: 0, dislikes: 0 }],
        [-1, -1, { likes: 0, dislikes: 0 }],
        [null, null, { likes: 0, dislikes: 0 }],
    ];
    for (const [current, next, expected] of cases) {
        test(`${String(current)} → ${String(next)}`, ({ assert }) => {
            assert.deepEqual(voteDelta(current, next), expected);
        });
    }
});

test.group("review votes / asVoteValue", () => {
    test("only ±1 are votes", ({ assert }) => {
        assert.equal(asVoteValue(1), 1);
        assert.equal(asVoteValue("-1"), -1);
        for (const other of [0, 2, -2, null, undefined, "x"]) assert.isNull(asVoteValue(other));
    });
});
