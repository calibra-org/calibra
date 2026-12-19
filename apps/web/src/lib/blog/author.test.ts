import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { isPublicAuthorName, publicByline } from "./author";

describe("publicByline", () => {
    test("a real name is the author's byline, trimmed", () => {
        assert.deepEqual(publicByline("  سارا احمدی ", "آرورا"), { name: "سارا احمدی", kind: "person" });
        assert.deepEqual(publicByline("Sara Ahmadi", "Aurora"), { name: "Sara Ahmadi", kind: "person" });
    });

    test("no name falls back to the shop", () => {
        for (const name of [null, undefined, "", "   "]) {
            assert.deepEqual(publicByline(name, "آرورا"), { name: "آرورا", kind: "shop" });
        }
    });

    test("a login handle is never printed", () => {
        for (const name of ["admin", "sara.k", "team@raayti.dev", "user_42", "j-doe", "Sara"]) {
            assert.equal(publicByline(name, "آرورا").kind, "shop", name);
        }
    });

    test("role words are the shop in any case, even with non-handle spelling", () => {
        assert.equal(isPublicAuthorName("ADMIN"), false);
        assert.equal(isPublicAuthorName("Administrator"), false);
        assert.equal(isPublicAuthorName("Support"), false);
        assert.equal(isPublicAuthorName("owner"), false);
    });

    test("a Persian single word is a name, not a handle", () => {
        assert.equal(isPublicAuthorName("سارا"), true);
    });
});
